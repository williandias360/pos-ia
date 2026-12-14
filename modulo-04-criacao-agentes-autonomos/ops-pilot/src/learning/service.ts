import type { MemoryStore } from "../memory/memory-store.js";
import type {
  LearningEvaluator,
  LearningRequest,
  LearningResult,
  LearningService,
} from "./contracts.js";
import { normalizeLearnedFact } from "./fact.js";
import { containsSecret } from "./secrets.js";

export interface LearningServiceOptions {
  evaluator: LearningEvaluator;
  memoryStore: MemoryStore;
}

const INVALID_RESULT: LearningResult = { status: "invalid", created: false };
const FAILED_RESULT: LearningResult = { status: "failed", created: false };
const NOT_LEARNED_RESULT: LearningResult = { status: "not_learned", created: false };

/**
 * Best-effort learning. Every failure is contained: `evaluate` never rejects
 * and `schedule` returns before the evaluation finishes.
 */
export function createLearningService(
  options: LearningServiceOptions,
): LearningService {
  async function evaluate(request: LearningRequest): Promise<LearningResult> {
    try {
      const userId =
        typeof request.userId === "string" ? request.userId.trim() : "";
      const message =
        typeof request.message === "string" ? request.message.trim() : "";

      if (userId.length === 0 || message.length === 0) {
        return INVALID_RESULT;
      }

      const decision = await options.evaluator.evaluate(message);

      if (!decision.hasLearning) {
        return NOT_LEARNED_RESULT;
      }

      const fact = normalizeLearnedFact(decision.fact);

      if (!fact) {
        return NOT_LEARNED_RESULT;
      }

      if (containsSecret(fact)) {
        return { status: "secret", created: false };
      }

      const remembered = await options.memoryStore.remember(userId, fact);

      return remembered.created
        ? { status: "learned", created: true }
        : { status: "duplicate", created: false };
    } catch {
      return FAILED_RESULT;
    }
  }

  return {
    evaluate,
    schedule(request: LearningRequest): void {
      setImmediate(() => {
        void evaluate(request).catch(() => {
          // evaluate already contains failures; this only guards the scheduler.
        });
      });
    },
  };
}
