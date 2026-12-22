import type { ErrorPayload } from "./api-schemas.js";

export type UiErrorCode =
  | "invalid_api_url"
  | "network"
  | "http"
  | "malformed_response"
  | "unexpected";

export type UiErrorContext = "chat" | "approval";

export class UiError extends Error {
  readonly code: UiErrorCode;

  constructor(code: UiErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "UiError";
    this.code = code;
  }
}

export class InvalidApiUrlError extends UiError {
  constructor(message: string) {
    super("invalid_api_url", message);
    this.name = "InvalidApiUrlError";
  }
}

export class NetworkError extends UiError {
  constructor(cause?: unknown) {
    super(
      "network",
      "Não foi possível conectar à API. Verifique a URL configurada e tente novamente.",
      cause === undefined ? undefined : { cause },
    );
    this.name = "NetworkError";
  }
}

export class MalformedResponseError extends UiError {
  constructor(cause?: unknown) {
    super(
      "malformed_response",
      "Resposta inválida da API. Tente novamente.",
      cause === undefined ? undefined : { cause },
    );
    this.name = "MalformedResponseError";
  }
}

export class ApiError extends UiError {
  readonly status: number;
  readonly payload: ErrorPayload | null;

  constructor(status: number, message: string, payload: ErrorPayload | null) {
    super("http", message);
    this.name = "ApiError";
    this.status = status;
    this.payload = payload;
  }
}

const CHAT_STATUS_MESSAGES: Record<number, string> = {
  400: "A mensagem não pôde ser enviada. Verifique os dados e tente novamente.",
  404: "A conversa não foi encontrada. Inicie uma nova conversa.",
  422: "A solicitação não pôde ser processada.",
  500: "Ocorreu um erro interno. Tente novamente.",
  503: "O modelo está indisponível no momento. Tente novamente.",
  504: "O copiloto demorou demais para responder. Tente novamente.",
};

const APPROVAL_STATUS_MESSAGES: Record<number, string> = {
  404: "Esta aprovação não está mais pendente.",
  409: "Esta aprovação não está mais pendente.",
};

const FALLBACK_CHAT_MESSAGE =
  "Não foi possível concluir a solicitação. Tente novamente.";
const FALLBACK_APPROVAL_MESSAGE =
  "Não foi possível registrar a decisão. Tente novamente.";

export function statusMessage(
  status: number,
  context: UiErrorContext = "chat",
): string {
  if (context === "approval") {
    return APPROVAL_STATUS_MESSAGES[status] ?? FALLBACK_APPROVAL_MESSAGE;
  }

  return CHAT_STATUS_MESSAGES[status] ?? FALLBACK_CHAT_MESSAGE;
}

export function safePayloadMessage(payload: ErrorPayload | null): string | null {
  if (!payload || typeof payload.message !== "string") {
    return null;
  }

  const message = payload.message.trim();
  return message === "" ? null : message;
}

export function toUiError(
  status: number,
  payload: ErrorPayload | null,
  context: UiErrorContext = "chat",
): ApiError {
  const message = safePayloadMessage(payload) ?? statusMessage(status, context);
  return new ApiError(status, message, payload);
}

export function toErrorMessage(error: unknown): string {
  if (error instanceof UiError) {
    return error.message;
  }

  return "Ocorreu um erro inesperado. Tente novamente.";
}
