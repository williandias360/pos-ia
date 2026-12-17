import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { z } from "zod";
import { ModelUnavailableError, UnknownStrategyError } from "../agents/errors.js";
import { selectStrategy, type StrategyRegistry } from "../agents/index.js";
import { buildMetrics, CountingCallbackHandler } from "../agents/metrics.js";
import {
  createModelResilienceTracker,
  mergeFallbackEvents,
  readModelResilienceSnapshot,
  runWithModelResilience,
  withModelNode,
} from "../agents/model-resilience.js";
import type {
  GraphNode,
  ReasoningStrategy,
  RouteName,
  RouteSource,
  RunMetrics,
  StrategyResult,
  TraceEvent,
} from "../agents/strategy.js";
import {
  buildContext,
  parseContextBudget,
  type ContextMessage,
  type ScoredMemory,
} from "../context/context-builder.js";
import {
  estimateTokens,
  sumUsage,
  type ContextBreakdown,
  type TokenUsage,
} from "../context/tokens.js";

export const ROUTE_NAMES = ["react", "planExecute", "reflect"] as const;

export interface RouteTableRow {
  readonly strategy: string;
  readonly route: RouteName;
  readonly whenToUse: string;
}

export const ROUTE_TABLE: ReadonlyArray<RouteTableRow> = Object.freeze([
  Object.freeze({
    strategy: "ReAct",
    route: "react",
    whenToUse:
      "Pedidos diretos ou investigação simples que exige poucas ferramentas e resposta rápida.",
  }),
  Object.freeze({
    strategy: "Plan-and-Execute",
    route: "planExecute",
    whenToUse:
      "Pedidos com múltiplos passos, dependências ou necessidade de plano explícito e replanejamento.",
  }),
  Object.freeze({
    strategy: "Reflexão",
    route: "reflect",
    whenToUse:
      "Pedidos críticos ou ambíguos em que a resposta precisa de verificação/crítica antes de ser entregue.",
  }),
]);

export function buildRouterPrompt(): string {
  const rows = ROUTE_TABLE.map(
    (row) => `| ${row.strategy} | ${row.route} | ${row.whenToUse} |`,
  );

  return [
    "Você é o roteador de estratégias do OpsPilot.",
    "Escolha exatamente uma rota para o pedido com base na tabela abaixo.",
    "",
    "| Estratégia | Rota | Quando usar |",
    "| --- | --- | --- |",
    ...rows,
    "",
    'Retorne uma decisão estruturada com os campos "route" e "reason".',
    'O campo "route" deve ser uma das rotas da tabela: react, planExecute (plan-and-execute) ou reflect.',
    'O campo "reason" deve ser uma frase curta em português justificando a escolha.',
  ].join("\n");
}

export const ROUTER_SYSTEM_PROMPT = buildRouterPrompt();

export const routerSchema = z.object({
  route: z.enum(ROUTE_NAMES),
  reason: z
    .string()
    .trim()
    .min(1)
    .describe("uma frase justificando a escolha"),
});

export const routeDecisionSchema = routerSchema;
export type RouteDecision = z.infer<typeof routerSchema>;

export const OVERRIDE_ROUTE_REASON = "Estratégia definida explicitamente na requisição.";
export const FALLBACK_ROUTE_REASON =
  "Roteador indisponível ou decisão inválida; usando react como fallback.";

export interface ProductionGraphInput {
  message: string;
  summary?: string;
  history: ReadonlyArray<ContextMessage>;
  memories: ReadonlyArray<ScoredMemory>;
  strategy?: string;
  reflect?: boolean;
}

export interface ProductionGraphOptions {
  registry: StrategyRegistry;
  llm?: BaseChatModel;
  env?: NodeJS.ProcessEnv;
}

export interface ProductionGraphResult {
  answer: string;
  trace: TraceEvent[];
  metrics: RunMetrics;
  usage?: TokenUsage;
  contextBreakdown: ContextBreakdown;
  modelUsed: string | null;
}

export interface ProductionGraph {
  invoke(input: ProductionGraphInput): Promise<ProductionGraphResult>;
}

export interface ResolvedRoute {
  route: RouteName;
  nodeName: "react" | "planExecute" | "reflect";
  strategy: ReasoningStrategy;
}

function nodeForRoute(route: RouteName): "react" | "planExecute" | "reflect" {
  return route;
}

