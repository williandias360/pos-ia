import type {
  LearningDecision,
  LearningEvaluator,
  LearningRequest,
  LearningScheduler,
} from "../../learning/contracts.js";

export interface FakeLearningEvaluatorOptions {
  decisions?: LearningDecision[];
  error?: Error;
  handler?: (message: string) => LearningDecision | Promise<LearningDecision>;
}

/**
 * Deterministic evaluator for tests. When a decision list is provided, the
 * last decision is repeated after the script is exhausted.
 */
export class FakeLearningEvaluator implements LearningEvaluator {
  readonly calls: string[] = [];
  error?: Error;
  handler?: (message: string) => LearningDecision | Promise<LearningDecision>;

  private readonly decisions: LearningDecision[];

  constructor(options: FakeLearningEvaluatorOptions = {}) {
    this.decisions = options.decisions ?? [];
    this.error = options.error;
    this.handler = options.handler;
  }

  async evaluate(message: string): Promise<LearningDecision> {
    this.calls.push(message);

    if (this.error) {
      throw this.error;
    }

    if (this.handler) {
      return this.handler(message);
    }

    const decision = this.decisions[Math.min(this.calls.length - 1, this.decisions.length - 1)];

    if (!decision) {
      throw new Error("FakeLearningEvaluator sem decisão configurada.");
    }

    return { ...decision };
  }
}

export class FakeLearningScheduler implements LearningScheduler {
  readonly scheduled: LearningRequest[] = [];
  failure?: Error;

  schedule(request: LearningRequest): void {
    this.scheduled.push({ ...request });

    if (this.failure) {
      throw this.failure;
    }
  }
}
