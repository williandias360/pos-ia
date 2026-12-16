export type MessageRole = "user" | "assistant";

export const HISTORY_WINDOW = 8;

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

export interface ConversationSummary {
  conversationId: string;
  text: string;
  createdAt: string;
  tokenEstimate: number;
  /** Highest message sequence included in this consolidated summary. */
  throughSequence: number;
}

export interface ConversationStore {
  create(): Promise<Conversation>;
  append(conversationId: string, messages: AppendMessageInput[]): Promise<Message[]>;
  lastMessages(conversationId: string, limit?: number): Promise<Message[]>;
  countMessages(conversationId: string): Promise<number>;
  messagesThrough(
    conversationId: string,
    throughSequence: number,
    afterSequence?: number,
  ): Promise<Message[]>;
  getSummary(conversationId: string): Promise<ConversationSummary | null>;
  setSummary(summary: ConversationSummary): Promise<void>;
}
