import type { Request, Response } from "express";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import {
  ChatTimeoutError,
  ConversationNotFoundError,
  ModelUnavailableError,
  UnknownStrategyError,
} from "../agents/errors.js";
import type { StrategyRegistry } from "../agents/index.js";
import type { TraceEvent } from "../agents/strategy.js";
import type { LearningScheduler } from "../learning/contracts.js";
import type { MemoryStore } from "../memory/memory-store.js";
import { runChat, type ChatMetrics } from "../services/chat-service.js";
import {
  extractRequestId,
  serializeMetrics,
} from "../services/trace-service.js";
import { logTrace } from "../obs/logger.js";
import type { ConversationStore } from "../store/conversation-store.js";
import { SqliteTraceStore } from "../store/sqlite-trace-store.js";
import type { EventWriter, SummarizeEventCallback } from "../types/summarize-events.js";
import {
  invalidBodyPayload,
  internalErrorPayload,
  modelUnavailablePayload,
} from "./error-payloads.js";
import {
  chatRequestSchema,
  toValidationIssues,
  type ValidationIssue,
} from "./schemas.js";

export { invalidBodyPayload, internalErrorPayload } from "./error-payloads.js";

export interface ChatControllerDependencies {
  registry: StrategyRegistry;
  conversationStore: ConversationStore;
  memoryStore: MemoryStore;
  learning?: LearningScheduler;
  timeoutMs?: number;
  summarizationModel?: BaseChatModel;
  routerLlm?: BaseChatModel;
  onSummarize?: SummarizeEventCallback;
  writeSummarizeEvent?: EventWriter;
  env?: NodeJS.ProcessEnv;
  traceStore?: SqliteTraceStore;
}

export type ChatErrorCode =
  | "INVALID_BODY"
  | "CONVERSATION_NOT_FOUND"
  | "UNKNOWN_STRATEGY"
  | "CHAT_TIMEOUT"
  | "MODEL_UNAVAILABLE"
  | "INTERNAL_ERROR";

export interface ChatErrorPayload {
  code: ChatErrorCode;
  message: string;
  issues?: ValidationIssue[];
  validStrategies?: string[];
}

export function conversationNotFoundPayload(
  error: ConversationNotFoundError,
): ChatErrorPayload {
  return {
    code: "CONVERSATION_NOT_FOUND",
    message: error.message,
  };
}

export function unknownStrategyPayload(
  error: UnknownStrategyError,
  registry: StrategyRegistry,
): ChatErrorPayload {
  return {
    code: "UNKNOWN_STRATEGY",
    message: error.message,
    validStrategies: [...registry.names],
  };
}

export function timeoutPayload(error: ChatTimeoutError): ChatErrorPayload {
  return {
    code: "CHAT_TIMEOUT",
    message: error.message,
  };
}

export function createChatController(dependencies: ChatControllerDependencies) {
  const traceStore = dependencies.traceStore;

  return async function chatController(request: Request, response: Response): Promise<void> {
    let correlationId: string | undefined;

    try {
      const parsed = chatRequestSchema.safeParse(request.body);

      if (!parsed.success) {
        response.status(400).json(invalidBodyPayload(toValidationIssues(parsed.error)));
        return;
      }

      const rawHeader = request.headers["x-request-id"];
      const headerRequestId = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;

      const { requestId } = extractRequestId(parsed.data.requestId, headerRequestId);
      correlationId = requestId;

      const result = await runChat({
        registry: dependencies.registry,
        conversationStore: dependencies.conversationStore,
        memoryStore: dependencies.memoryStore,
        learning: dependencies.learning,
        request: { ...parsed.data, requestId },
        timeoutMs: dependencies.timeoutMs,
        summarizationModel: dependencies.summarizationModel,
        routerLlm: dependencies.routerLlm,
        onSummarize: dependencies.onSummarize,
        writeSummarizeEvent: dependencies.writeSummarizeEvent,
        env: dependencies.env,
      });

      // Persist métricas e eventos de trace (best-effort: não altera a resposta HTTP).
      if (traceStore) {
        try {
          const headerProvided =
            typeof headerRequestId === "string" && headerRequestId.trim().length > 0;
          const bodyProvided =
            typeof parsed.data.requestId === "string" &&
            parsed.data.requestId.trim().length > 0;

          traceStore.saveRequest({
            id: requestId,
            status: "completed",
            metrics: serializeMetrics(result.metrics),
            requestIdHeader: headerProvided ? requestId : null,
            requestIdBody: bodyProvided ? requestId : null,
          });

          const timestamp = new Date().toISOString();
          result.trace.forEach((event, sequence) => {
            traceStore.saveTraceEvent({
              requestId,
              node: event.node,
              type: event.type,
              payload: event,
              sequence,
            });
          });

          logTrace(result.trace, {
            level: "info",
            requestId,
            timestamp,
          });
        } catch {
          // Falhas de persistência/log não devem degradar a resposta do chat.
        }
      }

      response.status(200).json({
        requestId,
        answer: result.answer,
        trace: result.trace,
        metrics: result.metrics,
        conversationId: result.conversationId,
      });
      return;
    } catch (error) {
      // Persiste registro falho (best-effort) quando temos um requestId e store.
      if (correlationId && traceStore) {
        try {
          traceStore.saveRequest({
            id: correlationId,
            status: "failed",
            metrics: {},
            requestIdHeader: null,
            requestIdBody: null,
          });
        } catch {
          // Ignorar.
        }
      }

      if (error instanceof ConversationNotFoundError) {
        response.status(404).json(conversationNotFoundPayload(error));
        return;
      }

      if (error instanceof UnknownStrategyError) {
        response
          .status(422)
          .json(unknownStrategyPayload(error, dependencies.registry));
        return;
      }

      if (error instanceof ModelUnavailableError) {
        response.status(503).json(modelUnavailablePayload(error));
        return;
      }

      if (error instanceof ChatTimeoutError) {
        response.status(504).json(timeoutPayload(error));
        return;
      }

      response.status(500).json(internalErrorPayload());
    }
  };
}
