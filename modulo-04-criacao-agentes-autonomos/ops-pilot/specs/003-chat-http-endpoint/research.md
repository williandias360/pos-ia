# Research: Endpoint HTTP de Chat

**Feature**: `003-chat-http-endpoint` | **Date**: 2026-12-01

Este documento consolida as decisões técnicas do endpoint HTTP. Nenhum `NEEDS CLARIFICATION` permanece aberto.

---

## 1. Estrutura do servidor e injeção de dependências

**Decision**: `src/http/server.ts` expõe duas funções:

```ts
interface AppDependencies {
  registry: StrategyRegistry;
  timeoutMs?: number; // padrão 180_000
}

function createApp(deps: AppDependencies): Express;
function startServer(): Promise<Server>;
```

`createApp` apenas monta middlewares e rotas; não cria modelo, store nem lê ambiente. `startServer` monta o registry real (`createAgentRegistry`) e escuta em `PORT` (padrão `3000`).

**Rationale**: a constituição exige camadas explícitas e testes sem rede/banco. Se o módulo criasse o modelo no import, qualquer teste do app exigiria `OPENROUTER_API_KEY`/`MODEL` e faria IO. A fábrica desloca a composição para o entrypoint e deixa o teste injetar um registry fake e um timeout curto.

**Alternatives considered**:

- *`app` exportado como singleton*: simples, mas acopla o teste ao ambiente e impede timeout curto.
- *Criar o registry dentro do controller*: mistura composição com borda e dificulta o teste.
- *Adicionar `supertest`*: dependência nova desnecessária; `fetch` + `listen(0)` cobre o caso.

---

## 2. Formato do registry e aplicação da reflexão

**Decision**: `src/agents/index.ts` define:

```ts
interface StrategyRegistry {
  readonly names: readonly string[];
  get(name: string): ReasoningStrategy | undefined;
  reflect(strategy: ReasoningStrategy): ReasoningStrategy;
}

function createAgentRegistry(options: {
  llm: BaseChatModel;
  tools: StructuredToolInterface[];
}): StrategyRegistry;

function selectStrategy(
  registry: StrategyRegistry,
  name: string,
  reflect: boolean,
): ReasoningStrategy;
```

Registry real:

| Nome | Estratégia |
|------|------------|
| `react` | `createReactStrategy({ llm, tools })` |
| `plan-and-execute` | `createPlanAndExecuteStrategy({ llm, tools })` |
| `reflect:react` | `withReflection(react, { llm })` |
| `reflect:plan-and-execute` | `withReflection(planAndExecute, { llm })` |

`reflect(strategy)` chama `withReflection(strategy, { llm })`, permitindo que nomes injetados em testes também ganhem reflexão.

**Regras de seleção** (função pura):

1. Nome inexistente → `UnknownStrategyError` com a lista de `names`.
2. `reflect === true` e nome **não** começa com `reflect:` → aplica `registry.reflect(strategy)`.
3. Nome já começa com `reflect:` → usa a entrada como está (sem dupla decoração).
4. `reflect` falso/omitido com nome `reflect:*` → usa a estratégia refletida explicitamente escolhida (o nome explícito vence).
5. `reflect` falso/omitido com nome base → usa a base.

**Rationale**: atende FR-005/FR-006/FR-007, evita dupla reflexão e mantém a validação antes de qualquer execução. O contrato do registry é pequeno e testável com um literal fake.

**Alternatives considered**:

- *Registry como `Record<string, ReasoningStrategy>` apenas*: não há como aplicar `withReflection` sob demanda com o mesmo modelo, a menos que se pré-registre cada variante (o que não cobre estratégias fake injetadas).
- *Aplicar reflexão sempre que `reflect` for true, inclusive em `reflect:*`*: produziria `reflect:reflect:react` e custo duplicado.
- *Reutilizar o registry da arena*: a arena é CLI e valida nomes por conta própria; acoplá-la ao HTTP adicionaria responsabilidades indevidas.

---

## 3. Validação do corpo com zod

**Decision**: `src/http/schemas.ts`:

```ts
const chatRequestSchema = z.object({
  message: z
    .string({ required_error: "message é obrigatório." })
    .trim()
    .min(1, "message não pode ser vazio.")
    .max(4000, "message deve ter no máximo 4000 caracteres."),
  strategy: z
    .string()
    .trim()
    .min(1, "strategy não pode ser vazio.")
    .optional(),
  reflect: z.boolean({ invalid_type_error: "reflect deve ser booleano." }).optional(),
});
```

