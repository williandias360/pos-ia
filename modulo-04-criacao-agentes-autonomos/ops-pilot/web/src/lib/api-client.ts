import { buildApprovalUrl, buildChatUrl } from "./api-url.js";
import {
  approvalDecisionRequestSchema,
  approvalDecisionResponseSchema,
  chatPendingSchema,
  chatRequestSchema,
  chatSuccessSchema,
  errorPayloadSchema,
  type ApprovalDecision,
  type ApprovalDecisionResponse,
  type ChatPending,
  type ChatRequest,
  type ChatSuccess,
  type ErrorPayload,
} from "./api-schemas.js";
import {
  MalformedResponseError,
  NetworkError,
  toUiError,
  UiError,
} from "./errors.js";

export interface FetchResponseLike {
  readonly ok: boolean;
  readonly status: number;
  text(): Promise<string>;
}

export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<FetchResponseLike>;

export type ChatResult =
  | { kind: "success"; response: ChatSuccess }
  | { kind: "pending"; response: ChatPending };

export interface ApiClient {
  sendChat(request: ChatRequest): Promise<ChatResult>;
  decideApproval(
    approvalId: string,
    decision: ApprovalDecision,
  ): Promise<ApprovalDecisionResponse>;
}

export interface ApiClientOptions {
  getApiUrl: () => string;
  fetch?: FetchLike;
}

interface HttpResult {
  response: FetchResponseLike;
  text: string;
}

function browserFetch(): FetchLike {
  return async (input, init) => {
    if (typeof globalThis.fetch !== "function") {
      throw new NetworkError();
    }

    return globalThis.fetch(input, init);
  };
}

async function postJson(
  fetchImpl: FetchLike,
  url: string,
  body: unknown,
): Promise<HttpResult> {
  let response: FetchResponseLike;

  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
    });
  } catch (cause) {
    throw new NetworkError(cause);
  }

  try {
    return { response, text: await response.text() };
  } catch (cause) {
    throw new NetworkError(cause);
  }
}

function parseJson(text: string): unknown {
  if (text.trim() === "") {
    throw new MalformedResponseError();
  }

  try {
    return JSON.parse(text);
  } catch (cause) {
    throw new MalformedResponseError(cause);
  }
}

function tryParseErrorPayload(text: string): ErrorPayload | null {
  try {
    const parsed = errorPayloadSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function isSuccessStatus(status: number): boolean {
  return status >= 200 && status < 300;
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  const fetchImpl = options.fetch ?? browserFetch();

  return {
    async sendChat(request: ChatRequest): Promise<ChatResult> {
      const parsedRequest = chatRequestSchema.safeParse(request);

      if (!parsedRequest.success) {
        throw new UiError(
          "unexpected",
          "A mensagem não pôde ser preparada para envio.",
        );
      }

      const { response, text } = await postJson(
        fetchImpl,
        buildChatUrl(options.getApiUrl()),
        parsedRequest.data,
      );

      if (response.status === 200) {
        const parsed = chatSuccessSchema.safeParse(parseJson(text));

        if (!parsed.success) {
          throw new MalformedResponseError(parsed.error);
        }

        return { kind: "success", response: parsed.data };
      }

      if (response.status === 202) {
        const parsed = chatPendingSchema.safeParse(parseJson(text));

        if (!parsed.success) {
          throw new MalformedResponseError(parsed.error);
        }

        return { kind: "pending", response: parsed.data };
      }

      throw toUiError(
        response.status,
        tryParseErrorPayload(text),
        "chat",
      );
    },

    async decideApproval(
      approvalId: string,
      decision: ApprovalDecision,
    ): Promise<ApprovalDecisionResponse> {
      const parsedRequest = approvalDecisionRequestSchema.safeParse({
        decision,
      });

      if (!parsedRequest.success) {
        throw new UiError(
          "unexpected",
          "A decisão da aprovação não pôde ser preparada para envio.",
        );
      }

      const { response, text } = await postJson(
        fetchImpl,
        buildApprovalUrl(options.getApiUrl(), approvalId),
        parsedRequest.data,
      );

      if (isSuccessStatus(response.status)) {
        const payload = text.trim() === "" ? {} : parseJson(text);
        const parsed = approvalDecisionResponseSchema.safeParse(payload);

        if (!parsed.success) {
          throw new MalformedResponseError(parsed.error);
        }

        return parsed.data;
      }

      throw toUiError(
        response.status,
        tryParseErrorPayload(text),
        "approval",
      );
    },
  };
}
