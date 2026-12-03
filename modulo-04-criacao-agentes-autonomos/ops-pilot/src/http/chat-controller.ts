import type { Request, Response } from "express";
import { ChatTimeoutError, UnknownStrategyError } from "../agents/errors.js";
import type { StrategyRegistry } from "../agents/index.js";
import { runChat } from "../services/chat-service.js";
import {
  chatRequestSchema,
  toValidationIssues,
  type ValidationIssue,
} from "./schemas.js";

export interface ChatControllerDependencies {
  registry: StrategyRegistry;
  timeoutMs?: number;
}

export type ChatErrorCode =
  | "INVALID_BODY"
  | "UNKNOWN_STRATEGY"
  | "CHAT_TIMEOUT"
  | "INTERNAL_ERROR";

export interface ChatErrorPayload {
  code: ChatErrorCode;
  message: string;
  issues?: ValidationIssue[];
  validStrategies?: string[];
}

export function invalidBodyPayload(issues: ValidationIssue[]): ChatErrorPayload {
  return {
    code: "INVALID_BODY",
    message: "Corpo da requisição inválido.",
    issues,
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

export function internalErrorPayload(): ChatErrorPayload {
  return {
    code: "INTERNAL_ERROR",
    message: "Erro interno ao processar a requisição.",
  };
}

export function createChatController(dependencies: ChatControllerDependencies) {
  return async function chatController(request: Request, response: Response): Promise<void> {
    try {
      const parsed = chatRequestSchema.safeParse(request.body);

      if (!parsed.success) {
        response.status(400).json(invalidBodyPayload(toValidationIssues(parsed.error)));
        return;
      }

      const result = await runChat({
        registry: dependencies.registry,
        request: parsed.data,
        timeoutMs: dependencies.timeoutMs,
      });

      response.status(200).json({
        answer: result.answer,
        trace: result.trace,
        metrics: result.metrics,
      });
    } catch (error) {
      if (error instanceof UnknownStrategyError) {
        response
          .status(422)
          .json(unknownStrategyPayload(error, dependencies.registry));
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
