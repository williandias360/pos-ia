import { randomUUID } from "node:crypto";
import {
  ConversationNotFoundError,
  InvalidHistoryLimitError,
} from "../../agents/errors.js";
import {
  HISTORY_WINDOW,
  type AppendMessageInput,
  type Conversation,
  type ConversationStore,
  type Message,
} from "../../store/conversation-store.js";

export interface FakeConversationStoreOptions {
  idGenerator?: () => string;
  now?: () => string;
}

export class FakeConversationStore implements ConversationStore {
  private readonly conversations = new Map<string, Conversation>();
  private readonly messages = new Map<string, Message[]>();
  private readonly idGenerator: () => string;
  private readonly now: () => string;

  createCalls = 0;
  appendCalls = 0;
  lastMessagesCalls = 0;
  readonly appends: Array<{ conversationId: string; messages: Message[] }> = [];

  constructor(options: FakeConversationStoreOptions = {}) {
    this.idGenerator = options.idGenerator ?? (() => randomUUID());
    this.now = options.now ?? (() => new Date().toISOString());
  }

  async create(): Promise<Conversation> {
    this.createCalls += 1;
    const timestamp = this.now();
    const conversation: Conversation = {
      id: this.idGenerator(),
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    this.conversations.set(conversation.id, { ...conversation });
    this.messages.set(conversation.id, []);

    return { ...conversation };
  }

  async append(
    conversationId: string,
    messages: AppendMessageInput[],
  ): Promise<Message[]> {
    this.appendCalls += 1;
    const conversation = this.conversations.get(conversationId);

    if (!conversation) {
      throw new ConversationNotFoundError(conversationId);
    }

    if (messages.length === 0) {
      return [];
    }

    const timestamp = this.now();
    const existing = this.messages.get(conversationId) ?? [];
    const nextSequence = (existing.at(-1)?.sequence ?? 0) + 1;
    const created = messages.map((input, index): Message => ({
      id: this.idGenerator(),
      conversationId,
      role: input.role,
      content: input.content,
      sequence: nextSequence + index,
      createdAt: timestamp,
    }));

    this.messages.set(conversationId, [...existing, ...created]);
    conversation.updatedAt = timestamp;
    this.appends.push({
      conversationId,
      messages: created.map((message) => ({ ...message })),
    });

    return created.map((message) => ({ ...message }));
  }

  async lastMessages(
    conversationId: string,
    limit: number = HISTORY_WINDOW,
  ): Promise<Message[]> {
    this.lastMessagesCalls += 1;

    if (!Number.isInteger(limit) || limit < 1) {
      throw new InvalidHistoryLimitError(limit);
    }

    if (!this.conversations.has(conversationId)) {
      throw new ConversationNotFoundError(conversationId);
    }

    const all = this.messages.get(conversationId) ?? [];

    return all.slice(-limit).map((message) => ({ ...message }));
  }

  getConversation(id: string): Conversation | undefined {
    const conversation = this.conversations.get(id);
    return conversation ? { ...conversation } : undefined;
  }

  messagesFor(id: string): Message[] {
    return (this.messages.get(id) ?? []).map((message) => ({ ...message }));
  }

  allMessages(): Message[] {
    return [...this.messages.values()]
      .flat()
      .map((message) => ({ ...message }));
  }

  conversationCount(): number {
    return this.conversations.size;
  }
}
