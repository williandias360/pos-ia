import type { TokenUsage } from "../context/tokens.js";

export type ToolName = "list_alerts" | "open_incident" | "resolve_incident";

export type GraphNode =
  | "contexto"
  | "roteador"
  | "react"
  | "planExecute"
  | "reflect"
  | "resposta";

export type RouteName = "react" | "planExecute" | "reflect";

export type RouteSource = "router" | "override" | "fallback";

export type TraceEvent =
  | { type: "thought"; content: string; node: GraphNode }
  | {
      type: "action";
      tool: ToolName;
      args: Record<string, unknown>;
      content?: string;
      node: GraphNode;
    }
  | { type: "observation"; content: string; tool?: ToolName; node: GraphNode }
  | { type: "plan"; steps: string[]; content?: string; node: GraphNode }
  | { type: "critique"; content: string; node: GraphNode }
  | {
      type: "route";
      route: RouteName;
      reason: string;
      source?: RouteSource;
      node: "roteador";
    }
  | { type: "fallback"; from: string; to: string; node: GraphNode }
  | { type: "answer"; content: string; node: GraphNode };

export interface RunMetrics {
  llmCalls: number;
  latencyMs: number;
}

export interface RunOptions {
  maxIterations?: number;
}

export interface ReasoningInput {
  objective: string;
  context?: Record<string, unknown>;
}

export interface ReflectionFeedbackContext {
  reflectionFeedback?: string;
  reflectionAttempt?: number;
}

export interface ReflectionSummary {
  attempts: number;
  approved: boolean;
  exhausted: boolean;
  feedback?: string;
}

export interface StrategyResult {
  answer: string;
  trace: TraceEvent[];
  metrics: RunMetrics;
  reflection?: ReflectionSummary;
  /** Real prompt usage of every model call in the turn, when reported. */
  usage?: TokenUsage;
}

export interface ReasoningStrategy {
  readonly name: string;
  /** Main system instruction, exposed so the chat can estimate its size. */
  readonly systemPrompt?: string;
  run(input: ReasoningInput, options?: RunOptions): Promise<StrategyResult>;
}

export const DEFAULT_MAX_ITERATIONS = 8;
export const MAX_PLAN_STEPS = 8;

export const DEFAULT_MAX_REFLECTIONS = 2;

function readFeedback(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function readAttempt(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : 1;
}

/**
 * Appends the previous reflection feedback to the objective. Pure: the input
 * is never mutated and the objective is returned unchanged without feedback.
 */
export function applyReflectionFeedback(input: ReasoningInput): string {
  const feedback = readFeedback(input.context?.reflectionFeedback);

  if (!feedback) {
    return input.objective;
  }

  const attempt = readAttempt(input.context?.reflectionAttempt);

  return [
    input.objective,
    "",
    `[Reflexão anterior — tentativa ${attempt}]`,
    feedback,
    "Corrija a resposta considerando as observações das ferramentas.",
  ].join("\n");
}
