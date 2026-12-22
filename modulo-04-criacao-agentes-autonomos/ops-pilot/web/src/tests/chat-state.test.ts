import { describe, expect, test } from "vitest";
import {
  applyChatError,
  applyChatPending,
  applyChatSuccess,
  createInitialChatState,
  resetChat,
  startChat,
  toggleTrace,
  type ChatState,
} from "../lib/chat-state.js";
import { NetworkError } from "../lib/errors.js";
import {
  chatPendingFixture,
  chatSuccessFixture,
} from "./helpers/fakes.js";

function userMessage(content: string): ChatState {
  return applyChatSuccess(
    createInitialChatState(),
    content,
    chatSuccessFixture,
  );
}

describe("chat-state", () => {
  test("estado inicial é vazio e sem envio", () => {
    expect(createInitialChatState()).toEqual({
      conversationId: null,
      messages: [],
      sending: false,
      error: null,
      lastAttempt: null,
    });
  });

  test("startChat bloqueia vazio e envio concorrente", () => {
    const initial = createInitialChatState();

    expect(startChat(initial, "   ")).toBe(initial);

    const sending = startChat(initial, "  oi  ");
    expect(sending.sending).toBe(true);
    expect(sending.lastAttempt).toBe("oi");
    expect(sending.error).toBeNull();
    expect(startChat(sending, "outra")).toBe(sending);
  });

  test("sucesso adiciona operador e assistente, guarda conversationId e limpa erro", () => {
    const started = startChat(createInitialChatState(), "  liste alertas  ");
    const done = applyChatSuccess(started, "liste alertas", chatSuccessFixture);

    expect(done.sending).toBe(false);
    expect(done.error).toBeNull();
    expect(done.lastAttempt).toBeNull();
    expect(done.conversationId).toBe("conv-123");
    expect(done.messages).toHaveLength(2);
    expect(done.messages[0]).toMatchObject({
      role: "user",
      content: "liste alertas",
    });
    expect(done.messages[1]).toMatchObject({
      role: "assistant",
      content: "Existem 2 incidentes abertos.",
      requestId: "req-1",
      traceOpen: false,
    });
    expect(
      done.messages[1].role === "assistant" && done.messages[1].trace,
    ).toHaveLength(4);
  });

  test("sucesso sem conversationId mantém o conversationId ativo", () => {
    const first = userMessage("primeira");
    const second = applyChatSuccess(
      startChat(first, "segunda"),
      "segunda",
      { ...chatSuccessFixture, conversationId: undefined },
    );

    expect(second.conversationId).toBe("conv-123");
    expect(second.messages).toHaveLength(4);
  });

  test("202 cria item de aprovação pendente com descrição e trace", () => {
    const started = startChat(createInitialChatState(), "resolva inc-123");
    const pending = applyChatPending(
      started,
      "resolva inc-123",
      chatPendingFixture,
    );
    const card = pending.messages[1];

    expect(pending.sending).toBe(false);
    expect(pending.conversationId).toBeNull();
    expect(card).toMatchObject({
      role: "approval",
      approvalId: "apr-9",
      requestId: "req-2",
      description: "Resolver o incidente inc-123 (severidade alta) no checkout.",
      state: "pending",
      decision: null,
      error: null,
      result: null,
      traceOpen: false,
    });
    expect(card.role === "approval" && card.trace).toHaveLength(1);
  });

  test("erro encerra envio mantendo lastAttempt para retry", () => {
    const started = startChat(createInitialChatState(), "oi");
    const failed = applyChatError(started, new NetworkError());

    expect(failed.sending).toBe(false);
    expect(failed.lastAttempt).toBe("oi");
    expect(failed.error?.message).toContain("Não foi possível conectar");
    expect(failed.messages).toHaveLength(0);
  });

  test("resetChat limpa histórico, conversationId e erro", () => {
    const failed = applyChatError(userMessage("oi"), new NetworkError());
    const reset = resetChat();

    expect(reset).toEqual(createInitialChatState());
    expect(reset.conversationId).toBeNull();
    expect(failed.conversationId).toBe("conv-123");
  });

  test("toggleTrace alterna abertura apenas do item indicado", () => {
    const state = userMessage("oi");
    const assistantId = state.messages[1].id;
    const opened = toggleTrace(state, assistantId);

    expect(
      opened.messages[1].role === "assistant" && opened.messages[1].traceOpen,
    ).toBe(true);
    expect(
      state.messages[1].role === "assistant" && state.messages[1].traceOpen,
    ).toBe(false);

    const closed = toggleTrace(opened, assistantId);
    expect(
      closed.messages[1].role === "assistant" && closed.messages[1].traceOpen,
    ).toBe(false);
    expect(toggleTrace(state, state.messages[0].id)).toBe(state);
  });
});
