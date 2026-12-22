import { describe, expect, test, vi } from "vitest";
import type { ApiClient, ChatResult } from "../lib/api-client.js";
import { useChat } from "../composables/useChat.js";
import { NetworkError } from "../lib/errors.js";
import {
  approvalDecisionFixture,
  chatPendingFixture,
  chatSuccessFixture,
} from "./helpers/fakes.js";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, resolve, reject };
}

function createClient() {
  const sendChat = vi.fn();
  const decideApproval = vi.fn();
  const client = { sendChat, decideApproval } as unknown as ApiClient;
  return { client, sendChat, decideApproval };
}

describe("useChat — envio e conversa", () => {
  test("envia mensagem, mostra envio e aplica sucesso", async () => {
    const { client, sendChat } = createClient();
    const pending = deferred<ChatResult>();
    sendChat.mockReturnValueOnce(pending.promise);
    const chat = useChat({ client });

    chat.draft.value = "  liste alertas  ";
    const promise = chat.submit();

    expect(chat.sending.value).toBe(true);
    expect(sendChat).toHaveBeenCalledWith({ message: "liste alertas" });

    pending.resolve({ kind: "success", response: chatSuccessFixture });
    await promise;

    expect(chat.sending.value).toBe(false);
    expect(chat.draft.value).toBe("");
    expect(chat.conversationId.value).toBe("conv-123");
    expect(chat.messages.value).toHaveLength(2);
    expect(chat.error.value).toBeNull();
  });

  test("reutiliza conversationId no turno seguinte e nova conversa não o envia", async () => {
    const { client, sendChat } = createClient();
    sendChat.mockResolvedValue({
      kind: "success",
      response: chatSuccessFixture,
    });
    const chat = useChat({ client });

    chat.draft.value = "primeira";
    await chat.submit();
    chat.draft.value = "segunda";
    await chat.submit();

    expect(sendChat).toHaveBeenNthCalledWith(1, { message: "primeira" });
    expect(sendChat).toHaveBeenNthCalledWith(2, {
      message: "segunda",
      conversationId: "conv-123",
    });

    chat.newConversation();

    expect(chat.messages.value).toEqual([]);
    expect(chat.conversationId.value).toBeNull();

    chat.draft.value = "terceira";
    await chat.submit();
    expect(sendChat).toHaveBeenNthCalledWith(3, { message: "terceira" });
  });

  test("bloqueia envio vazio e envio concorrente", async () => {
    const { client, sendChat } = createClient();
    const pending = deferred<ChatResult>();
    sendChat.mockReturnValueOnce(pending.promise);
    const chat = useChat({ client });

    chat.draft.value = "   ";
    await chat.submit();
    expect(sendChat).not.toHaveBeenCalled();
    expect(chat.validationError.value).toBe("Digite uma mensagem para enviar.");

    chat.draft.value = "oi";
    const first = chat.submit();
    await chat.submit();
    expect(sendChat).toHaveBeenCalledTimes(1);

    chat.newConversation();
    expect(chat.sending.value).toBe(true);

    pending.resolve({ kind: "success", response: chatSuccessFixture });
    await first;
  });

  test("erro preserva rascunho e retry reenvia o mesmo texto", async () => {
    const { client, sendChat } = createClient();
    sendChat.mockRejectedValueOnce(new NetworkError());
    const chat = useChat({ client });

    chat.draft.value = "oi";
    await chat.submit();

    expect(chat.sending.value).toBe(false);
    expect(chat.draft.value).toBe("oi");
    expect(chat.error.value?.message).toContain("Não foi possível conectar");
    expect(chat.messages.value).toHaveLength(0);

    sendChat.mockResolvedValueOnce({
      kind: "success",
      response: chatSuccessFixture,
    });
    await chat.retry();

    expect(chat.error.value).toBeNull();
    expect(chat.draft.value).toBe("");
    expect(chat.messages.value).toHaveLength(2);
    expect(sendChat).toHaveBeenLastCalledWith({ message: "oi" });
  });

  test("202 cria cartão de aprovação no histórico", async () => {
    const { client, sendChat } = createClient();
    sendChat.mockResolvedValueOnce({
      kind: "pending",
      response: chatPendingFixture,
    });
    const chat = useChat({ client });

    chat.draft.value = "resolva inc-123";
    await chat.submit();

    expect(chat.draft.value).toBe("");
    const card = chat.messages.value[1];
    expect(card).toMatchObject({
      role: "approval",
      approvalId: "apr-9",
      state: "pending",
      decision: null,
    });
  });

  test("toggleReasoning alterna o trace do item", async () => {
    const { client, sendChat } = createClient();
    sendChat.mockResolvedValueOnce({
      kind: "success",
      response: chatSuccessFixture,
    });
    const chat = useChat({ client });

    chat.draft.value = "oi";
    await chat.submit();
    const assistant = chat.messages.value[1];
    chat.toggleReasoning(assistant.id);

    const updated = chat.messages.value[1];
    expect(updated.role === "assistant" && updated.traceOpen).toBe(true);
  });
});

