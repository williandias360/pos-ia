import { AsyncLocalStorage } from "node:async_hooks";
import {
  BaseChatModel,
  type BaseChatModelCallOptions,
  type BindToolsInput,
} from "@langchain/core/language_models/chat_models";
import { AIMessage, type BaseMessage } from "@langchain/core/messages";
import type { ChatResult } from "@langchain/core/outputs";
import {
  RunnableLambda,
  type Runnable,
  type RunnableConfig,
} from "@langchain/core/runnables";
import { ModelUnavailableError } from "./errors.js";
import type { GraphNode, TraceEvent } from "./strategy.js";

export interface ModelFallbackEvent {
  from: string;
  to: string;
  node: GraphNode;
}

export interface ModelResilienceTracker {
  fallbackEvents: ModelFallbackEvent[];
  modelUsed: string | null;
}

export interface ModelResilienceSnapshot {
  fallbackEvents: ModelFallbackEvent[];
  modelUsed: string | null;
}

interface ModelResilienceContext {
  tracker: ModelResilienceTracker;
  node?: GraphNode;
}

const resilienceStorage = new AsyncLocalStorage<ModelResilienceContext>();

export function createModelResilienceTracker(): ModelResilienceTracker {
  return { fallbackEvents: [], modelUsed: null };
}

export function runWithModelResilience<T>(
  tracker: ModelResilienceTracker,
  operation: () => Promise<T>,
): Promise<T> {
  return resilienceStorage.run({ tracker }, operation);
}

export function withModelNode<T>(
  node: GraphNode,
  operation: () => Promise<T>,
): Promise<T> {
  const current = resilienceStorage.getStore();

  if (!current) {
    return operation();
  }

  return resilienceStorage.run({ tracker: current.tracker, node }, operation);
}

export function recordModelFallback(from: string, to: string): void {
  const current = resilienceStorage.getStore();

  if (!current || !current.node) {
    return;
  }

  current.tracker.fallbackEvents.push({ from, to, node: current.node });
  current.tracker.modelUsed = to;
}

export function recordModelUsed(model: string): void {
  const current = resilienceStorage.getStore();

  if (!current) {
    return;
  }

  if (current.tracker.fallbackEvents.length === 0) {
    current.tracker.modelUsed = model;
  }
}

export function readModelResilienceSnapshot(
  tracker: ModelResilienceTracker,
): ModelResilienceSnapshot {
  return {
    fallbackEvents: tracker.fallbackEvents.map((event) => ({ ...event })),
    modelUsed: tracker.modelUsed,
  };
}

/**
 * Inserts fallback events into a consolidated trace without changing the
 * single route event or the single final answer. Pure and deterministic.
 */
export function mergeFallbackEvents(
  trace: ReadonlyArray<TraceEvent>,
  fallbackEvents: ReadonlyArray<ModelFallbackEvent>,
): TraceEvent[] {
  const routeEvent = trace.find((event) => event.type === "route");
  const answerEvent = trace.filter((event) => event.type === "answer").at(-1);
  const body = trace.filter(
    (event) => event.type !== "route" && event.type !== "answer",
  );
  const toTraceEvent = (event: ModelFallbackEvent): TraceEvent => ({
    type: "fallback",
    from: event.from,
    to: event.to,
    node: event.node,
  });
  const routerFallbacks = fallbackEvents
    .filter((event) => event.node === "roteador")
    .map(toTraceEvent);
  const strategyFallbacks = fallbackEvents
    .filter((event) => event.node !== "roteador")
    .map(toTraceEvent);

  return [
    ...(routeEvent ? [routeEvent] : []),
    ...routerFallbacks,
    ...body,
    ...strategyFallbacks,
    ...(answerEvent ? [answerEvent] : []),
  ];
}

export interface ResilientModelOptions {
  primary: BaseChatModel;
  fallback?: BaseChatModel;
  primaryModelName: string;
  fallbackModelName?: string;
  /** Total attempts per model before moving on. Defaults to 2. */
  maxAttempts?: number;
  /** Test seam; defaults to LangChain's `withRetry`. */
  applyRetry?: (runnable: Runnable, maxAttempts: number) => Runnable;
}

function normalizeAttempts(value: number | undefined): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1
    ? value
    : 2;
}

function defaultApplyRetry(runnable: Runnable, maxAttempts: number): Runnable {
  return runnable.withRetry({ stopAfterAttempt: maxAttempts });
}

function isAbortError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  return (
    error.name === "AbortError" ||
    error.name === "TimeoutError" ||
    /aborted/i.test(error.message)
  );
}

