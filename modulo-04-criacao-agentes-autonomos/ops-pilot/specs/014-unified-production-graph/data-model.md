# Data Model: Grafo Unificado de Produção

**Feature**: `014-unified-production-graph` | **Date**: 2026-12-15

Entidades derivadas da [spec](./spec.md). A feature não cria tabelas, colunas ou migrações: o grafo opera em memória sobre dados carregados pelo `runChat`; persistência continua nos stores existentes.

## GraphNode

Identificador estável do nó que originou um evento de trace ou executou uma etapa do grafo.

```ts
export type GraphNode =
  | "contexto"
  | "roteador"
  | "react"
  | "planExecute"
  | "reflect"
  | "resposta";
```

Regras:

- Sempre um dos seis valores acima; nunca vazio.
- `contexto` pode não produzir eventos de conversa; quando houver evento do contexto, usa `node: "contexto"`.
- Eventos do nó `roteador` (decisão, override ou fallback) usam `node: "roteador"`.
- Eventos de estratégia no trace do grafo usam o nó executado (`react`, `planExecute` ou `reflect`), mesmo que a estratégia interna tenha produzido eventos com outro nó.
- O evento final `answer` do grafo usa `node: "resposta"`.

Origem: FR-007, FR-008; Assumptions da spec.

## RouteName, RouteSource e RouteDecision

```ts
export type RouteName = "react" | "planExecute" | "reflect";
export type RouteSource = "router" | "override" | "fallback";

export const routeDecisionSchema = z.object({
  route: z.enum(["react", "planExecute", "reflect"]),
  reason: z.string().trim().min(1),
});

export type RouteDecision = z.infer<typeof routeDecisionSchema>;
```

| Campo | Tipo | Regra | Origem |
|-------|------|-------|--------|
| `route` | `RouteName` | Uma das três rotas da tabela do roteador | FR-003, FR-004 |
| `reason` | string | Após `trim`, mínimo 1 caractere; vai para o evento `route` | FR-003, FR-006 |
| `source` | `RouteSource` | `router` (decisão do modelo), `override` (estratégia informada no `/chat`) ou `fallback` (rota `react` por falha/saída inválida/ausência de modelo) | FR-005, FR-006, FR-012 |

Invariantes:

- `fallback` sempre tem `route: "react"` e justificativa determinística.
- `override` não realiza chamada de decisão ao roteador.
- `source: "router"` só existe quando a saída estruturada passou em `safeParse` com `route` válida e `reason` não vazia.

## TraceEvent (alterado)

União discriminada por `type`, agora com `node` obrigatório e novo tipo `route`.

```ts
export type TraceEvent =
  | { type: "thought"; content: string; node: GraphNode }
  | { type: "action"; tool: ToolName; args: Record<string, unknown>; content?: string; node: GraphNode }
  | { type: "observation"; content: string; tool?: ToolName; node: GraphNode }
  | { type: "plan"; steps: string[]; content?: string; node: GraphNode }
  | { type: "critique"; content: string; node: GraphNode }
  | { type: "route"; route: RouteName; reason: string; source?: RouteSource; node: "roteador" }
  | { type: "answer"; content: string; node: GraphNode };
```

Regras de validação e origem:

- `node` é obrigatório em todo evento; produtores existentes (ReAct, Plan-and-Execute, Reflection, `messagesToTrace`) estampam o nó conforme a estratégia (`react`, `planExecute` ou `reflect`).
- Eventos `route` carregam `route`, `reason`, `source` e `node: "roteador"`.
- Em eventos da estratégia, `content`/`steps`/`tool`/`args` mantêm o formato atual.
- No trace consolidado do grafo existe exatamente um evento `route` (posição após o contexto, antes dos eventos da estratégia) e exatamente um evento `answer` no final, com `node: "resposta"`.
- Eventos `answer` internos das estratégias são removidos na consolidação do grafo; o texto final vem da resposta da estratégia.
- `formatTrace` exibe `[node]` em todo evento; `route` é formatado de forma determinística com rota, origem e justificativa.

