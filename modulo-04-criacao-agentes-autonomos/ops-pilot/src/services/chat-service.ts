import { ChatTimeoutError, UnknownStrategyError } from "../agents/errors.js";
import type { StrategyRegistry } from "../agents/index.js";
import type { RunMetrics, StrategyResult } from "../agents/strategy.js";
import type { ContextBreakdown } from "../context/tokens.js";
import { createProductionGraph } from "../graph/production-graph.js";
import type { ChatRequest } from "../http/schemas.js";
import { summarizeDisplacedMessages } from "./summarization-service.js";
import type { EventWriter, SummarizeEventCallback } from "../types/summarize-events.js";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { LearningScheduler } from "../learning/contracts.js";
import {
  createLearningTurn,
  runWithChatTurn,
} from "../learning/turn-context.js";
import type { MemoryStore } from "../memory/memory-store.js";
import type { ConversationStore } from "../store/conversation-store.js";

export const DEFAULT_CHAT_TIMEOUT_MS = 180_000;

export interface ChatMetrics extends RunMetrics {
  modelUsed: string | null;
  historyMessages: number;
  /** Real prompt tokens of every model call in the turn, or `null`. */
  promptTokens: number | null;
  /** Estimated tokens per context source, always present on a 200. */
  contextBreakdown: ContextBreakdown;
}

export interface ChatRunOptions {
  registry: StrategyRegistry;
  request: ChatRequest;
  conversationStore: ConversationStore;
  memoryStore: MemoryStore;
  learning?: LearningScheduler;
  timeoutMs?: number;
  summarizationModel?: BaseChatModel;
  routerLlm?: BaseChatModel;
  onSummarize?: SummarizeEventCallback;
  writeSummarizeEvent?: EventWriter;
  env?: NodeJS.ProcessEnv;
}

export interface ChatRunResult extends StrategyResult {
  conversationId: string;
  metrics: ChatMetrics;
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

export async function runChat(options: ChatRunOptions): Promise<ChatRunResult> {
  const { conversationStore, request } = options;

  const conversation = request.conversationId
    ? { id: request.conversationId }
    : await conversationStore.create();

  // Loading the history also validates that a supplied conversation exists.
  const history = request.conversationId
    ? await conversationStore.lastMessages(conversation.id)
    : [];

  // Validate an explicit override before recall/context/summarization, but
  // after the conversation was loaded so an unknown conversation wins with 404.
  if (
    request.strategy !== undefined &&
    request.strategy.length > 0 &&
    !options.registry.get(request.strategy)
  ) {
    throw new UnknownStrategyError(request.strategy, [...options.registry.names]);
  }

  let summary: Awaited<ReturnType<typeof summarizeDisplacedMessages>> = null;
  try {
    summary = await conversationStore.getSummary(conversation.id);
  } catch {
    summary = null;
  }
  if (options.summarizationModel) {
    try {
      summary = await summarizeDisplacedMessages({
        store: conversationStore,
        conversationId: conversation.id,
        llm: options.summarizationModel,
        onEmit: options.onSummarize,
        writeEvent: options.writeSummarizeEvent,
      });
    } catch {
      // Summaries are best-effort; a failure must not degrade the chat turn.
      // Keep the last persisted summary (if any); never surface summary errors.
    }
  }

  const recalled = request.userId
    ? await options.memoryStore.recall(request.userId, request.message)
    : [];

  // Only turns with a userId get an isolated context; `forget_preference` reads it.
  const turn = request.userId ? createLearningTurn() : undefined;
  const graph = createProductionGraph({
    registry: options.registry,
    ...(options.routerLlm ? { llm: options.routerLlm } : {}),
    ...(options.env ? { env: options.env } : {}),
  });
  const executeGraph = () =>
    withTimeout(
      graph.invoke({
        message: request.message,
        ...(summary?.text ? { summary: summary.text } : {}),
        history,
        memories: recalled.map((item) => ({
          fact: item.memory.fact,
          score: item.score,
        })),
        ...(request.strategy ? { strategy: request.strategy } : {}),
        reflect: request.reflect,
      }),
      options.timeoutMs ?? DEFAULT_CHAT_TIMEOUT_MS,
    );

  const result =
    request.userId && turn
      ? await runWithChatTurn({ userId: request.userId, turn }, executeGraph)
      : await executeGraph();

  // The turn is persisted atomically only after a successful execution.
  await conversationStore.append(conversation.id, [
    { role: "user", content: request.message },
    { role: "assistant", content: result.answer },
  ]);

  // Learning is best-effort and only scheduled after the turn is durable.
  if (request.userId && turn && !turn.forgetUsed) {
    try {
      options.learning?.schedule({
        userId: request.userId,
        message: request.message,
      });
    } catch {
      // A faulty scheduler must never change the chat response.
    }
  }

  return {
    ...result,
    conversationId: conversation.id,
    metrics: {
      ...result.metrics,
      modelUsed: result.modelUsed,
      historyMessages: history.length,
      promptTokens: result.usage?.promptTokens ?? null,
      contextBreakdown: result.contextBreakdown,
    },
  };
}