function messageText(message: AIMessage): string {
  return typeof message.content === "string" ? message.content : "";
}

function toChatResult(message: AIMessage): ChatResult {
  const usage = message.usage_metadata;

  return {
    generations: [
      {
        text: messageText(message),
        message,
      },
    ],
    ...(usage
      ? {
          llmOutput: {
            tokenUsage: {
              promptTokens: usage.input_tokens,
              completionTokens: usage.output_tokens,
              totalTokens: usage.total_tokens,
            },
          },
        }
      : {}),
  };
}

interface ResilientRunnableOptions {
  primary: Runnable;
  fallback?: Runnable;
  primaryModelName: string;
  fallbackModelName?: string;
  maxAttempts: number;
  applyRetry: (runnable: Runnable, maxAttempts: number) => Runnable;
}

function buildResilientRunnable(options: ResilientRunnableOptions): Runnable {
  const primary = options.applyRetry(options.primary, options.maxAttempts);
  let runnable: Runnable = primary;

  if (options.fallback && options.fallbackModelName) {
    const fallbackModelName = options.fallbackModelName;
    const fallback = options.applyRetry(options.fallback, options.maxAttempts);
    const fallbackWithEvent = RunnableLambda.from(
      async (input: unknown, config?: RunnableConfig) => {
        recordModelFallback(options.primaryModelName, fallbackModelName);
        return fallback.invoke(input as never, config as never);
      },
    );
    runnable = primary.withFallbacks({ fallbacks: [fallbackWithEvent] });
  }

  return RunnableLambda.from(async (input: unknown, config?: RunnableConfig) => {
    try {
      const result = await runnable.invoke(input as never, config as never);
      recordModelUsed(options.primaryModelName);
      return result;
    } catch (error) {
      if (isAbortError(error) || error instanceof ModelUnavailableError) {
        throw error;
      }

      throw new ModelUnavailableError({ cause: error });
    }
  });
}

/**
 * A `BaseChatModel` wrapper that retries the primary model, falls back to an
 * optional reserve, and records fallback observability in the active turn.
 */
export class ResilientChatModel extends BaseChatModel {
  readonly primaryModelName: string;
  readonly fallbackModelName?: string;
  readonly primaryModel: BaseChatModel;
  readonly fallbackModel?: BaseChatModel;
  private readonly resilientRunnable: Runnable;
  private readonly resilientOptions: ResilientRunnableOptions;

  constructor(options: ResilientModelOptions) {
    super({});
    const maxAttempts = normalizeAttempts(options.maxAttempts);
    const applyRetry = options.applyRetry ?? defaultApplyRetry;
    const fallbackModelName = options.fallback ? options.fallbackModelName : undefined;

    this.primaryModel = options.primary;
    this.fallbackModel = options.fallback;
    this.primaryModelName = options.primaryModelName;
    this.fallbackModelName = fallbackModelName;
    this.resilientOptions = {
      primary: options.primary,
      ...(options.fallback ? { fallback: options.fallback } : {}),
      primaryModelName: options.primaryModelName,
      ...(fallbackModelName ? { fallbackModelName } : {}),
      maxAttempts,
      applyRetry,
    };
    this.resilientRunnable = buildResilientRunnable(this.resilientOptions);
  }

  _llmType(): string {
    return "resilient";
  }

  async _generate(
    messages: BaseMessage[],
    options?: this["ParsedCallOptions"],
  ): Promise<ChatResult> {
    const message = (await this.resilientRunnable.invoke(
      messages,
      { ...(options ?? {}) } as RunnableConfig,
    )) as AIMessage;

    return toChatResult(message);
  }

  override bindTools(
    tools: BindToolsInput[],
    kwargs?: Partial<BaseChatModelCallOptions>,
  ) {
    if (typeof this.primaryModel.bindTools !== "function") {
      throw new Error('Chat model must implement ".bindTools()" to use withStructuredOutput.');
    }

    const primaryBound = this.primaryModel.bindTools(
      tools,
      kwargs as Partial<BaseChatModelCallOptions>,
    );
    const fallbackBound = this.fallbackModel
      ? typeof this.fallbackModel.bindTools === "function"
        ? this.fallbackModel.bindTools(tools, kwargs as Partial<BaseChatModelCallOptions>)
        : (this.fallbackModel as unknown as Runnable)
      : undefined;
    const runnable = buildResilientRunnable({
      ...this.resilientOptions,
      primary: primaryBound,
      ...(fallbackBound ? { fallback: fallbackBound } : {}),
    });

    return runnable as unknown as Runnable<
      never,
      never,
      BaseChatModelCallOptions
    >;
  }
}