Origem: FR-006, FR-007, FR-008, FR-009.

## ProductionGraphInput

Dados de um turno carregados pelo `runChat` e entregues ao grafo.

```ts
export interface ProductionGraphInput {
  message: string;
  summary?: string;
  history: ReadonlyArray<ContextMessage>;
  memories: ReadonlyArray<ScoredMemory>;
  strategy?: string;   // override explícito vindo do /chat
  reflect?: boolean;   // default false
}
```

| Campo | Tipo | Regra | Origem |
|-------|------|-------|--------|
| `message` | string | Mensagem já validada/normalizada pelo `/chat` | FR-001, FR-013 |
| `summary` | string opcional | Resumo persistido a ser orçado pelo nó `contexto` | FR-002 |
| `history` | lista de mensagens | Janela recente a ser orçada; ordem preservada | FR-002 |
| `memories` | lista `{ fact, score }` | Memórias relevantes do usuário após recall | FR-002 |
| `strategy` | string opcional | Se presente, validado contra `registry.names` antes do grafo e usado como override | FR-011, FR-012, FR-013 |
| `reflect` | boolean opcional | Default `false`; aplicado no máximo uma vez via `selectStrategy` | FR-014 |

Invariantes:

- Entradas nunca são mutadas.
- `strategy` desconhecido não chega ao grafo: `runChat` lança `UnknownStrategyError` antes do contexto/roteador/estratégia.
- `message`, `summary`, `history` e `memories` alimentam uma única chamada a `buildContext` no nó `contexto`.

## ProductionGraphOptions

Dependências injetadas na fábrica do grafo.

```ts
export interface ProductionGraphOptions {
  registry: StrategyRegistry;
  llm?: BaseChatModel;          // modelo do roteador; ausente → fallback react
  env?: NodeJS.ProcessEnv;      // orçamento CONTEXT_BUDGET_*; default process.env
}

export interface ProductionGraph {
  invoke(input: ProductionGraphInput): Promise<ProductionGraphResult>;
}
```

Regras:

- `llm` quando presente é usado apenas no nó `roteador`, com `withStructuredOutput(routeDecisionSchema, { name: "route" })`.
- `registry` fornece as estratégias (`react`, `plan-and-execute`, `reflect:react`, `reflect:plan-and-execute`) e o método `reflect` para `reflect: true`.
- `env` é lido uma vez por turno pelo nó `contexto` via `parseContextBudget`.

Origem: FR-001, FR-003, FR-005, FR-014; integração em decisão 8 do research.

## ProductionGraphState

Estado interno do `StateGraph` (não persistido).

| Campo | Tipo | Redutor / regra | Origem |
|-------|------|-----------------|--------|
| `message` | string | valor de entrada | Input |
| `summary` | string opcional | valor de entrada | Input |
| `history` | `ContextMessage[]` | valor de entrada | Input |
| `memories` | `ScoredMemory[]` | valor de entrada | Input |
| `strategyOverride` | string opcional | valor de entrada | Input |
| `reflect` | boolean | valor de entrada (default false) | Input |
| `objective` | string | definido pelo nó `contexto` (`built.prompt`) | FR-002 |
| `contextBreakdown` | `ContextBreakdown` | definido pelo nó `contexto`; `system` ajustado no nó `resposta` | FR-002, FR-015 |
| `route` | `RouteName` | definido no nó `roteador` | FR-003, FR-006 |
| `routeReason` | string | definido no nó `roteador` | FR-006 |
| `routeSource` | `RouteSource` | definido no nó `roteador` | FR-006 |
| `selectedStrategy` | `ReasoningStrategy` | selecionada uma vez no nó `roteador` | FR-014 |
| `nodeName` | `GraphNode` | `react` / `planExecute` / `reflect`, derivado da estratégia selecionada | FR-001, FR-007 |
| `answer` | string | definido pelo nó da estratégia | FR-008 |
| `trace` | `TraceEvent[]` | concatenação (`current.concat(update)`), default `[]` | FR-006, FR-007, FR-008 |
| `metrics` | `RunMetrics` | soma de `llmCalls`/`latencyMs` | FR-010 |
| `usage` | `TokenUsage` | `sumUsage` acumulando uso do roteador e estratégia | FR-010 |
| `routeTrace` | `RouteTraceEvent` | evento `route` produzido no nó `roteador`, prefixado ao trace final | FR-006 |

