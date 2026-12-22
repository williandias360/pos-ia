import { describe, expect, test } from "vitest";
import {
  applyApprovalError,
  applyApprovalSuccess,
  applyChatPending,
  beginApprovalDecision,
  createInitialChatState,
  findApprovalCard,
  toggleTrace,
  type ApprovalChatItem,
  type ChatState,
} from "../lib/chat-state.js";
import {
  approvalDecisionFixture,
  chatPendingFixture,
} from "./helpers/fakes.js";

function pendingState(): { state: ChatState; card: ApprovalChatItem } {
  const state = applyChatPending(
    createInitialChatState(),
    "resolva inc-123",
    chatPendingFixture,
  );
  const card = state.messages[1];

  if (card.role !== "approval") {
    throw new Error("cartão de aprovação esperado");
  }

  return { state, card };
}

describe("estado de aprovação", () => {
  test("beginApprovalDecision inicia envio único e ignora cliques repetidos", () => {
    const { state, card } = pendingState();
    const submitting = beginApprovalDecision(state, card.id, "approve");
    const updated = findApprovalCard(submitting, card.id);

    expect(updated?.state).toBe("submitting");
    expect(updated?.decision).toBe("approve");
    expect(updated?.error).toBeNull();
    expect(beginApprovalDecision(submitting, card.id, "deny")).toBe(submitting);
    expect(beginApprovalDecision(state, "inexistente", "approve")).toBe(state);
  });

  test("sucesso de aprovação vai para aprovado e adiciona resposta com trace", () => {
    const { state, card } = pendingState();
    const submitting = beginApprovalDecision(state, card.id, "approve");
    const done = applyApprovalSuccess(
      submitting,
      card.id,
      approvalDecisionFixture,
    );
    const updated = findApprovalCard(done, card.id);

    expect(updated?.state).toBe("approved");
    expect(updated?.result?.answer).toBe("Incidente inc-123 resolvido.");
    expect(updated?.result?.trace).toHaveLength(1);
    expect(updated?.result?.requestId).toBe("req-2");
    expect(done.messages).toHaveLength(3);
    expect(done.messages[2]).toMatchObject({
      role: "assistant",
      content: "Incidente inc-123 resolvido.",
      requestId: "req-2",
      traceOpen: false,
    });
  });

  test("sucesso de negação sem answer mantém histórico e estado final", () => {
    const { state, card } = pendingState();
    const submitting = beginApprovalDecision(state, card.id, "deny");
    const done = applyApprovalSuccess(submitting, card.id, {});
    const updated = findApprovalCard(done, card.id);

    expect(updated?.state).toBe("denied");
    expect(updated?.result).toEqual({});
    expect(done.messages).toHaveLength(2);
  });

  test("estado final não aceita nova decisão", () => {
    const { state, card } = pendingState();
    const done = applyApprovalSuccess(
      beginApprovalDecision(state, card.id, "approve"),
      card.id,
      {},
    );

    expect(beginApprovalDecision(done, card.id, "deny")).toBe(done);
    expect(applyApprovalSuccess(done, card.id, {})).toBe(done);
  });

  test("falha mantém decisão para retry e não marca como concluída", () => {
    const { state, card } = pendingState();
    const submitting = beginApprovalDecision(state, card.id, "deny");
    const failed = applyApprovalError(submitting, card.id, "Falha ao decidir.");
    const updated = findApprovalCard(failed, card.id);

    expect(updated?.state).toBe("error");
    expect(updated?.decision).toBe("deny");
    expect(updated?.error).toBe("Falha ao decidir.");
    expect(updated?.result).toBeNull();

    const retry = beginApprovalDecision(failed, card.id, updated!.decision!);
    expect(findApprovalCard(retry, card.id)?.state).toBe("submitting");
    expect(findApprovalCard(retry, card.id)?.decision).toBe("deny");

    const done = applyApprovalSuccess(retry, card.id, {});
    expect(findApprovalCard(done, card.id)?.state).toBe("denied");
  });

  test("sucesso só é aplicado quando cartão está em submitting", () => {
    const { state, card } = pendingState();

    expect(applyApprovalSuccess(state, card.id, {})).toBe(state);
  });

  test("toggleTrace funciona também no cartão de aprovação", () => {
    const { state, card } = pendingState();
    const opened = toggleTrace(state, card.id);

    expect(findApprovalCard(opened, card.id)?.traceOpen).toBe(true);
    expect(findApprovalCard(opened, card.id)?.trace).toHaveLength(1);
  });
});
