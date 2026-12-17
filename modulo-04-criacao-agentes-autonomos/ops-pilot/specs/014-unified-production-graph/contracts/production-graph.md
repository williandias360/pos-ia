# Contract: Production Graph (`src/graph/production-graph.ts`)

**Feature**: `014-unified-production-graph` | **Date**: 2026-12-15

Contrato interno do grafo unificado de produção. Sem IO de persistência, HTTP ou leitura implícita de `.env`: dependências são injetadas.

## Exports públicos

```ts
export const ROUTE_NAMES = ["react", "planExecute", "reflect"] as const;
export type RouteName = (typeof ROUTE_NAMES)[number];
export type RouteSource = "router" | "override" | "fallback";

export const ROUTE_TABLE: ReadonlyArray<{
  route: RouteName;
  strategy: string; // nome exibido na tabela
  whenToUse: string;
}>;

export const ROUTER_SYSTEM_PROMPT: string;
export const routeDecisionSchema: z.ZodObject<{
  route: z.ZodEnum<["react", "planExecute", "reflect"]>;
  reason: z.ZodString;
}>;

export function buildRouterPrompt(): string;

export function resolveOverrideRoute(
  registry: StrategyRegistry,
  strategy: string,
  reflect: boolean,
): {
  route: RouteName;
  nodeName: "react" | "planExecute" | "reflect";
  strategy: ReasoningStrategy;
};

export function mapRouteToStrategyKey(
  registry: StrategyRegistry,
  route: RouteName,
  reflect: boolean,
): {
  route: RouteName;
  nodeName: "react" | "planExecute" | "reflect";
  strategy: ReasoningStrategy;
} | undefined;

export function tagTraceEvents(
  events: ReadonlyArray<TraceEvent>,
  node: GraphNode,
): TraceEvent[];

export function consolidateGraphTrace(
  routeEvent: TraceEvent,
  strategyEvents: ReadonlyArray<TraceEvent>,
  answer: string,
): TraceEvent[];

export function adjustBreakdownSystem(
  breakdown: ContextBreakdown,
  systemPrompt: string | undefined,
): ContextBreakdown;

export function createProductionGraph(options: {
  registry: StrategyRegistry;
  llm?: BaseChatModel;
  env?: NodeJS.ProcessEnv;
}): {
  invoke(input: ProductionGraphInput): Promise<ProductionGraphResult>;
};
```

## Tabela e prompt do roteador

`ROUTER_SYSTEM_PROMPT`/`buildRouterPrompt()` é determinístico e contém uma tabela markdown com as três rotas:

| Estratégia | Rota | Quando usar |
|------------|------|-------------|
| ReAct | `react` | Pedidos diretos ou investigação simples com poucas ferramentas e resposta rápida |
| Plan-and-Execute | `planExecute` | Pedidos com múltiplos passos, dependências ou necessidade de plano explícito/replanejamento |
| Reflexão | `reflect` | Pedidos críticos ou ambíguos em que a resposta precisa de verificação/crítica antes de ser entregue |

O prompt também instrui a retornar `route` (uma das três rotas) e `reason` (justificativa curta em português), sem inventar dados, e informa o formato estruturado esperado. Não inclui timestamps, ordem não determinística ou conteúdo variável.

## Schema e decisão

- `routeDecisionSchema`: `route` é `z.enum(["react", "planExecute", "reflect"])`; `reason` é `z.string().trim().min(1)`.
- O roteador é criado com `llm.withStructuredOutput(routeDecisionSchema, { name: "route" })`.
- Invocação: `[SystemMessage(ROUTER_SYSTEM_PROMPT), HumanMessage(objective)]`, onde `objective` é o prompt orçado montado pelo nó `contexto`.
- Todo retorno é revalidado com `routeDecisionSchema.safeParse`; `route` fora do enum ou `reason` vazio é inválido.

## Nós do grafo

```text
START → contexto → roteador ─┬─("react")───────→ react ───────┐
                              ├─("planExecute")→ planExecute ─┤→ resposta → END
                              └─("reflect")────→ reflect ─────┘
```

### `contexto`

- Chama `parseContextBudget(env ?? process.env)` e `buildContext({ summary, history, memories, objective: message })` sem `system`.
- Devolve `objective = built.prompt` e `contextBreakdown = built.breakdown`.
- Não gera evento de trace.
- Não acessa store, rede ou modelo.

### `roteador`

Entrada: `objective`, `strategyOverride`, `reflect`.

