import { describe, expect, test } from "vitest";
import { createApiClient } from "../lib/api-client.js";
import {
  ApiError,
  MalformedResponseError,
  NetworkError,
  UiError,
} from "../lib/errors.js";
import {
  approvalDecisionFixture,
  chatPendingFixture,
  chatSuccessFixture,
  createFetchStub,
  emptyResponse,
  jsonResponse,
  textResponse,
} from "./helpers/fakes.js";

const API_URL = "http://api.test";

describe("ApiClient.sendChat", () => {
  test("envia POST /chat com JSON e valida resposta 200", async () => {
    const stub = createFetchStub(() => jsonResponse(chatSuccessFixture));
    const client = createApiClient({
      getApiUrl: () => API_URL,
      fetch: stub.fetch,
    });

    const result = await client.sendChat({
      message: "liste os incidentes",
      conversationId: "conv-123",
    });

    expect(result.kind).toBe("success");
    expect(stub.calls).toHaveLength(1);
    expect(stub.calls[0].url).toBe(`${API_URL}/chat`);
    expect(stub.calls[0].init?.method).toBe("POST");
    expect(stub.calls[0].init?.headers).toMatchObject({
      "Content-Type": "application/json",
      Accept: "application/json",
    });
    expect(JSON.parse(String(stub.calls[0].init?.body))).toEqual({
      message: "liste os incidentes",
      conversationId: "conv-123",
    });

    if (result.kind === "success") {
      expect(result.response.requestId).toBe("req-1");
      expect(result.response.trace).toHaveLength(4);
    }
  });

  test("interpreta 202 como aprovação pendente", async () => {
    const stub = createFetchStub(() => jsonResponse(chatPendingFixture, 202));
    const client = createApiClient({
      getApiUrl: () => API_URL,
      fetch: stub.fetch,
    });

    const result = await client.sendChat({ message: "resolva inc-123" });

    expect(result.kind).toBe("pending");

    if (result.kind === "pending") {
      expect(result.response.approval.id).toBe("apr-9");
      expect(result.response.trace?.[0].type).toBe("action");
    }
  });

  test("usa mensagem segura do payload de erro", async () => {
    const stub = createFetchStub(() =>
      jsonResponse(
        {
          code: "INVALID_BODY",
          message: "message não pode ser vazio.",
          issues: [],
        },
        400,
      ),
    );
    const client = createApiClient({
      getApiUrl: () => API_URL,
      fetch: stub.fetch,
    });

    await expect(client.sendChat({ message: "oi" })).rejects.toMatchObject({
      status: 400,
      message: "message não pode ser vazio.",
    });
  });

  test("cai em mensagem por status quando payload é inválido ou ausente", async () => {
    const stub = createFetchStub(() => textResponse("texto puro", 503));
    const client = createApiClient({
      getApiUrl: () => API_URL,
      fetch: stub.fetch,
    });

    await expect(client.sendChat({ message: "oi" })).rejects.toMatchObject({
      status: 503,
      message: "O modelo está indisponível no momento. Tente novamente.",
    });

    const payloadWithBlankMessage = createFetchStub(() =>
      jsonResponse({ message: "   " }, 504),
    );
    const client2 = createApiClient({
      getApiUrl: () => API_URL,
      fetch: payloadWithBlankMessage.fetch,
    });

    await expect(client2.sendChat({ message: "oi" })).rejects.toMatchObject({
      status: 504,
      message: "O copiloto demorou demais para responder. Tente novamente.",
    });
  });

  test("traduz rejeição do fetch em NetworkError", async () => {
    const stub = createFetchStub(() => {
      throw new Error("Failed to fetch");
    });
    const client = createApiClient({
      getApiUrl: () => API_URL,
      fetch: stub.fetch,
    });

    await expect(client.sendChat({ message: "oi" })).rejects.toBeInstanceOf(
      NetworkError,
    );
  });

  test("rejeita JSON inválido e schema malformado como MalformedResponseError", async () => {
    const invalidJson = createFetchStub(() => textResponse("{oops", 200));
    const client = createApiClient({
      getApiUrl: () => API_URL,
      fetch: invalidJson.fetch,
    });

    await expect(client.sendChat({ message: "oi" })).rejects.toBeInstanceOf(
      MalformedResponseError,
    );

    const { answer: _answer, ...withoutAnswer } = chatSuccessFixture;
    const missingField = createFetchStub(() => jsonResponse(withoutAnswer));
    const client2 = createApiClient({
      getApiUrl: () => API_URL,
      fetch: missingField.fetch,
    });

    await expect(client2.sendChat({ message: "oi" })).rejects.toBeInstanceOf(
      MalformedResponseError,
    );

    const malformed202 = createFetchStub(() =>
      jsonResponse({ approval: { id: "apr-1" } }, 202),
    );
    const client3 = createApiClient({
      getApiUrl: () => API_URL,
      fetch: malformed202.fetch,
    });

    await expect(client3.sendChat({ message: "oi" })).rejects.toBeInstanceOf(
      MalformedResponseError,
    );
  });

  test("rejeita requisição inválida antes de chamar fetch", async () => {
    const stub = createFetchStub(() => jsonResponse(chatSuccessFixture));
    const client = createApiClient({
      getApiUrl: () => API_URL,
      fetch: stub.fetch,
    });

    await expect(client.sendChat({ message: "   " })).rejects.toBeInstanceOf(
      UiError,
    );
    expect(stub.calls).toHaveLength(0);
  });
});

