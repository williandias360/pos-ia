import { UnknownStrategyError } from "../agents/errors.js";
import type { ReasoningStrategy, StrategyResult } from "../agents/strategy.js";
import { formatTrace } from "../agents/trace.js";

export const DEFAULT_OBJECTIVE =
  "Priorize os alertas em disparo, abra incidentes para os críticos e resolva os que já foram tratados.";

export const BASE_STRATEGY_NAMES = ["react", "plan-and-execute"] as const;

export const REFLECTED_STRATEGY_NAMES = [
  "reflect:react",
  "reflect:plan-and-execute",
] as const;

export const ALL_STRATEGY_NAMES = [
  ...BASE_STRATEGY_NAMES,
  ...REFLECTED_STRATEGY_NAMES,
] as const;

/** Backwards-compatible alias for the default (non-reflected) strategies. */
export const STRATEGY_NAMES = BASE_STRATEGY_NAMES;

export type StrategyRegistry = Record<string, ReasoningStrategy>;

export interface ArenaRunOptions {
  objective: string;
  registry: StrategyRegistry;
  strategies?: string[];
  maxIterations?: number;
}

export interface ArenaRun {
  name: string;
  result: StrategyResult;
  section: string;
}

export function resolveStrategyNames(
  available: string[],
  requested?: string[],
): string[] {
  if (!requested) {
    return available;
  }

  const unique = [...new Set(requested.map((name) => name.trim()).filter((name) => name.length > 0))];
  const unknown = unique.filter((name) => !available.includes(name));

  if (unknown.length > 0) {
    throw new UnknownStrategyError(unknown.join(", "), available);
  }

  return unique;
}

export function formatMetrics(result: StrategyResult): string {
  return [
    "Métricas:",
    `- chamadas de LLM: ${result.metrics.llmCalls}`,
    `- latência: ${result.metrics.latencyMs} ms`,
  ].join("\n");
}

export function formatStrategySection(name: string, result: StrategyResult): string {
  return [
    `=== ${name} ===`,
    "Resposta:",
    result.answer,
    "",
    "Trace:",
    formatTrace(result.trace),
    "",
    formatMetrics(result),
  ].join("\n");
}

export function formatArenaOutput(runs: ArenaRun[]): string {
  return runs.map((run) => run.section).join("\n\n");
}

export async function runArena(options: ArenaRunOptions): Promise<ArenaRun[]> {
  const names = resolveStrategyNames(Object.keys(options.registry), options.strategies);
  const runs: ArenaRun[] = [];

  for (const name of names) {
    const strategy = options.registry[name]!;
    const result = await strategy.run(
      { objective: options.objective },
      { maxIterations: options.maxIterations },
    );
    runs.push({ name, result, section: formatStrategySection(name, result) });
  }

  return runs;
}