Transições:

```text
START → contexto → roteador ─┬─(nodeName="react")───────→ react ───────┐
                              ├─(nodeName="planExecute")→ planExecute ─┤→ resposta → END
                              └─(nodeName="reflect")────→ reflect ─────┘
```

Invariantes:

- Exatamente um nó de estratégia executa por invocação.
- O nó `contexto` executa antes do `roteador` e é a única chamada a `buildContext`.
- O nó `resposta` não chama modelo nem ferramenta.
- Falhas no roteador não interrompem o fluxo (fallback `react`).
- Falhas na estratégia propagam como hoje (mapeadas para `504`/`500` no controller; `UnknownStrategyError` não ocorre aqui).

## ProductionGraphResult

Saída do grafo consumida pelo `runChat`.

```ts
export interface ProductionGraphResult {
  answer: string;
  trace: TraceEvent[];
  metrics: RunMetrics;
  usage?: TokenUsage;
  contextBreakdown: ContextBreakdown;
}
```

Regras:

- `trace`: `[routeEvent, ...eventosDaEstrategiaSemAnswerComNodeDoNo, answerEventComNodeAnswer]`.
- `answer`: resposta final da estratégia selecionada.
- `metrics`: chamadas/latência do roteador (quando houve chamada) + estratégia.
- `usage`: `sumUsage(routerUsage, strategyUsage)`; ausente/`null` quando nada reportou.
- `contextBreakdown`: seções retidas pelo nó `contexto`; `system = estimateTokens(selectedStrategy.systemPrompt ?? "")`; `total` recalculado como soma exata dos quatro campos.

Origem: FR-008, FR-009, FR-010, FR-015.

## ChatRequest (alterado) e ChatMetrics (preservado)

```ts
export interface ChatRequest {
  message: string;          // 1..4000 após trim
  conversationId?: string;  // não vazio após trim
  strategy?: string;        // opcional, sem default; não vazio após trim; deve existir no registry
  reflect: boolean;         // default false
  userId?: string;          // 1..200 após trim
}
```

| Campo | Regra nova | Origem |
|-------|------------|--------|
| `strategy` | Omitido → roteador decide; presente → override validado no registry e registrado em `route` com `source: "override"`; vazio/whitespace ou tipo inválido → `400`; desconhecido → `422` com `validStrategies: [...registry.names]` | FR-011, FR-012, FR-013 |

`ChatMetrics` permanece com `llmCalls`, `latencyMs`, `historyMessages`, `promptTokens` e `contextBreakdown` (formato atual); os valores de `llmCalls`/`latencyMs`/`promptTokens` passam a incluir o roteador quando houve chamada e o breakdown reflete a estratégia escolhida.

## Entidades existentes reutilizadas

- **ContextMessage / ScoredMemory / BuiltContext / ContextBreakdown**: definidos em `src/context/context-builder.ts` e `src/context/tokens.ts`; o nó `contexto` apenas chama `buildContext` e devolve `prompt`/`breakdown`.
- **ReasoningStrategy / StrategyResult / RunMetrics / TokenUsage**: contratos de `src/agents/strategy.ts` e `src/context/tokens.ts`; estratégias não mudam de assinatura de `run`, apenas estampam `node` nos eventos.
- **StrategyRegistry / selectStrategy**: `src/agents/index.ts`; inalterados, usados para seleção única e para `validStrategies` no erro `422`.
