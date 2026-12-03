import { ChatTimeoutError } from "../agents/errors.js";
import { selectStrategy, type StrategyRegistry } from "../agents/index.js";
import type { StrategyResult } from "../agents/strategy.js";
import type { ChatRequest } from "../http/schemas.js";

export const DEFAULT_CHAT_TIMEOUT_MS = 180_000;

export interface ChatRunOptions {
  registry: StrategyRegistry;
  request: ChatRequest;
  timeoutMs?: number;
}

/**
 * Races an execution against a timer. The timer is always cleared, and late
 * rejections from the original promise are consumed to avoid unhandled
 * rejections after a timeout response has already been sent.
 */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new ChatTimeoutError(ms));
    }, ms);

    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export async function runChat(options: ChatRunOptions): Promise<StrategyResult> {
  const strategy = selectStrategy(
    options.registry,
    options.request.strategy,
    options.request.reflect,
  );

  return withTimeout(
    strategy.run({ objective: options.request.message }),
    options.timeoutMs ?? DEFAULT_CHAT_TIMEOUT_MS,
  );
}