function nodeForStrategy(strategyName: string, fallbackRoute: RouteName): "react" | "planExecute" | "reflect" {
  if (strategyName.startsWith("reflect:")) {
    return "reflect";
  }

  if (strategyName === "plan-and-execute") {
    return "planExecute";
  }

  return nodeForRoute(fallbackRoute);
}

function registryKeyForRoute(route: RouteName): string {
  switch (route) {
    case "react":
      return "react";
    case "planExecute":
      return "plan-and-execute";
    case "reflect":
      return "reflect:react";
  }
}

/**
 * Maps a canonical router route to an existing registry strategy. Applies
 * `reflect: true` at most once via `selectStrategy`. Returns `undefined` when
 * the required base strategy does not exist in the registry.
 */
export function mapRouteToStrategyKey(
  registry: StrategyRegistry,
  route: RouteName,
  reflect: boolean,
): ResolvedRoute | undefined {
  const key = registryKeyForRoute(route);

  if (!registry.get(key)) {
    return undefined;
  }

  const strategy = selectStrategy(registry, key, reflect);
  const nodeName = strategy.name.startsWith("reflect:")
    ? "reflect"
    : nodeForStrategy(strategy.name, route);

  return { route, nodeName, strategy };
}

/**
 * Resolves an explicit `/chat` strategy override to a graph route and node.
 * Does not call the router model. Returns `undefined` for unknown names.
 */
export function resolveOverrideRoute(
  registry: StrategyRegistry,
  strategyName: string,
  reflect: boolean,
): ResolvedRoute | undefined {
  if (!registry.get(strategyName)) {
    return undefined;
  }

  const strategy = selectStrategy(registry, strategyName, reflect);
  const baseName = strategyName.startsWith("reflect:")
    ? strategyName.slice("reflect:".length)
    : strategyName;
  const isReflected =
    strategyName.startsWith("reflect:") || strategy.name.startsWith("reflect:");
  const route: RouteName = isReflected
    ? "reflect"
    : baseName === "plan-and-execute"
      ? "planExecute"
      : "react";
  const nodeName = isReflected
    ? "reflect"
    : nodeForStrategy(strategy.name, route);

  return { route, nodeName, strategy };
}

/** Retags every non-answer event to the executed graph node. Pure. */
export function tagTraceEvents(
  events: ReadonlyArray<TraceEvent>,
  node: GraphNode,
): TraceEvent[] {
  return events
    .filter((event) => event.type !== "answer")
    .map((event) => ({ ...event, node }) as TraceEvent);
}

/** Builds the final trace with one route event, tagged events and one answer. Pure. */
export function consolidateGraphTrace(
  routeEvent: TraceEvent | undefined,
  strategyEvents: ReadonlyArray<TraceEvent>,
  answer: string,
): TraceEvent[] {
  const events: TraceEvent[] = [];
  if (routeEvent) {
    events.push(routeEvent);
  }
  events.push(...strategyEvents.filter((event) => event.type !== "answer"));
  events.push({ type: "answer", content: answer, node: "resposta" });
  return events;
}

/** Recomputes the `system` section and exact `total` for the selected strategy. Pure. */
export function adjustBreakdownSystem(
  breakdown: ContextBreakdown,
  systemPrompt: string | undefined,
): ContextBreakdown {
  const system = estimateTokens(systemPrompt ?? "");
  return {
    ...breakdown,
    system,
    total: system + breakdown.history + breakdown.memories + breakdown.request,
  };
}