describe("ApiClient.decideApproval", () => {
  test("envia decisão para /approvals/:id codificado e valida resposta", async () => {
    const stub = createFetchStub(() =>
      jsonResponse(approvalDecisionFixture),
    );
    const client = createApiClient({
      getApiUrl: () => API_URL,
      fetch: stub.fetch,
    });

    const result = await client.decideApproval("a/b c", "approve");

    expect(stub.calls[0].url).toBe(`${API_URL}/approvals/a%2Fb%20c`);
    expect(stub.calls[0].init?.method).toBe("POST");
    expect(JSON.parse(String(stub.calls[0].init?.body))).toEqual({
      decision: "approve",
    });
    expect(result.answer).toBe("Incidente inc-123 resolvido.");
    expect(result.trace?.[0].type).toBe("answer");
  });

  test("2xx com corpo vazio ou objeto vazio é sucesso", async () => {
    const empty = createFetchStub(() => emptyResponse(204));
    const client = createApiClient({
      getApiUrl: () => API_URL,
      fetch: empty.fetch,
    });

    await expect(client.decideApproval("apr-1", "deny")).resolves.toEqual({});

    const blank = createFetchStub(() => jsonResponse({}));
    const client2 = createApiClient({
      getApiUrl: () => API_URL,
      fetch: blank.fetch,
    });

    await expect(client2.decideApproval("apr-1", "deny")).resolves.toEqual({});
  });

  test("mapeia 404/409 para aprovação não pendente", async () => {
    for (const status of [404, 409]) {
      const stub = createFetchStub(() =>
        jsonResponse({ code: "APPROVAL_NOT_PENDING", message: "" }, status),
      );
      const client = createApiClient({
        getApiUrl: () => API_URL,
        fetch: stub.fetch,
      });

      await expect(client.decideApproval("apr-1", "approve")).rejects.toEqual(
        expect.objectContaining({
          status,
          message: "Esta aprovação não está mais pendente.",
        }),
      );
    }
  });

  test("usa mensagem segura do backend quando presente", async () => {
    const stub = createFetchStub(() =>
      jsonResponse({ message: "Aprovação expirada." }, 409),
    );
    const client = createApiClient({
      getApiUrl: () => API_URL,
      fetch: stub.fetch,
    });

    await expect(client.decideApproval("apr-1", "approve")).rejects.toEqual(
      expect.objectContaining({
        message: "Aprovação expirada.",
      }),
    );
  });

  test("2xx com JSON inválido vira MalformedResponseError", async () => {
    const stub = createFetchStub(() => textResponse("{oops", 200));
    const client = createApiClient({
      getApiUrl: () => API_URL,
      fetch: stub.fetch,
    });

    await expect(client.decideApproval("apr-1", "approve")).rejects.toBeInstanceOf(
      MalformedResponseError,
    );
  });

  test("falha de rede vira NetworkError", async () => {
    const stub = createFetchStub(() => {
      throw new Error("offline");
    });
    const client = createApiClient({
      getApiUrl: () => API_URL,
      fetch: stub.fetch,
    });

    await expect(client.decideApproval("apr-1", "approve")).rejects.toBeInstanceOf(
      NetworkError,
    );
  });

  test("erro HTTP qualquer vira ApiError de aprovação", async () => {
    const stub = createFetchStub(() => jsonResponse({}, 500));
    const client = createApiClient({
      getApiUrl: () => API_URL,
      fetch: stub.fetch,
    });

    await expect(client.decideApproval("apr-1", "approve")).rejects.toEqual(
      expect.objectContaining({
        message: "Não foi possível registrar a decisão. Tente novamente.",
      }),
    );
  });
});

describe("ApiClient com fetch padrão ausente", () => {
  test("sem fetch disponível, falha como NetworkError", async () => {
    const original = globalThis.fetch;
    // @ts-expect-error simula ambiente sem fetch
    globalThis.fetch = undefined;

    try {
      const client = createApiClient({ getApiUrl: () => API_URL });
      await expect(client.sendChat({ message: "oi" })).rejects.toBeInstanceOf(
        NetworkError,
      );
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe("ApiError", () => {
  test("é instância de UiError", () => {
    expect(new ApiError(400, "x", null)).toBeInstanceOf(UiError);
  });
});