O schema é **não estrito** (campos desconhecidos são descartados), conforme a premissa da spec. O tipo inferido `ChatRequest` é a entrada do service.

**Rationale**: validação na fronteira (princípio 2), mensagens em português e `trim` antes de medir o tamanho. Campos desconhecidos ignorados mantêm compatibilidade com clientes que enviam metadados.

**Alternatives considered**:

- *`.strict()`*: rejeitaria clientes com campos extras e não foi pedido.
- *Validar dentro do service*: violaria a separação de camadas e dificultaria reaproveitar a borda.

---

## 4. Tradução de issues do zod para `400`

**Decision**: função pura:

```ts
interface ValidationIssue {
  path: string;   // "message", "strategy", "reflect" ou "body"
  message: string;
  code: string;
}

function toValidationIssues(error: ZodError): ValidationIssue[];
```

`path` é `issue.path.join(".") || "body"`. O corpo:

```json
{
  "code": "INVALID_BODY",
  "message": "Corpo da requisição inválido.",
  "issues": [
    { "path": "message", "message": "message não pode ser vazio.", "code": "too_small" }
  ]
}
```

**Rationale**: FR-003 e SC-002 pedem issues por campo. O `code` do zod preserva diagnóstico sem acoplar o cliente à mensagem.

**Alternatives considered**:

- *Retornar o erro zod cru*: expõe estrutura interna e mistura detalhes de biblioteca com o contrato público.
- *Apenas uma string concatenada*: dificulta consumo programático.

---

## 5. JSON malformado e corpo ausente

**Decision**: `express.json()` é montado em `createApp`. Um middleware de erro trata `SyntaxError` com `type === "entity.parse.failed"` como `400 INVALID_BODY`:

```json
{
  "code": "INVALID_BODY",
  "message": "Corpo da requisição inválido.",
  "issues": [{ "path": "body", "message": "JSON inválido.", "code": "invalid_json" }]
}
```

Corpo ausente chega como `undefined` ao schema e gera issue de `message` obrigatório, também `400`.

**Rationale**: Express 4 não encaminha automaticamente erros de parse para handlers `async`; um error middleware explícito mantém o contrato uniforme.

**Alternatives considered**:

- *Deixar o Express responder HTML*: quebra o contrato JSON.
- *Body parser manual*: reimplementa o que o Express já faz.

---

## 6. Timeout de 180 s

**Decision**: helper no `chat-service`:

```ts
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T>;
```

Implementação com `setTimeout` + `Promise.race` manual:

- Resolve/rejeita a promise original e limpa o timer.
- No prazo, rejeita com `ChatTimeoutError` (`CHAT_TIMEOUT`).
- Anexa handlers à promise original para consumir rejeições tardias.

`runChat({ registry, request, timeoutMs })` mede toda a execução da estratégia (incluindo reflexão). O padrão é `180_000`; o teste injeta um valor curto.

**Rationale**: o contrato `ReasoningStrategy.run` não aceita `AbortSignal`, então cancelamento real não é possível sem alterar todas as estratégias (FR-012). A borda garante o `504` no prazo e evita que o cliente fique pendurado. O timer é sempre limpo para não manter o processo vivo.

**Alternatives considered**:

- *`AbortSignal.timeout`*: só funciona se a execução aceitar o sinal; exigiria mudar o contrato das estratégias.
- *Timeout no nível do servidor HTTP (`server.requestTimeout`)*: não diferencia a rota e não produz o corpo JSON `CHAT_TIMEOUT`.
- *Aguardar a execução terminar*: violaria FR-010.

---

## 7. Mapeamento de erros para status

**Decision**: o controller concentra a tradução:

| Situação | Status | Código | Campos extras |
|----------|--------|--------|---------------|
| Corpo inválido / JSON inválido | `400` | `INVALID_BODY` | `issues` |
| Estratégia fora do registry | `422` | `UNKNOWN_STRATEGY` | `validStrategies` |
| Timeout de 180 s | `504` | `CHAT_TIMEOUT` | — |
| Falha inesperada / erro de domínio não mapeado | `500` | `INTERNAL_ERROR` | — |

