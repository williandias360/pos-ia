import type {
  Critic,
  CritiqueContext,
  CritiqueResult,
} from "../../agents/reflection.js";
import type { RunMetrics } from "../../agents/strategy.js";
import type { TokenUsage } from "../../context/tokens.js";

export type ScriptedVerdict = Pick<CritiqueResult, "approved" | "feedback"> & {
  metrics?: RunMetrics;
  usage?: TokenUsage;
};

/**
 * Deterministic critic for tests. Returns the scripted verdicts in order,
 * repeating the last one when the script is exhausted, and records every
 * context it receives.
 */
export class ScriptedCritic implements Critic {
  readonly contexts: CritiqueContext[] = [];
  private index = 0;

  constructor(private readonly verdicts: ScriptedVerdict[]) {
    if (verdicts.length === 0) {
      throw new Error("ScriptedCritic requires at least one verdict.");
    }
  }

  async critique(context: CritiqueContext): Promise<CritiqueResult> {
    this.contexts.push(context);
    const verdict = this.verdicts[Math.min(this.index, this.verdicts.length - 1)]!;
    this.index += 1;

    return {
      approved: verdict.approved,
      feedback: verdict.feedback,
      metrics: verdict.metrics ?? { llmCalls: 1, latencyMs: 1 },
      ...(verdict.usage ? { usage: { ...verdict.usage } } : {}),
    };
  }
}