describe("useChat — decisão de aprovação", () => {
  async function withPendingCard() {
    const { client, sendChat, decideApproval } = createClient();
    sendChat.mockResolvedValueOnce({
      kind: "pending",
      response: chatPendingFixture,
    });
    const chat = useChat({ client });
    chat.draft.value = "resolva inc-123";
    await chat.submit();
    const card = chat.messages.value[1];

    if (card.role !== "approval") {
      throw new Error("cartão esperado");
    }

    return { chat, card, sendChat, decideApproval };
  }

  test("envia decisão única, ignora cliques repetidos e aplica resultado", async () => {
    const { chat, card, decideApproval } = await withPendingCard();
    const pending = deferred<typeof approvalDecisionFixture>();
    decideApproval.mockReturnValueOnce(pending.promise);

    const first = chat.decide(card.id, "approve");
    await chat.decide(card.id, "deny");

    expect(decideApproval).toHaveBeenCalledTimes(1);
    expect(decideApproval).toHaveBeenCalledWith("apr-9", "approve");
    expect(chat.messages.value[1]).toMatchObject({
      state: "submitting",
      decision: "approve",
    });

    pending.resolve(approvalDecisionFixture);
    await first;

    expect(chat.messages.value[1]).toMatchObject({
      state: "approved",
      decision: "approve",
    });
    expect(chat.messages.value).toHaveLength(3);
    expect(chat.messages.value[2]).toMatchObject({
      role: "assistant",
      content: "Incidente inc-123 resolvido.",
    });

    await chat.decide(card.id, "deny");
    expect(decideApproval).toHaveBeenCalledTimes(1);
  });

  test("falha vira estado de erro e retry reenvia a mesma decisão", async () => {
    const { chat, card, decideApproval } = await withPendingCard();
    decideApproval.mockRejectedValueOnce(new NetworkError());

    await chat.decide(card.id, "deny");

    expect(chat.messages.value[1]).toMatchObject({
      state: "error",
      decision: "deny",
    });

    const error = chat.messages.value[1];
    expect(error.role === "approval" && error.error).toContain(
      "Não foi possível conectar",
    );

    decideApproval.mockResolvedValueOnce({});
    await chat.retryDecision(card.id);

    expect(decideApproval).toHaveBeenNthCalledWith(2, "apr-9", "deny");
    expect(chat.messages.value[1]).toMatchObject({
      state: "denied",
      decision: "deny",
      result: {},
    });
    expect(chat.messages.value).toHaveLength(2);
  });

  test("retryDecision não dispara sem erro pendente", async () => {
    const { chat, card, decideApproval } = await withPendingCard();

    await chat.retryDecision(card.id);

    expect(decideApproval).not.toHaveBeenCalled();
  });
});