`UnknownStrategyError` já carrega a mensagem com os nomes válidos; o controller extrai a lista do registry e adiciona `validStrategies`. Erros `500` usam mensagem genérica e nunca incluem `stack`, `cause` ou segredo.

**Rationale**: FR-003, FR-006, FR-010, FR-011; princípio 3 (erros de domínio traduzidos na borda) e princípio 5 (não vazar detalhes).

**Alternatives considered**:

- *Mapear `DomainError` para `422` genericamente*: confundiria falhas internas com erro do cliente.
- *Devolver `error.message` em `500`*: pode expor detalhes de modelo/configuração.

---

## 8. Resposta `200`

**Decision**:

```ts
res.status(200).json({
  answer: result.answer,
  trace: result.trace,
  metrics: result.metrics,
});
```

`result.reflection` é deliberadamente omitido para cumprir o contrato literal `{ answer, trace, metrics }` (FR-008). O trace já contém os eventos `critique` quando `reflect` é aplicado.

**Rationale**: contrato explícito da spec; clientes podem evoluir depois com versionamento.

**Alternatives considered**:

- *Incluir `reflection`*: enriqueceria a resposta, mas quebraria "exatamente" do FR-008.

---

## 9. Teste de integração sem rede

**Decision**: `src/tests/http-chat.test.ts`:

- Cria `createApp({ registry: fakeRegistry, timeoutMs })`.
- `app.listen(0, "127.0.0.1")` e lê a porta atribuída.
- Usa `fetch` nativo para chamar `POST /chat`.
- `t.after` fecha o servidor e o registry fake registra as chamadas.

Registry fake:

```ts
const fakeStrategy: ReasoningStrategy = {
  name: "fake",
  async run(input) {
    return {
      answer: `eco: ${input.objective}`,
      trace: [
        { type: "observation", content: "evidência fake" },
        { type: "answer", content: `eco: ${input.objective}` },
      ],
      metrics: { llmCalls: 1, latencyMs: 0 },
    };
  },
};
```

Cenários:

| Cenário | Verificação |
|---------|-------------|
| `message` apenas | `200`, default `react`/fake, três campos |
| `strategy` conhecida | estratégia correta executada |
| `reflect: true` | `registry.reflect` chamado, nome `reflect:fake`, trace com crítica fake |
| `reflect: false` | sem chamada a `reflect` |
| corpo vazio / tipo errado / mensagem vazia | `400` + issues por campo |
| JSON malformado | `400` + `issues[0].path === "body"` |
| estratégia desconhecida | `422` + `validStrategies`, estratégia não executada |
| estratégia que nunca resolve | `504` com `timeoutMs` curto |
| estratégia que lança erro | `500` sem stack/mensagem interna |
| duas requisições concorrentes | respostas independentes |

**Rationale**: FR-013 e SC-006; determinístico, sem DNS, sem OpenRouter e sem banco. `listen(0)` evita porta fixa e conflito em CI.

**Alternatives considered**:

- *Chamar o handler diretamente com mocks de `req`/`res`*: não cobre o parser JSON nem o status HTTP real.
- *Adicionar `supertest`*: dependência extra sem ganho sobre `fetch`.

---

## 10. Configuração de execução

**Decision**: `src/index.ts` passa a chamar `startServer()`. `PORT` é lido de `process.env.PORT`, validado como inteiro positivo; inválido → falha explícita no startup. `npm run dev` continua sendo o comando.

**Rationale**: o projeto já aponta `npm run dev` para `src/index.ts`; não é necessário script novo. Falhar cedo em `PORT` inválido evita servidor em porta inesperada.

**Alternatives considered**:

- *Porta fixa 3000*: menos flexível em containers.
- *Nova variável obrigatória*: desnecessário; padrão 3000 cobre o uso local.

---

## 11. Escopo negativo

**Decision**: não implementar autenticação, rate limiting, streaming, persistência de requisições, histórico de chat ou versionamento de rota nesta iteração.

**Rationale**: a spec define o endpoint interno e o contrato mínimo. Itens acima adicionariam superfície e não têm requisito associado.

**Alternatives considered**:

- *API key simples*: não pedida e exigiria gestão de segredo nova.
- *Streaming SSE*: mudaria o contrato `{ answer, trace, metrics }`.
