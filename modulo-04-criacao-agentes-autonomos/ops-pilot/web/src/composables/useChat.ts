import { computed, ref } from "vue";
import type {
  ApprovalDecision,
  ChatRequest,
} from "../lib/api-schemas.js";
import type { ApiClient } from "../lib/api-client.js";
import {
  applyApprovalError,
  applyApprovalSuccess,
  applyChatError,
  applyChatPending,
  applyChatSuccess,
  beginApprovalDecision,
  createInitialChatState,
  findApprovalCard,
  resetChat,
  startChat,
  toggleTrace,
  type ChatState,
} from "../lib/chat-state.js";
import { toErrorMessage, UiError } from "../lib/errors.js";

export interface UseChatOptions {
  client: ApiClient;
}

export function useChat({ client }: UseChatOptions) {
  const state = ref<ChatState>(createInitialChatState());
  const draft = ref("");
  const validationError = ref<string | null>(null);

  const messages = computed(() => state.value.messages);
  const sending = computed(() => state.value.sending);
  const error = computed(() => state.value.error);
  const conversationId = computed(() => state.value.conversationId);
  const canSend = computed(
    () => !state.value.sending && draft.value.trim() !== "",
  );

  async function submit(text?: string): Promise<void> {
    if (state.value.sending) {
      return;
    }

    const message = (text ?? draft.value).trim();

    if (message === "") {
      validationError.value = "Digite uma mensagem para enviar.";
      return;
    }

    validationError.value = null;
    state.value = startChat(state.value, message);

    const request: ChatRequest = {
      message,
      ...(state.value.conversationId === null
        ? {}
        : { conversationId: state.value.conversationId }),
    };

    try {
      const result = await client.sendChat(request);

      if (result.kind === "success") {
        state.value = applyChatSuccess(state.value, message, result.response);
        draft.value = "";
      } else {
        state.value = applyChatPending(state.value, message, result.response);
        draft.value = "";
      }
    } catch (cause) {
      state.value = applyChatError(
        state.value,
        cause instanceof UiError
          ? cause
          : new UiError("unexpected", toErrorMessage(cause)),
      );
    }
  }

  async function retry(): Promise<void> {
    const text = state.value.lastAttempt;

    if (text === null || state.value.sending) {
      return;
    }

    await submit(text);
  }

  function newConversation(): void {
    if (state.value.sending) {
      return;
    }

    state.value = resetChat();
    draft.value = "";
    validationError.value = null;
  }

  function toggleReasoning(itemId: string): void {
    state.value = toggleTrace(state.value, itemId);
  }

  async function decide(
    cardId: string,
    decision: ApprovalDecision,
  ): Promise<void> {
    const card = findApprovalCard(state.value, cardId);

    if (
      !card ||
      card.approvalId === "" ||
      (card.state !== "pending" && card.state !== "error")
    ) {
      return;
    }

    state.value = beginApprovalDecision(state.value, cardId, decision);

    try {
      const response = await client.decideApproval(card.approvalId, decision);
      state.value = applyApprovalSuccess(state.value, cardId, response);
    } catch (cause) {
      state.value = applyApprovalError(
        state.value,
        cardId,
        toErrorMessage(cause),
      );
    }
  }

  async function retryDecision(cardId: string): Promise<void> {
    const card = findApprovalCard(state.value, cardId);

    if (!card || card.state !== "error" || card.decision === null) {
      return;
    }

    await decide(cardId, card.decision);
  }

  return {
    state,
    draft,
    validationError,
    messages,
    sending,
    error,
    conversationId,
    canSend,
    submit,
    retry,
    newConversation,
    toggleReasoning,
    decide,
    retryDecision,
  };
}