const GraphState = Annotation.Root({
  message: Annotation<string>(),
  summary: Annotation<string>({
    reducer: (_current, update) => update,
    default: () => "",
  }),
  history: Annotation<ContextMessage[]>({
    reducer: (_current, update) => update,
    default: () => [],
  }),
  memories: Annotation<ScoredMemory[]>({
    reducer: (_current, update) => update,
    default: () => [],
  }),
  strategyOverride: Annotation<string>({
    reducer: (_current, update) => update,
    default: () => "",
  }),
  reflectEnabled: Annotation<boolean>({
    reducer: (_current, update) => update,
    default: () => false,
  }),
  objective: Annotation<string>({
    reducer: (_current, update) => update,
    default: () => "",
  }),
  contextBreakdown: Annotation<ContextBreakdown | undefined>({
    reducer: (_current, update) => update,
    default: () => undefined,
  }),
  route: Annotation<RouteName>({
    reducer: (_current, update) => update,
    default: () => "react",
  }),
  routeReason: Annotation<string>({
    reducer: (_current, update) => update,
    default: () => "",
  }),
  routeSource: Annotation<RouteSource>({
    reducer: (_current, update) => update,
    default: () => "router",
  }),
  selectedStrategy: Annotation<ReasoningStrategy | undefined>({
    reducer: (_current, update) => update,
    default: () => undefined,
  }),
  nodeName: Annotation<GraphNode>({
    reducer: (_current, update) => update,
    default: () => "react",
  }),
  answer: Annotation<string>({
    reducer: (_current, update) => update,
    default: () => "",
  }),
  trace: Annotation<TraceEvent[]>({
    reducer: (current, update) => current.concat(update),
    default: () => [],
  }),
  finalTrace: Annotation<TraceEvent[]>({
    reducer: (_current, update) => update,
    default: () => [],
  }),
  routeEvent: Annotation<TraceEvent | undefined>({
    reducer: (_current, update) => update,
    default: () => undefined,
  }),
  metrics: Annotation<RunMetrics>({
    reducer: (current, update) => ({
      llmCalls: current.llmCalls + update.llmCalls,
      latencyMs: current.latencyMs + update.latencyMs,
    }),
    default: () => ({ llmCalls: 0, latencyMs: 0 }),
  }),
  usage: Annotation<TokenUsage | undefined>({
    reducer: (current, update) => sumUsage(current, update),
    default: () => undefined,
  }),
});

type ProductionState = typeof GraphState.State;

function tagForNode(
  events: TraceEvent[],
  nodeName: "react" | "planExecute" | "reflect",
): TraceEvent[] {
  return tagTraceEvents(events, nodeName);
}

