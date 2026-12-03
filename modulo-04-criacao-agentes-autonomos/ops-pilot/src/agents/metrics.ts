import { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import { IterationLimitError } from "./errors.js";
import type { RunMetrics } from "./strategy.js";

export class CountingCallbackHandler extends BaseCallbackHandler {
  name = "CountingCallbackHandler";
  llmCalls = 0;

  handleChatModelStart(): void {
    this.llmCalls += 1;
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
