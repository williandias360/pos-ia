# Contrato: ContextBuilder (interno)

**Feature**: `013-context-section-budget` | **Date**: 2026-12-15

Módulo puro `src/context/context-builder.ts`. Sem IO, sem leitura implícita de `.env` (env recebido por parâmetro com default `process.env`).

## Tipos públicos

```ts
export interface ContextBudget {
  summary: number;   // default 200
  window: number;    // default 1200
  memories: number;  // default 300
}

export interface ScoredMemory {
  fact: string;
  score: number;
}

export interface BuildContextInput {
  system?: string;
  summary?: string;
  history: ReadonlyArray<HistoryMessage>;
  memories: ReadonlyArray<ScoredMemory>;
  objective: string;
}

export interface BuiltContext {
  prompt: string;
  sections: ContextSections;
  breakdown: ContextBreakdown;
}
```

## Funções

### `parseContextBudget(env?: NodeJS.ProcessEnv): ContextBudget`

- Lê `CONTEXT_BUDGET_SUMMARY`, `CONTEXT_BUDGET_WINDOW`, `CONTEXT_BUDGET_MEMORIES`.
- Aceita strings de dígitos que representem inteiro ≥ 0.
- Ausente, vazio, negativo, fracionário, com espaços/sinais ou não numérico → padrão da seção.
- Nunca lança.

### `buildContext(input: BuildContextInput, budget: ContextBudget): BuiltContext`

Garantias:

- `system` e `objective` nunca são truncados, reordenados ou descartados.
- Resumo: se `estimateTokens(summary) > budget.summary`, trunca para `budget.summary * 4` code points preservando o início; vazio após trim é omitido.
- Janela: remove a partir do início (mais antiga) até `sum(estimateTokens(content)) <= budget.window`; nunca divide mensagem; ordem cronológica preservada.
- Memórias: normaliza fatos (trim, sem vazios), remove iterativamente o menor score (empate: maior índice na ordem recebida) até caber; ordem relativa preservada; unidade indivisível.
- Prompt: blocos não vazios na ordem resumo, histórico, memórias, pedido atual, com os rótulos atuais:
  - `[Resumo da conversa anterior]`
  - `[Histórico recente da conversa]` com `Usuário: ` / `Assistente: `
  - `[Memórias relevantes do usuário]` com `- `
  - `[Pedido atual]`
  - Sem blocos opcionais, retorna `objective` como está.
- Não muta `input` nem `budget`.
- Determinístico.

### Breakdown

- `system = estimateTokens(system ?? "")`
- `history = estimateTokens(summaryRetido) + Σ estimateTokens(mensagemRetida.content)`
- `memories = Σ estimateTokens(fatoRetido)`
- `request = estimateTokens(objective)`
- `total = system + history + memories + request`

## Integração em `runChat`

- `runChat` seleciona a estratégia, chama `buildContext` uma vez com `system: strategy.systemPrompt`, resumo, histórico, memórias com score e `request.message`, usando `parseContextBudget(options.env ?? process.env)`.
- `strategy.run({ objective: built.prompt })` — todas as estratégias e variantes refletidas recebem o mesmo prompt.
- `metrics.contextBreakdown = built.breakdown`.
- `metrics.historyMessages` permanece o total de mensagens carregadas do store.
- `ChatRunOptions` ganha `env?: NodeJS.ProcessEnv` opcional (default `process.env`).