export function createProductionGraph(options: ProductionGraphOptions): ProductionGraph {
  const { registry } = options;

  const contextNode = async (state: ProductionState) => {
    const budget = parseContextBudget(options.env ?? process.env);
    const built = buildContext(
      {
        summary: state.summary,
        history: state.history,
        memories: state.memories,
        objective: state.message,
      },
      budget,
    );

    return {
      objective: built.prompt,
      contextBreakdown: built.breakdown,
    };
  };

  const routerNode = async (state: ProductionState) => {
    const routeEvent = (
      route: RouteName,
      reason: string,
      source: RouteSource,
    ): TraceEvent => ({
      type: "route",
      route,
      reason,
      source,
      node: "roteador",
    });

    if (state.strategyOverride.trim().length > 0) {
      const resolved = resolveOverrideRoute(
        registry,
        state.strategyOverride,
        state.reflectEnabled,
      );

      if (!resolved) {
        throw new UnknownStrategyError(state.strategyOverride, [...registry.names]);
      }

      return {
        route: resolved.route,
        routeReason: OVERRIDE_ROUTE_REASON,
        routeSource: "override" as const,
        selectedStrategy: resolved.strategy,
        nodeName: resolved.nodeName,
        routeEvent: routeEvent(resolved.route, OVERRIDE_ROUTE_REASON, "override"),
      };
    }

    let resolved: ResolvedRoute | undefined;
    let reason = FALLBACK_ROUTE_REASON;
    let source: RouteSource = "fallback";
    let route: RouteName = "react";
    let metrics: RunMetrics | undefined;
    let usage: TokenUsage | undefined;
    const llm = options.llm;

    if (llm) {
      const startedAt = Date.now();
      const counter = new CountingCallbackHandler();

      try {
        const verdict: unknown = await withModelNode("roteador", async () => {
          const runnable = llm.withStructuredOutput(routerSchema, {
            name: "route",
          });
          return runnable.invoke(
            [new SystemMessage(ROUTER_SYSTEM_PROMPT), new HumanMessage(state.objective)],
            { callbacks: [counter] },
          );
        });
        const parsed = routerSchema.safeParse(verdict);

        if (parsed.success) {
          const candidate = mapRouteToStrategyKey(
            registry,
            parsed.data.route,
            state.reflectEnabled,
          );

          if (candidate) {
            resolved = candidate;
            route = parsed.data.route;
            reason = parsed.data.reason.trim();
            source = "router";
          }
        }
      } catch (error) {
        if (error instanceof ModelUnavailableError) {
          throw error;
        }
        // A router failure must never fail the turn; fall through to fallback.
      }

      metrics = buildMetrics(counter, startedAt);
      usage = counter.usage();
    }

    if (!resolved) {
      route = "react";
      reason = FALLBACK_ROUTE_REASON;
      source = "fallback";
      resolved = mapRouteToStrategyKey(registry, "react", state.reflectEnabled);

      if (!resolved) {
        throw new UnknownStrategyError("react", [...registry.names]);
      }
    }

    return {
      route,
      routeReason: reason,
      routeSource: source,
      selectedStrategy: resolved.strategy,
      nodeName: resolved.nodeName,
      routeEvent: routeEvent(route, reason, source),
      ...(metrics ? { metrics } : {}),
      ...(usage ? { usage } : {}),
    };
  };

  const runStrategyNode = async (
    state: ProductionState,
    nodeName: "react" | "planExecute" | "reflect",
  ) => {
    const selectedStrategy = state.selectedStrategy;

    if (!selectedStrategy) {
      throw new Error("Estratégia não selecionada pelo roteador.");
    }

    const result: StrategyResult = await withModelNode(nodeName, () =>
      selectedStrategy.run({
        objective: state.objective,
      }),
    );

    return {
      answer: result.answer,
      trace: tagForNode(result.trace, nodeName),
      metrics: result.metrics,
      ...(result.usage ? { usage: result.usage } : {}),
    };
  };

  const reactNode = (state: ProductionState) => runStrategyNode(state, "react");
  const planExecuteNode = (state: ProductionState) =>
    runStrategyNode(state, "planExecute");
  const reflectNode = (state: ProductionState) => runStrategyNode(state, "reflect");

  const answerNode = async (state: ProductionState) => {
    const finalTrace = consolidateGraphTrace(
      state.routeEvent,
      state.trace,
      state.answer,
    );
    const contextBreakdown = state.contextBreakdown
      ? adjustBreakdownSystem(
          state.contextBreakdown,
          state.selectedStrategy?.systemPrompt,
        )
      : {
          system: estimateTokens(state.selectedStrategy?.systemPrompt ?? ""),
          history: 0,
          memories: 0,
          request: 0,
          total: estimateTokens(state.selectedStrategy?.systemPrompt ?? ""),
        };

    return {
      finalTrace,
      contextBreakdown,
    };
  };

  const compiled = new StateGraph(GraphState)
    .addNode("contexto", contextNode)
    .addNode("roteador", routerNode)
    .addNode("react", reactNode)
    .addNode("planExecute", planExecuteNode)
    .addNode("reflect", reflectNode)
    .addNode("resposta", answerNode)
    .addEdge(START, "contexto")
    .addEdge("contexto", "roteador")
    .addConditionalEdges(
      "roteador",
      (state) => {
        if (state.nodeName === "planExecute") {
          return "planExecute";
        }
        if (state.nodeName === "reflect") {
          return "reflect";
        }
        return "react";
      },
      {
        react: "react",
        planExecute: "planExecute",
        reflect: "reflect",
      },
    )
    .addEdge("react", "resposta")
    .addEdge("planExecute", "resposta")
    .addEdge("reflect", "resposta")
    .addEdge("resposta", END)
    .compile();

  return {
    async invoke(input: ProductionGraphInput): Promise<ProductionGraphResult> {
      const tracker = createModelResilienceTracker();
      const final = await runWithModelResilience(tracker, () =>
        compiled.invoke({
          message: input.message,
          summary: input.summary ?? "",
          history: [...input.history],
          memories: [...input.memories],
          strategyOverride: input.strategy ?? "",
          reflectEnabled: input.reflect ?? false,
        }),
      );
      const snapshot = readModelResilienceSnapshot(tracker);
      const configuredPrimary = options.env?.OPENROUTER_MODEL?.trim();
      const modelUsed =
        snapshot.modelUsed ??
        (final.metrics.llmCalls > 0 && configuredPrimary ? configuredPrimary : null);

      return {
        answer: final.answer,
        trace: mergeFallbackEvents(final.finalTrace, snapshot.fallbackEvents),
        metrics: final.metrics,
        ...(final.usage ? { usage: final.usage } : {}),
        contextBreakdown:
          final.contextBreakdown ?? {
            system: 0,
            history: 0,
            memories: 0,
            request: 0,
            total: 0,
          },
        modelUsed,
      };
    },
  };
}
