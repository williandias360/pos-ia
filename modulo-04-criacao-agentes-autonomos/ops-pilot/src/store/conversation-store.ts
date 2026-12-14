export type MessageRole = "user" | "assistant";

export const HISTORY_WINDOW = 12;

export interface Conversation {
  id: string;
  createdAt: string;
  updatedAt: string;
}

export interface Message {
  id: string;
  conversationId: string;
  role: MessageRole;
  content: string;
  sequence: number;
  createdAt: string;
}

export interface AppendMessageInput {
  role: MessageRole;
  content: string;
}

export interface ConversationStore {
  create(): Promise<Conversation>;
  append(conversationId: string, messages: AppendMessageInput[]): Promise<Message[]>;
  lastMessages(conversationId: string, limit?: number): Promise<Message[]>;
}
