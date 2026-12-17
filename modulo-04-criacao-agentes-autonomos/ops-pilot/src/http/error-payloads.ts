import type { ValidationIssue } from "./schemas.js";
import type { ModelUnavailableError } from "../agents/errors.js";

export interface InvalidBodyPayload {
  code: "INVALID_BODY";
  message: string;
  issues: ValidationIssue[];
}

export interface InternalErrorPayload {
  code: "INTERNAL_ERROR";
  message: string;
}

export interface ModelUnavailablePayload {
  code: "MODEL_UNAVAILABLE";
  message: string;
}

export interface InvalidQueryPayload {
  code: "INVALID_QUERY";
  message: string;
  issues: ValidationIssue[];
}

export interface InvalidMemoryInputPayload {
  code: "INVALID_MEMORY_INPUT";
  message: string;
}

export interface SensitiveMemoryPayload {
  code: "SENSITIVE_MEMORY_FACT";
  message: string;
}

export interface MemoryNotFoundPayload {
  code: "MEMORY_NOT_FOUND";
  message: string;
}

export type MemoryErrorPayload =
  | InvalidBodyPayload
  | InternalErrorPayload
  | InvalidMemoryInputPayload
  | SensitiveMemoryPayload
  | MemoryNotFoundPayload;

export function invalidBodyPayload(issues: ValidationIssue[]): InvalidBodyPayload {
  return {
    code: "INVALID_BODY",
    message: "Corpo da requisição inválido.",
    issues,
  };
}

export function internalErrorPayload(): InternalErrorPayload {
  return {
    code: "INTERNAL_ERROR",
    message: "Erro interno ao processar a requisição.",
  };
}

export function invalidQueryPayload(
  issues: ValidationIssue[],
): InvalidQueryPayload {
  return {
    code: "INVALID_QUERY",
    message: "Parâmetros de consulta inválidos.",
    issues,
  };
}

export function modelUnavailablePayload(
  error: ModelUnavailableError,
): ModelUnavailablePayload {
  return {
    code: "MODEL_UNAVAILABLE",
    message: error.message,
  };
}

export function invalidMemoryInputPayload(): InvalidMemoryInputPayload {
  return {
    code: "INVALID_MEMORY_INPUT",
    message: "Entrada de memória inválida.",
  };
}

export function sensitiveFactPayload(): SensitiveMemoryPayload {
  return {
    code: "SENSITIVE_MEMORY_FACT",
    message: "O fato informado não pode ser armazenado.",
  };
}

export function memoryNotFoundPayload(): MemoryNotFoundPayload {
  return {
    code: "MEMORY_NOT_FOUND",
    message: "Memória não encontrada.",
  };
}
