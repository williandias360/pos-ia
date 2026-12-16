# Data Model: Instrumentação de Contexto e Tokens

**Feature**: `011-context-token-metrics` | **Date**: 2026-12-14

Entidades derivadas da [spec](./spec.md). A feature não cria tabela, coluna, migração ou estado persistido. Os tipos abaixo circulam apenas na memória do processo e na resposta HTTP do chat.

## ContextBreakdown

Estimativa de tokens por fonte do contexto de um turno.

```ts
export interface ContextBreakdown {
  system: number;
  history: number;
  memories: number;
  request: number;
  total: number;
}
```

| Campo | Tipo | Regra | Origem |
|-------|------|-------|--------|
| `system` | inteiro `>= 0` | `estimateTokens(summary.system ?? "")` | instrução principal da estratégia selecionada |
| `history` | inteiro `>= 0` | soma de `estimateTokens(content)` por mensagem carregada | histórico da conversa |
| `memories` | inteiro `>= 0` | soma de `estimateTokens(fact)` por fato injetado | memórias recuperadas e normalizadas |
| `request` | inteiro `>= 0` | `estimateTokens(request.message)` | mensagem atual normalizada |
| `total` | inteiro `>= 0` | `system + history + memories + request` | soma exata das fontes |

Invariantes:

- `total` nunca é recalculado a partir de uma string composta; é a soma dos quatro campos.
- Campos sem fonte valem `0` e nunca são omitidos.
- Rótulos, separadores, schemas de ferramentas e prompts auxiliares ficam fora da estimativa.
- A resposta contém apenas inteiros; nenhum texto, fato, mensagem ou saída de ferramenta é exposto.

## ContextBreakdownInput

Entrada pura de `estimateContextBreakdown`.

```ts
export interface ContextBreakdownInput {
  system?: string;
  history?: ReadonlyArray<string>;
  memories?: ReadonlyArray<string>;
  request: string;
}
```

| Campo | Tipo | Obrigatório | Regra |
|-------|------|-------------|-------|
| `system` | string | não | ausente equivale a `""` |
| `history` | string[] | não | cada item é o conteúdo bruto de uma mensagem; ausente equivale a `[]` |
| `memories` | string[] | não | cada item é um fato já normalizado e injetado; ausente equivale a `[]` |
| `request` | string | sim | mensagem já validada e normalizada pelo schema do chat |

- A função não muta os arrays nem o texto.
- A função não faz IO, não consulta store e não conhece `Message`, `Memory` ou HTTP.
- O chamador é responsável por passar apenas fatos que realmente entram no prompt.

## TokenUsage

Consumo real de tokens de prompt de um turno.

```ts
export interface TokenUsage {
  promptTokens: number | null;
}
```

| Campo | Tipo | Regra |
|-------|------|-------|
| `promptTokens` | inteiro `>= 0` ou `null` | soma dos tokens de entrada reportados por todas as chamadas do turno; `null` quando nenhuma chamada reporta usage válido |

Regras de agregação:

- Chamada com usage válido: soma o valor e marca o turno como coberto.
- Chamada sem usage: contribui com `0`, sem inventar valor.
- Usage parcial: soma somente o que foi reportado.
- `0` reportado é válido e não vira `null`.
- Valores negativos, fracionários, `NaN`, `Infinity` ou de tipo errado são ignorados.
- Cada chamada contribui no máximo uma vez, mesmo em streaming.

## Estratégia e resultado

Extensões internas para transportar usage e instruções de sistema sem alterar `RunMetrics`.

```ts
export interface ReasoningStrategy {
  readonly name: string;
  readonly systemPrompt?: string;
  run(input: ReasoningInput, options?: RunOptions): Promise<StrategyResult>;
}

export interface StrategyResult {
  answer: string;
  trace: TraceEvent[];
  metrics: RunMetrics; // { llmCalls, latencyMs } — inalterado
  reflection?: ReflectionSummary;
  usage?: TokenUsage;
}
```

| Estratégia | `systemPrompt` | `usage` |
|------------|----------------|---------|
| `react` | `SYSTEM_PROMPT` ou `options.prompt` | `counter.usage()` |
| `plan-and-execute` | `PLANNER_PROMPT` | `counter.usage()` |
| `reflect:react` | herdado da base | soma base + crítico + regenerações |
| `reflect:plan-and-execute` | herdado da base | soma base + crítico + regenerações |
| fake de teste | opcional; ausente → `0` no breakdown | opcional; ausente → `null` |

- `RunMetrics` permanece `{ llmCalls, latencyMs }` para não alterar arena e bench.
- `usage` é opcional para preservar estratégias e testes existentes.
- `sumUsage` combina usages nulos e não nulos sem perder a informação de indisponibilidade.

## ChatMetrics

Contrato público de `metrics` na resposta `200` do chat.

