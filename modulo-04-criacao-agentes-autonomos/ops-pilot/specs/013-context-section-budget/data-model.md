# Data Model: Orçamento de Contexto por Seção (ContextBuilder)

**Feature**: `013-context-section-budget` | **Date**: 2026-12-15

Entidades derivadas da [spec](./spec.md). A feature é pura em memória: nenhuma tabela, coluna ou migração é criada.

## ContextBudget

Tetos em tokens estimados por seção opcional, com defaults fixos e sobreposição por ambiente.

```ts
export interface ContextBudget {
  summary: number;
  window: number;
  memories: number;
}
```

| Campo | Tipo | Padrão | Regra | Origem |
|-------|------|--------|-------|--------|
| `summary` | inteiro ≥ 0 | `200` | `CONTEXT_BUDGET_SUMMARY`; inválido → padrão | FR-003, FR-004, FR-005 |
| `window` | inteiro ≥ 0 | `1200` | `CONTEXT_BUDGET_WINDOW`; inválido → padrão | FR-003, FR-004, FR-005 |
| `memories` | inteiro ≥ 0 | `300` | `CONTEXT_BUDGET_MEMORIES`; inválido → padrão | FR-003, FR-004, FR-005 |

Invariantes:

- Sempre os três campos presentes, todos inteiros não negativos.
- Nunca lança por valor inválido; cada seção funciona independentemente.
- Valores `0` são válidos e zeram/omitem a seção correspondente.

## ScoredMemory

Fato relevante recuperado com sua pontuação de relevância.

```ts
export interface ScoredMemory {
  fact: string;
  score: number;
}
```

| Campo | Tipo | Regra | Origem |
|-------|------|-------|--------|
| `fact` | string | Normalizado com `trim`; vazio é descartado antes do orçamento | FR-010, Edge Cases |
| `score` | number | Menor score é descartado primeiro; empate remove o de maior índice na ordem recebida | FR-010, FR-011 |

Invariantes:

- Unidade indivisível: nunca é truncado.
- A ordem relativa dos itens retidos é a mesma da entrada.
- O cálculo usa a ordem recebida (já ordenada por score desc pelo recall) para o desempate.

## ContextSections

Resultado da aplicação do orçamento às seções opcionais.

```ts
export interface ContextSections {
  summary: string;           // vazio se omitido/truncado a zero
  history: HistoryMessage[]; // subconjunto cronológico da janela
  memories: string[];        // fatos retidos na ordem recebida
}
```

Invariantes:

- `estimateTokens` do resumo ≤ `budget.summary` (quando não vazio).
- Soma de `estimateTokens(content)` das mensagens ≤ `budget.window`.
- Soma de `estimateTokens(fact)` das memórias ≤ `budget.memories`.
- Seções vazias não geram bloco nem cabeçalho no prompt.
- `system` e `objective` não pertencem a `ContextSections`: nunca são alterados.

## BuiltContext

Retorno do builder puro.

```ts
export interface BuiltContext {
  prompt: string;
  sections: ContextSections;
  breakdown: ContextBreakdown;
}
```

| Campo | Regra | Origem |
|-------|-------|--------|
| `prompt` | Formato canônico: system (externo à estratégia) → resumo → janela → memórias → pedido atual | FR-006, FR-007, FR-012 |
| `sections` | Seções efetivamente retidas após corte | FR-008, FR-009, FR-010 |
| `breakdown` | `system` intacto; `history` = resumo retido + janela retida; `memories` = fatos retidos; `request` intacto; `total` = soma | FR-015 |

Invariantes:

- Determinístico: mesmas entradas + mesmo budget → mesmo `BuiltContext`.
- Puro: entradas (`history`, `memories`, `summary`, `objective`, `env`) nunca são mutadas.
- `prompt` contém `objective` completo e inalterado no bloco final (ou como único conteúdo se não houver seções opcionais).

## Histórico e resumo existentes

- **HistoryMessage**: `{ role: "user" | "assistant"; content: string }` já existente em `src/agents/history.ts`; a janela retida é um prefixo descartado do início e o restante preservado em ordem.
- **Summary**: `string` opcional vindo de `conversationStore.getSummary(id)?.text`; tratado como bloco único e truncado pelo *final* quando excede o teto.

## Fluxo no turno de chat

```text
runChat
  ├─ carrega histórico (lastMessages) e resumo (getSummary)
  ├─ executa sumarização best-effort quando configurada
  ├─ seleciona estratégia (selectStrategy)
  ├─ recall memórias → [{ fact, score }]
  ├─ parseContextBudget(env ?? process.env)
  ├─ buildContext({ system, summary, history, memories, objective }, budget)
  │    ├─ trunca resumo ao teto
  │    ├─ descarta mensagens antigas até caber
  │    ├─ descarta memórias de menor score até caber
  │    └─ compõe prompt + breakdown
  ├─ strategy.run({ objective: built.prompt })
  └─ metrics.contextBreakdown = built.breakdown
```

Notas de compatibilidade:

- `historyMessages` em métricas continua sendo o total de mensagens carregadas do store, não o número retido (contrato atual de métricas).
- `composePrompt` em `src/agents/history.ts` permanece utilizável por testes existentes; pode delegar à formatação compartilhada do builder sem aplicar cortes quando chamado sem budget, ou aplicar defaults de forma compatível.
- Nenhuma alteração em `conversation_summaries`, `conversations`, `messages` ou `memories`.
