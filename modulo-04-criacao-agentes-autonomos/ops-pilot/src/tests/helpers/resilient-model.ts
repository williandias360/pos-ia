import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import {
  RunnableLambda,
  type Runnable,
  type RunnableConfig,
} from "@langchain/core/runnables";
import { ResilientChatModel } from "../../agents/model-resilience.js";

/** Deterministic immediate retry seam for tests; no timers or network. */
export function immediateRetry(runnable: Runnable, maxAttempts: number): Runnable {
  return RunnableLambda.from(async (input: unknown, config?: RunnableConfig) => {
    let lastError: unknown;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      try {
        return await runnable.invoke(input as never, config as never);
      } catch (error) {
        lastError = error;
      }
    }

    throw lastError;
  });
}

export interface TestResilientModelOptions {
  primaryModelName?: string;
  fallbackModelName?: string;
  maxAttempts?: number;
}

export function createTestResilientModel(
  primary: BaseChatModel,
  fallback?: BaseChatModel,
  options: TestResilientModelOptions = {},
): ResilientChatModel {
  return new ResilientChatModel({
    primary,
    ...(fallback ? { fallback } : {}),
    primaryModelName: options.primaryModelName ?? "primary-model",
    ...(fallback
      ? { fallbackModelName: options.fallbackModelName ?? "fallback-model" }
      : {}),
    applyRetry: immediateRetry,
    ...(options.maxAttempts !== undefined ? { maxAttempts: options.maxAttempts } : {}),
  });
}
