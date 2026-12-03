# Research: Camada Reflection para Estratégias de Raciocínio

**Feature**: `002-reflection-layer` | **Date**: 2026-11-30

Este documento consolida as decisões técnicas da camada de reflexão. Nenhum `NEEDS CLARIFICATION` permanece aberto.

---

## 1. Como decorar uma `ReasoningStrategy`

**Decision**: `withReflection(strategy, options)` devolve um objeto que implementa `ReasoningStrategy` com `name: \`reflect:${strategy.name}\`` e um `run` que orquestra base, crítico e regeneração.

```ts
interface ReflectionOptions {
  llm: BaseChatModel;          // mesmo modelo da base
  critic?: Critic;             // injeção para testes determinísticos
  maxReflections?: number;     // padrão 2
}

function withReflection(
  strategy: ReasoningStrategy,
  options: ReflectionOptions,
): ReasoningStrategy;
```

**Rationale**: o contrato `ReasoningStrategy` já é a fronteira estável (`name`, `run`). Um decorador mantém as estratégias base intocadas e permite compor `reflect:react` e `reflect:plan-and-execute` sem duplicar lógica. O `llm` é passado explicitamente porque a estratégia base não expõe seu modelo; assim o crítico reutiliza a mesma instância/configuração (FR-004).

**Alternatives considered**:

- *Herança/subclasse por estratégia*: duplicaria código e quebraria a promessa de "qualquer estratégia".
- *Campo `llm` público em `ReasoningStrategy`*: vazaria detalhe de implementação e quebraria o contrato existente.
- *Fábrica separada por estratégia*: não escala e contraria FR-001.

---

## 2. Transporte do feedback até a estratégia base

**Decision**: o feedback viaja em `ReasoningInput.context`:

```ts
interface ReasoningInput {
  objective: string;
  context?: {
    reflectionFeedback?: string;
    reflectionAttempt?: number;
  };
}
```

Um helper puro em `src/agents/strategy.ts`:

```ts
function applyReflectionFeedback(input: ReasoningInput): string;
```

Anexa o feedback ao objetivo em bloco determinístico:

```text
<objetivo>

[Reflexão anterior — tentativa N]
<feedback>
Corrija a resposta considerando as observações das ferramentas.
```

Sem feedback, retorna `input.objective` inalterado.

**Rationale**: não muda a assinatura de `run`, funciona para qualquer estratégia e é testável de forma pura. ReAct e Plan-and-Execute só precisam usar `applyReflectionFeedback(input)` no lugar de `input.objective`.

**Alternatives considered**:

- *Parâmetro extra em `run`*: quebraria o contrato e todos os chamadores.
- *Estado global/módulo*: não determinístico e inseguro em concorrência.
- *Reescrever `objective` no decorador*: mutaria a entrada do chamador.

---

## 3. Orçamento de reflexões

**Decision**: `maxReflections` é o número máximo de **avaliações do crítico**, inteiro `>= 0`, padrão `2`.

- `maxReflections = 0` → nenhuma chamada ao crítico; retorna o resultado base (FR-008).
- `maxReflections = 2` → no máximo 2 avaliações e, portanto, no máximo 1 regeneração.
- Loop: avalia → aprovado? para → orçamento esgotado? para → regenera → repete.

**Rationale**: torna `0` naturalmente "desligado", limita o custo total a `1 + maxReflections` execuções da base, satisfaz SC-002 (regenerações ≤ `maxReflections`) e FR-007 (para em aprovação ou no limite). `reflectionsUsed` conta avaliações, o que é diretamente observável no trace (um evento `critique` por avaliação).

**Alternatives considered**:

- *`maxReflections` como número de regenerações*: exigiria um caso especial para `0` e produziria `maxReflections + 1` avaliações, dificultando a leitura do trace.

---

## 4. Formato do veredito do crítico

**Decision**: schema zod:

```ts
const critiqueSchema = z.object({
  approved: z.boolean(),
  feedback: z.string().trim().min(1),
});
```

O crítico é chamado via `llm.withStructuredOutput(critiqueSchema, { name: "critique" })`, com `SystemMessage` (instruções) + `HumanMessage` (contexto em JSON). Saída inválida ou incompleta vira `CriticOutputError` (`CRITIC_OUTPUT_ERROR`).

**Rationale**: `withStructuredOutput` é o padrão já usado pelo planner/replanner; um único objeto evita parsing frágil de texto livre e garante `approved` booleano.

**Alternatives considered**:

- *JSON em texto livre*: exigiria parsing manual e tratamento de casos ambíguos.
- *Duas chamadas (aprovar? / feedback?)*: dobra o custo sem ganho.

---

## 5. Contexto entregue ao crítico

**Decision**: o prompt do crítico contém:

1. Objetivo original (`input.objective`).
2. Resposta atual.
3. Observações extraídas do trace (`type === "observation"`), com a tool de origem quando houver.
4. Feedback anterior e número da tentativa (quando houver).
5. Instrução explícita: aprovar somente se a resposta for sustentada pelas observações; se não houver observações, registrar a ausência de evidências no feedback.

