import { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import type { LLMResult } from "@langchain/core/outputs";
import { extractPromptTokens, type TokenUsage } from "../context/tokens.js";
import { IterationLimitError } from "./errors.js";
import type { RunMetrics } from "./strategy.js";

export class CountingCallbackHandler extends BaseCallbackHandler {
  name = "CountingCallbackHandler";
  llmCalls = 0;
  private promptTokens: number | null = null;

  handleChatModelStart(): void {
    this.llmCalls += 1;
  }

  /** Accumulates the real prompt usage reported by each model call. */
  handleLLMEnd(output: LLMResult): void {
    const observed = extractPromptTokens(output);

    if (observed !== null) {
      this.promptTokens = (this.promptTokens ?? 0) + observed;
    }
  }

  /** Real prompt usage of the turn; `null` when nothing was reported. */
  usage(): TokenUsage {
    return { promptTokens: this.promptTokens };
  }
}

export class IterationGuardCallback extends CountingCallbackHandler {
  name = "IterationGuardCallback";

  constructor(private readonly maxIterations: number) {
    super();
  }

  override handleChatModelStart(): void {
    super.handleChatModelStart();

    if (this.llmCalls > this.maxIterations) {
      throw new IterationLimitError(this.maxIterations);
    }
  }
}

export function buildMetrics(counter: CountingCallbackHandler, startedAt: number): RunMetrics {
  return {
    llmCalls: counter.llmCalls,
    latencyMs: Math.max(0, Date.now() - startedAt),
  };
}