```ts
export interface ChatMetrics {
  llmCalls: number;
  latencyMs: number;
  historyMessages: number;
  promptTokens: number | null;
  contextBreakdown: ContextBreakdown;
}
```

| Campo | Tipo | Regra |
|-------|------|-------|
| `llmCalls` | inteiro `>= 0` | inalterado |
| `latencyMs` | inteiro `>= 0` | inalterado |
| `historyMessages` | inteiro `>= 0` | inalterado; conta as mensagens carregadas para o turno |
| `promptTokens` | inteiro `>= 0` ou `null` | real, agregado de todas as chamadas do turno |
| `contextBreakdown` | objeto | estimativa por fonte, sempre presente |

- `promptTokens` não é estimado e não usa `contextBreakdown` como fallback.
- `contextBreakdown` é calculado antes da execução da estratégia.
- Respostas de erro (`400`, `404`, `422`, `500`, `504`) não contêm `ChatMetrics`.

## Formatos brutos de usage aceitos

O extrator lê o resultado de uma chamada de modelo no formato do LangChain:

```ts
interface LLMResultLike {
  generations?: Array<Array<{
    message?: {
      usage_metadata?: {
        input_tokens?: unknown;
        output_tokens?: unknown;
        total_tokens?: unknown;
      };
    };
  }>>;
  llmOutput?: {
    tokenUsage?: {
      promptTokens?: unknown;
      completionTokens?: unknown;
      totalTokens?: unknown;
    };
  };
}
```

Precedência:

1. `llmOutput.tokenUsage.promptTokens`, se inteiro `>= 0`.
2. `generations[0][0].message.usage_metadata.input_tokens`, se inteiro `>= 0`.
3. `null`.

Se ambos existirem, apenas o primeiro é usado. O extrator é defensivo e nunca lança por causa de formato inesperado.

## LongConversationRun

Execução do script de conversa longa.

```ts
export interface LongConversationRun {
  baseUrl: string;
  turns: number;
  conversationId: string;
  userId: string;
}
```

| Campo | Regra |
|-------|-------|
| `baseUrl` | `BASE_URL` ou `http://localhost:3000`; barra final normalizada |
| `turns` | `TURNS` ou `8`; inteiro `>= 1` |
| `conversationId` | obtido da primeira resposta `200` e reutilizado nos turnos seguintes |
| `userId` | fixo de demonstração (`u-longa`), consistente entre turnos |

Saída por turno:

```text
turno 1: promptTokens=123
turno 2: promptTokens=456
turno 3: promptTokens=n/a
```

- stdout: exatamente uma linha por turno.
- stderr: `conversa=<id>` e mensagens de erro.
- `n/a` representa `metrics.promptTokens === null`.

## Ciclo de vida de um turno

```text
POST /chat
  -> valida body com zod
  -> carrega histórico (janela existente)
  -> recupera memórias e normaliza fatos injetados
  -> seleciona estratégia
  -> estima contextBreakdown (system + history + memories + request)
  -> executa estratégia; callback acumula usage real de cada chamada
  -> agrega usage da base/crítico/regenerações quando houver reflexão
  -> persiste user + assistant
  -> responde 200 com answer, trace, conversationId e metrics
```

- O breakdown é um retrato do contexto montado, não do que cada chamada interna consumiu.
- O usage é acumulado durante a execução e não é persistido.
- Falhas antes da resposta não produzem métricas parciais.
- Requisições concorrentes têm contadores e breakdowns independentes.

## Relacionamentos

- Um turno possui exatamente um `ContextBreakdown` e um `TokenUsage` agregado.
- Uma estratégia declara no máximo um `systemPrompt` principal.
- `StrategyResult.usage` alimenta `ChatMetrics.promptTokens`.
- `ContextBreakdown` é derivado de `history`, `memories`, `request` e `systemPrompt`; não tem relação com SQLite.
- `LongConversationRun` consome `ChatMetrics.promptTokens` de cada turno, sem criar estado no servidor além da conversa já persistida.

## Validações e erros

| Situação | Comportamento |
|----------|---------------|
| `usage` ausente ou `promptTokens: null` | `metrics.promptTokens = null`; nenhum erro |
| Usage parcial | soma dos valores reportados; nenhum erro |
| `promptTokens: 0` | mantém `0`; não vira `null` |
| Valor inválido no callback | ignora o valor; não lança |
| `contextBreakdown` sem fonte | campo `0`; objeto sempre completo |
| Texto vazio | `estimateTokens` retorna `0` |
| Estratégia fake sem `systemPrompt` | `system = 0` |
| Resposta de erro | sem `promptTokens` e sem `contextBreakdown` |
| Script com JSON inválido | erro em stderr e exit code não zero |
| Script com `metrics.promptTokens` ausente | erro em stderr e exit code não zero |
