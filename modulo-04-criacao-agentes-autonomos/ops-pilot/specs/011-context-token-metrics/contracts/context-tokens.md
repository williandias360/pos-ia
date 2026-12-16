# Contract: `src/context/tokens.ts`

**Feature**: `011-context-token-metrics` | **Date**: 2026-12-14

Módulo puro de medição. Não faz IO, não lê `.env`, não chama modelo e não depende de estado global.

```ts
import type { LLMResult } from "@langchain/core/outputs";

export interface ContextBreakdown {
  system: number;
  history: number;
  memories: number;
  request: number;
  total: number;
}

export interface ContextBreakdownInput {
  system?: string;
  history?: ReadonlyArray<string>;
  memories?: ReadonlyArray<string>;
  request: string;
}

export interface TokenUsage {
  promptTokens: number | null;
}

export function estimateTokens(text: string): number;
export function estimateContextBreakdown(
  input: ContextBreakdownInput,
): ContextBreakdown;
export function extractPromptTokens(output: LLMResult): number | null;
export function sumUsage(
  ...usages: ReadonlyArray<TokenUsage | undefined>
): TokenUsage;
```

## `estimateTokens(text)`

Fórmula: `Math.ceil(Array.from(text).length / 4)`.

| Entrada | Saída | Motivo |
|---------|-------|--------|
| `""` | `0` | texto vazio |
| `"a"` | `1` | 1/4 arredonda para 1 |
| `"abcd"` | `1` | 4/4 = 1 |
| `"abcde"` | `2` | 5/4 = 1,25 → 2 |
| `"abcdefgh"` | `2` | 8/4 = 2 |
| `"abcdefghi"` | `3` | 9/4 = 2,25 → 3 |
| `"olá\nmundo"` | `3` | 9 caracteres / 4 → 3 |

Garantias:

- Sempre retorna inteiro `>= 0`.
- Nunca lança para uma string.
- Espaços, acentos e quebras de linha contam como caracteres.
- `Array.from` conta code points, então um par substituto não vira dois caracteres.
- Determinístico: o mesmo texto produz o mesmo resultado.

## `estimateContextBreakdown(input)`

| Campo | Cálculo | Default |
|-------|---------|---------|
| `system` | `estimateTokens(input.system ?? "")` | `0` |
| `history` | soma de `estimateTokens(content)` para cada item | `0` |
| `memories` | soma de `estimateTokens(fact)` para cada item | `0` |
| `request` | `estimateTokens(input.request)` | obrigatório |
| `total` | `system + history + memories + request` | — |

Exemplo:

```ts
estimateContextBreakdown({
  system: "Você é o OpsPilot.",
  history: ["Liste os alertas.", "Há 3 alertas."],
  memories: ["Prefere alertas por serviço."],
  request: "E os incidentes?",
});
// {
//   system: 5,
//   history: 9,
//   memories: 7,
//   request: 4,
//   total: 25
// }
```

Garantias:

- Não muta `input`, arrays ou strings.
- Campos ausentes viram `0`, nunca `undefined`.
- `total` é a soma exata dos quatro campos, sem nova estimativa.
- Não inclui rótulos, separadores, schemas de ferramentas ou prompts auxiliares.
- Não conhece `Message`, `Memory`, `Request` ou `Response`; recebe apenas textos.

## `extractPromptTokens(output)`

Lê o usage de um `LLMResult` do LangChain.

Precedência:

1. `output.llmOutput?.tokenUsage?.promptTokens`, se inteiro `>= 0`.
2. `output.generations?.[0]?.[0]?.message?.usage_metadata?.input_tokens`, se inteiro `>= 0`.
3. `null`.

| Caso | Resultado |
|------|-----------|
| `llmOutput.tokenUsage.promptTokens = 42` | `42` |
| `usage_metadata.input_tokens = 43` e sem `llmOutput` | `43` |
| Ambos presentes (`42` e `43`) | `42`; não soma |
| `promptTokens = 0` | `0` |
| `promptTokens = -1` | tenta o metadado; se ausente, `null` |
| `promptTokens = 1.5` | tenta o metadado; se ausente, `null` |
| `promptTokens = "42"` | tenta o metadado; se ausente, `null` |
| `output` vazio ou malformado | `null` |

Garantias:

- Nunca lança por formato inesperado.
- Não confunde `0` com ausência.
- Não conta a mesma chamada duas vezes.
- Não soma gerações múltiplas; usa a primeira disponível.

## `sumUsage(...usages)`

Combina usages de chamadas ou de resultados de estratégia.

| Entrada | Saída |
|---------|-------|
| `{ promptTokens: null }`, `undefined` | `{ promptTokens: null }` |
| `{ promptTokens: 40 }`, `{ promptTokens: null }` | `{ promptTokens: 40 }` |
| `{ promptTokens: 40 }`, `{ promptTokens: 60 }` | `{ promptTokens: 100 }` |
| `{ promptTokens: 0 }`, `undefined` | `{ promptTokens: 0 }` |
| `undefined`, `undefined` | `{ promptTokens: null }` |

- Um valor não nulo marca o resultado como coberto.
- `null` e `undefined` contribuem com `0`, mas não inventam cobertura.
- Não muta as entradas.

## Uso no restante do sistema

- `CountingCallbackHandler.handleLLMEnd` chama `extractPromptTokens` e acumula o valor.
- `react` e `plan-and-execute` expõem `usage: counter.usage()` no `StrategyResult`.
- `withReflection` chama `sumUsage` para base, crítico e regenerações.
- `chat-service` chama `estimateContextBreakdown` com `systemPrompt`, histórico, memórias normalizadas e mensagem atual.
- `metrics.promptTokens` recebe `result.usage?.promptTokens ?? null`.