1. **Override** (`strategyOverride` presente e já validado antes do grafo):
   - Não chama o modelo.
   - Mapeia para `route`/`nodeName`/`strategy` via `resolveOverrideRoute`.
   - Emite `route` com `source: "override"`, `reason` determinístico (não vazio), `node: "roteador"`.
2. **Decisão automática** (`strategyOverride` ausente):
   - Se não houver `llm` ou a chave da estratégia da rota não existir no registry → fallback `react`.
   - Caso contrário, mede a chamada com `CountingCallbackHandler`/`buildMetrics`/`counter.usage()`, invoca o runnable estruturado e revalida.
   - Saída válida → `route` da decisão, `reason` do modelo, `source: "router"`.
   - Qualquer erro, saída inválida, rota desconhecida ou `reason` vazio → fallback `react`, `source: "fallback"`, justificativa determinística.
   - Aplica `reflect: true` uma única vez via `selectStrategy` (sem dupla reflexão em nome `reflect:*`).
   - `nodeName` derivado da estratégia efetiva: `reflect:*` → `reflect`; `plan-and-execute` → `planExecute`; demais bases → `react`.
3. Em todos os casos, emite exatamente um evento `route` (`node: "roteador"`), define `selectedStrategy`/`nodeName` e soma métricas/usage do roteador ao estado.

### `react` / `planExecute` / `reflect`

- Executa somente `selectedStrategy.run({ objective })`.
- Retaggeia **todos** os eventos de `result.trace` com `node = nodeName` e remove eventos `type === "answer"`.
- Guarda `answer = result.answer` e soma `result.metrics`/`result.usage`.
- Não chama o roteador nem outro nó de estratégia.

### `resposta`

- Não chama modelo nem ferramenta.
- Produz o trace final via `consolidateGraphTrace(routeEvent, strategyEvents, answer)`:
  1. evento `route` (origem `router`/`override`/`fallback`, `node: "roteador"`);
  2. eventos da estratégia, todos com `node: nodeName` e sem `answer`;
  3. exatamente um `{ type: "answer", content: answer, node: "resposta" }`.
- Ajusta `contextBreakdown` via `adjustBreakdownSystem(breakdown, selectedStrategy.systemPrompt)` (`system = estimateTokens(systemPrompt ?? "")`, `total = system + history + memories + request`).
- Devolve `{ answer, trace, metrics, usage, contextBreakdown }`.

## Mapeamento de rota e override

| Origem | Valor recebido | Chave no registry | `route` no trace | `nodeName` |
|--------|----------------|-------------------|------------------|------------|
| Rota do roteador | `react` | `react` | `react` | `react` |
| Rota do roteador | `planExecute` | `plan-and-execute` | `planExecute` | `planExecute` |
| Rota do roteador | `reflect` | `reflect:react` | `reflect` | `reflect` |
| Override | `react` | `react` | `react` | `react` |
| Override | `plan-and-execute` | `plan-and-execute` | `planExecute` | `planExecute` |
| Override | `reflect:react` | `reflect:react` | `reflect` | `reflect` |
| Override | `reflect:plan-and-execute` | `reflect:plan-and-execute` | `reflect` | `reflect` |
| Override + `reflect: true` | nome base | `selectStrategy(registry, nome, true)` | rota da estratégia efetiva | conforme estratégia efetiva |
| Fallback | — | `react` | `react` | `react` |

- `strategy` desconhecido nunca chega ao grafo: `runChat` lança `UnknownStrategyError` com `validStrategies: [...registry.names]`.
- `reflect: true` com nome já `reflect:*` não chama `registry.reflect`.
- Nomes customizados em registry de teste: `reflect:*` → nó `reflect`; `plan-and-execute` → nó `planExecute`; demais → nó `react`.

## Contrato de erro

- Falha do roteador → nunca lança; fallback `react` registrado no trace.
- Falha da estratégia selecionada → propaga o erro original (o controller traduz `ChatTimeoutError` → `504`, demais → `500`, preservando o comportamento atual).
- `invoke` não valida novamente `strategy` desconhecido; essa é responsabilidade da fronteira/serviço antes do grafo.

## Determinismo e pureza

- `buildRouterPrompt()` retorna string idêntica a cada chamada.
- Para o mesmo estado inicial, mesmas respostas estruturadas do roteador e mesmas saídas fake de estratégia, o resultado (rota, trace, contagens) é idêntico.
- Helpers puros não mutam listas/objetos recebidos; o grafo não muta `input` do chamador.
