import type { ChatPending, ChatSuccess, ApprovalDecision, ApprovalDecisionResponse } from "./api-schemas.js";
import type { UiError } from "./errors.js";
import type { TraceEvent } from "./trace.js";

export type ApprovalStatus =
  | "pending"
  | "submitting"
  | "approved"
  | "denied"
  | "error";

export interface ApprovalResult {
  answer?: string;
  trace?: TraceEvent[];
  requestId?: string;
  metrics?: unknown;
}

export interface ApprovalCardState {
  id: string;
  approvalId: string;
  requestId?: string;
  description: string;
  state: ApprovalStatus;
  decision: ApprovalDecision | null;
  error: string | null;
  trace: TraceEvent[];
  result: ApprovalResult | null;
  traceOpen: boolean;
}

export interface UserChatItem {
  role: "user";
  id: string;
  content: string;
}

export interface AssistantChatItem {
  role: "assistant";
  id: string;
  content: string;
  requestId?: string;
  trace: TraceEvent[];
  metrics?: unknown;
  traceOpen: boolean;
}

export interface ApprovalChatItem extends ApprovalCardState {
  role: "approval";
}

export type ChatItem = UserChatItem | AssistantChatItem | ApprovalChatItem;

export interface ChatState {
  conversationId: string | null;
  messages: ChatItem[];
  sending: boolean;
  error: UiError | null;
  lastAttempt: string | null;
}

let idSequence = 0;

function nextId(prefix: string): string {
  idSequence += 1;
  return `${prefix}-${Date.now().toString(36)}-${idSequence}`;
}

export function createInitialChatState(): ChatState {
  return {
    conversationId: null,
    messages: [],
    sending: false,
    error: null,
    lastAttempt: null,
  };
}

export function startChat(state: ChatState, message: string): ChatState {
  const content = message.trim();

  if (state.sending || content === "") {
    return state;
  }

  return {
    ...state,
    sending: true,
    error: null,
    lastAttempt: content,
  };
}

export function applyChatSuccess(
  state: ChatState,
  content: string,
  response: ChatSuccess,
): ChatState {
  return {
    ...state,
    conversationId: response.conversationId ?? state.conversationId,
    messages: [
      ...state.messages,
      { role: "user", id: nextId("user"), content: content.trim() },
      {
        role: "assistant",
        id: nextId("assistant"),
        content: response.answer,
        requestId: response.requestId,
        trace: response.trace,
        metrics: response.metrics,
        traceOpen: false,
      },
    ],
    sending: false,
    error: null,
    lastAttempt: null,
  };
}

export function applyChatPending(
  state: ChatState,
  content: string,
  response: ChatPending,
): ChatState {
  return {
    ...state,
    messages: [
      ...state.messages,
      { role: "user", id: nextId("user"), content: content.trim() },
      {
        role: "approval",
        id: nextId("approval"),
        approvalId: response.approval.id,
        requestId: response.requestId,
        description: response.approval.description,
        state: "pending",
        decision: null,
        error: null,
        trace: response.trace ?? [],
        result: null,
        traceOpen: false,
      },
    ],
    sending: false,
    error: null,
    lastAttempt: null,
  };
}

export function applyChatError(state: ChatState, error: UiError): ChatState {
  return {
    ...state,
    sending: false,
    error,
  };
}

export function resetChat(): ChatState {
  return createInitialChatState();
}

export function findApprovalCard(
  state: ChatState,
  cardId: string,
): ApprovalChatItem | null {
  const item = state.messages.find(
    (message): message is ApprovalChatItem =>
      message.role === "approval" && message.id === cardId,
  );

  return item ?? null;
}

function updateApprovalCard(
  state: ChatState,
  cardId: string,
  update: (card: ApprovalChatItem) => ApprovalChatItem,
): ChatState {
  return {
    ...state,
    messages: state.messages.map((message) =>
      message.role === "approval" && message.id === cardId
        ? update(message)
        : message,
    ),
  };
}

export function beginApprovalDecision(
  state: ChatState,
  cardId: string,
  decision: ApprovalDecision,
): ChatState {
  const card = findApprovalCard(state, cardId);

  if (!card || card.approvalId === "") {
    return state;
  }

  if (card.state !== "pending" && card.state !== "error") {
    return state;
  }

  return updateApprovalCard(state, cardId, (current) => ({
    ...current,
    state: "submitting",
    decision,
    error: null,
  }));
}

export function applyApprovalSuccess(
  state: ChatState,
  cardId: string,
  response: ApprovalDecisionResponse,
): ChatState {
  const card = findApprovalCard(state, cardId);

  if (!card || card.state !== "submitting") {
    return state;
  }

  const result: ApprovalResult = {
    ...(response.answer === undefined ? {} : { answer: response.answer }),
    ...(response.trace === undefined ? {} : { trace: response.trace }),
    ...(response.requestId === undefined
      ? {}
      : { requestId: response.requestId }),
    ...(response.metrics === undefined ? {} : { metrics: response.metrics }),
  };

  const finalState = card.decision === "approve" ? "approved" : "denied";
  const updated = updateApprovalCard(state, cardId, (current) => ({
    ...current,
    state: finalState,
    result,
    error: null,
    traceOpen: false,
  }));

  if (
    response.answer !== undefined &&
    response.answer.trim() !== ""
  ) {
    updated.messages = [
      ...updated.messages,
      {
        role: "assistant",
        id: nextId("assistant"),
        content: response.answer,
        requestId: response.requestId,
        trace: response.trace ?? [],
        metrics: response.metrics,
        traceOpen: false,
      },
    ];
  }

  return updated;
}

export function applyApprovalError(
  state: ChatState,
  cardId: string,
  message: string,
): ChatState {
  return updateApprovalCard(state, cardId, (current) => ({
    ...current,
    state: "error",
    error: message,
    result: null,
  }));
}

export function toggleTrace(state: ChatState, itemId: string): ChatState {
  const target = state.messages.find(
    (message) => message.role !== "user" && message.id === itemId,
  );

  if (!target) {
    return state;
  }

  return {
    ...state,
    messages: state.messages.map((message) => {
      if (message.role === "user" || message.id !== itemId) {
        return message;
      }

      return { ...message, traceOpen: !message.traceOpen };
    }),
  };
}
