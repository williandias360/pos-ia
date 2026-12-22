import type {
  FetchLike,
  FetchResponseLike,
} from "../../lib/api-client.js";
import type {
  ApprovalDecisionResponse,
  ChatPending,
  ChatSuccess,
} from "../../lib/api-schemas.js";
import type { StorageLike } from "../../lib/api-url.js";

export interface RecordedCall {
  url: string;
  init?: RequestInit;
}

export interface FetchStub {
  fetch: FetchLike;
  calls: RecordedCall[];
}

export function jsonResponse(body: unknown, status = 200): FetchResponseLike {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return JSON.stringify(body);
    },
  };
}

export function textResponse(text: string, status = 200): FetchResponseLike {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return text;
    },
  };
}

export function emptyResponse(status = 204): FetchResponseLike {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return "";
    },
  };
}

export function createFetchStub(
  handler: (
    url: string,
    init?: RequestInit,
  ) => FetchResponseLike | Promise<FetchResponseLike>,
): FetchStub {
  const calls: RecordedCall[] = [];

  return {
    calls,
    fetch: async (url, init) => {
      calls.push({ url, init });
      return handler(url, init);
    },
  };
}

export function createMemoryStorage(
  initial: Record<string, string> = {},
): StorageLike & { values: Map<string, string> } {
  const values = new Map<string, string>(Object.entries(initial));

  return {
    values,
    getItem(key) {
      return values.get(key) ?? null;
    },
    setItem(key, value) {
      values.set(key, value);
    },
  };
}

export function createThrowingStorage(): StorageLike {
  return {
    getItem() {
      throw new Error("storage indisponível");
    },
    setItem() {
      throw new Error("storage indisponível");
    },
  };
}

export function createWriteFailingStorage(
  initial: Record<string, string> = {},
): StorageLike {
  const base = createMemoryStorage(initial);

  return {
    getItem: (key) => base.getItem(key),
    setItem() {
      throw new Error("quota excedida");
    },
  };
}

export const chatSuccessFixture: ChatSuccess = {
  requestId: "req-1",
  answer: "Existem 2 incidentes abertos.",
  trace: [
    { type: "thought", node: "react", content: "Vou listar os alertas." },
    {
      type: "action",
      node: "react",
      tool: "list_alerts",
      args: { status: "open" },
    },
    {
      type: "observation",
      node: "react",
      tool: "list_alerts",
      content: "[]",
    },
    {
      type: "answer",
      node: "resposta",
      content: "Existem 2 incidentes abertos.",
    },
  ],
  metrics: { llmCalls: 1, latencyMs: 120 },
  conversationId: "conv-123",
};

export const chatPendingFixture: ChatPending = {
  requestId: "req-2",
  approval: {
    id: "apr-9",
    description: "Resolver o incidente inc-123 (severidade alta) no checkout.",
  },
  trace: [
    {
      type: "action",
      node: "react",
      tool: "resolve_incident",
      args: { incidentId: "inc-123" },
    },
  ],
  metrics: { llmCalls: 1, latencyMs: 80 },
};

export const approvalDecisionFixture: ApprovalDecisionResponse = {
  requestId: "req-2",
  status: "approved",
  answer: "Incidente inc-123 resolvido.",
  trace: [
    {
      type: "answer",
      node: "resposta",
      content: "Incidente inc-123 resolvido.",
    },
  ],
  metrics: { llmCalls: 1, latencyMs: 90 },
};
