# Contract: ReasoningStrategy

**Feature**: `001-reasoning-strategies`
**Type**: TypeScript library contract (internal)

## Purpose

Define the single interface implemented by every reasoning strategy and consumed by the arena. Strategies are responsible for orchestration only; model access, tool execution and persistence are injected dependencies.

## TypeScript Shape

```ts
export type TraceEvent =
  | { type: "thought"; content: string }
  | { type: "action"; tool: ToolName; args: Record<string, unknown>; content?: string }
  | { type: "observation"; content: string; tool?: ToolName }
  | { type: "plan"; steps: string[]; content?: string }
  | { type: "critique"; content: string }
  | { type: "answer"; content: string };

export type ToolName = "list_alerts" | "open_incident" | "resolve_incident";

export interface RunMetrics {
  llmCalls: number;
  latencyMs: number;
}

export interface RunOptions {
  maxIterations: number; // integer >= 1; arena accepts 1..32
}

export interface ReasoningInput {
  objective: string;
  context?: Record<string, unknown>;
}

export interface StrategyResult {
  answer: string;
  trace: TraceEvent[];
  metrics: RunMetrics;
}

export interface ReasoningStrategy {
  readonly name: string;
  run(input: ReasoningInput, options: RunOptions): Promise<StrategyResult>;
}
```

## Behavioral Guarantees

| ID | Guarantee |
|----|-----------|
| RS-001 | `run` returns exactly one `StrategyResult`; it never returns `undefined` or throws for expected domain failures. |
| RS-002 | `trace` is ordered from first to last event and contains only the six allowed event types. |
| RS-003 | Every `action` event has `tool` and `args`; a successful execution follows it with an `observation`. |
| RS-004 | `metrics.llmCalls` counts every chat model invocation, including planner, executor, replanner and structured-output calls. |
| RS-005 | `metrics.latencyMs` is a non-negative integer measured around the whole `run`. |
| RS-006 | The strategy never exceeds `options.maxIterations` reasoning iterations. Plan-and-Execute also never exceeds 8 steps. |
| RS-007 | On iteration-limit exhaustion, `answer` states that the limit was reached and `trace` preserves events produced before the stop. |
| RS-008 | On tool failure, the failure is represented as an `observation` (or a structured error result), and the run ends in a controlled way. |
| RS-009 | The strategy never reads environment variables or constructs a model client directly; both are injected. |
| RS-010 | The strategy does not write to stdout/stderr; the arena is responsible for presentation. |

## Strategy Names

| Name | Implementation | Iteration semantics |
|------|----------------|---------------------|
| `react` | Prebuilt LangGraph ReAct agent | One reasoning cycle (model call + tool calls + observation) per iteration |
| `plan-and-execute` | Planner → executor → replanner graph | One executed plan step per iteration; hard cap of 8 steps |

## Error Contract

Strategies may throw `DomainError` subclasses for unexpected failures before or during execution:

| Error | When |
|-------|------|
| `ModelConfigError` | Model configuration missing/invalid; thrown before any model call |
| `InvalidIterationLimitError` | `maxIterations < 1` |
| `InvalidPlanError` | Planner/replanner output cannot be validated |
| `IterationLimitError` | Internal guard trips; strategies normally convert it to a controlled result |
| `ToolExecutionError` | Unexpected tool failure not representable as an observation |

Expected domain failures from tools are **not** thrown out of the strategy; they become observations and allow the strategy to continue or finish.

## Example

```ts
const strategy: ReasoningStrategy = createReactStrategy({ llm, tools });
const result = await strategy.run(
  { objective: "Priorize alertas em disparo e abra incidentes críticos." },
  { maxIterations: 8 },
);

result.answer;   // string
result.trace;    // ordered TraceEvent[]
result.metrics;  // { llmCalls, latencyMs }
```
