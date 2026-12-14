import { AsyncLocalStorage } from "node:async_hooks";

/** Ephemeral per-turn state. Never persisted or shared between requests. */
export interface LearningTurn {
  forgetUsed: boolean;
}

export interface ChatTurnContext {
  userId: string;
  turn: LearningTurn;
}

const chatTurnStorage = new AsyncLocalStorage<ChatTurnContext>();

export function createLearningTurn(): LearningTurn {
  return { forgetUsed: false };
}

/** Runs the strategy inside an isolated per-request context. */
export function runWithChatTurn<T>(
  context: ChatTurnContext,
  operation: () => Promise<T>,
): Promise<T> {
  return chatTurnStorage.run(context, operation);
}

export function getChatTurnContext(): ChatTurnContext | undefined {
  return chatTurnStorage.getStore();
}