**Rationale**: FR-003 exige avaliação "contra as observações do trace"; limitar o crítico às observações (e não ao trace inteiro) evita que ele valide a resposta contra o próprio raciocínio que a produziu.

**Alternatives considered**:

- *Trace completo serializado*: mais tokens e risco de o crítico "concordar" com o thought que gerou a resposta.

---

## 6. Merge de trace e garantia de ordem

**Decision**: o trace final é a concatenação, em ordem:

```text
trace(base)            // preservado integralmente
critique(1)
trace(regeneração 1)   // preservado integralmente
critique(2)
...
answer(final)          // garantido como último evento
```

O evento `answer` da base é preservado (mostra a resposta rejeitada), e um `answer` final é anexado apenas se o último evento ainda não for um `answer` com o texto final.

**Rationale**: FR-009 e FR-010 exigem preservar todos os eventos e anexar `critique` na ordem de execução. Manter a resposta rejeitada ao lado da crítica torna o histórico auditável e não perde informação. Garantir `answer` no fim mantém a invariante já usada por `formatTrace` e pelos testes das estratégias base.

**Alternatives considered**:

- *Remover o `answer` intermediário*: perderia a evidência do que foi reprovado.
- *Substituir o trace inteiro pelo da regeneração*: violaria FR-010.

---

## 7. Métricas

**Decision**: cada componente devolve suas próprias métricas; o decorador soma:

```ts
sumMetrics(base, critic1, regeneration1, critic2, ...)
```

`llmCalls` e `latencyMs` são somados; `latencyMs` do decorador não é recalculado por fora para não contar duas vezes.

**Rationale**: FR-011 e SC-003. O crítico usa seu próprio `CountingCallbackHandler` e devolve `metrics` no `CritiqueResult`; as execuções da base já devolvem `StrategyResult.metrics`.

**Alternatives considered**:

- *Um único contador compartilhado por callback*: exigiria propagar callbacks por todas as chamadas e não funcionaria para estratégias fake nos testes.

---

## 8. Erros de domínio

**Decision**: dois erros novos em `src/agents/errors.ts`:

| Classe | Código | Quando |
|--------|--------|--------|
| `InvalidReflectionLimitError` | `INVALID_REFLECTION_LIMIT` | `maxReflections` não inteiro ou negativo |
| `CriticOutputError` | `CRITIC_OUTPUT_ERROR` | veredito ausente, inválido ou sem feedback |

A borda (`src/arena.ts`) já traduz `DomainError` em `CODE: mensagem` + exit `1`, então nenhuma mudança de tradução é necessária.

**Rationale**: princípio "erros são domínios"; evita `Error` genérico e mantém a saída da CLI estável.

---

## 9. Registry da arena

**Decision**: separar nomes disponíveis de nomes padrão em `src/services/arena-service.ts`:

```ts
export const BASE_STRATEGY_NAMES = ["react", "plan-and-execute"] as const;
export const REFLECTED_STRATEGY_NAMES = ["reflect:react", "reflect:plan-and-execute"] as const;
export const ALL_STRATEGY_NAMES = [...BASE_STRATEGY_NAMES, ...REFLECTED_STRATEGY_NAMES] as const;
export const STRATEGY_NAMES = BASE_STRATEGY_NAMES; // compatibilidade
```

- Sem `--strategies`, a arena roda apenas `BASE_STRATEGY_NAMES` (custo inalterado).
- `resolveStrategyNames` valida contra `ALL_STRATEGY_NAMES` **antes** de construir o modelo e executar qualquer estratégia (FR-015).
- `src/arena.ts` monta um único `llm`, um único `store`/`tools` e registra as quatro entradas, reutilizando a mesma instância de modelo nas versões refletidas.

**Rationale**: mantém o padrão barato, evita duplicar store/modelo e garante que um nome inválido falhe sem efeitos colaterais.

**Alternatives considered**:

- *Sempre rodar as quatro*: dobraria o custo por padrão sem pedido do usuário.
- *Construir o registry antes de validar*: falharia com `MODEL_CONFIG_ERROR` antes de reportar o nome inválido.

---

## 10. Testes determinísticos

**Decision**: `ScriptedChatModel` continua sendo o duplo de modelo; adicionar um `ScriptedCritic` nos testes e, quando necessário, capturar as mensagens recebidas para provar que o feedback chegou ao contexto.

Cenários cobertos:

| Cenário | Verificação |
|---------|-------------|
| Aprovação imediata | 1 `critique`, sem regeneração |
| Reprovação → aprovação | 2 `critique`, 1 regeneração, feedback no input |
| Reprovação contínua | para em `maxReflections`, `exhausted = true` |
| `maxReflections = 0` | 0 `critique`, resultado base |
| Limite inválido | `InvalidReflectionLimitError` |
| Crítico malformado | `CriticOutputError` |
| Trace preservado | eventos base + `critique` em ordem, último `answer` |
| Métricas | soma exata de base + crítico + regenerações |
| Fake strategy | nome `reflect:fake`, contrato inalterado |
| Plan-and-Execute | `plan`/`action`/`observation` preservados |
| Arena | quatro nomes válidos, padrão base, validação prévia |

**Rationale**: todos offline, sem rede/banco, alinhados ao princípio 4 da constituição.
