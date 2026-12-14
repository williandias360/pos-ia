import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  ConversationNotFoundError,
  DomainError,
  InvalidHistoryLimitError,
  PersistenceError,
} from "../agents/errors.js";
import {
  HISTORY_WINDOW,
  type AppendMessageInput,
  type Conversation,
  type ConversationStore,
  type Message,
  type MessageRole,
} from "./conversation-store.js";
import { resolveSqlitePath } from "./sqlite-ops-store.js";

const SCHEMA_STATEMENTS = `
  CREATE TABLE IF NOT EXISTS conversations (
    id         TEXT PRIMARY KEY NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS messages (
    id              TEXT PRIMARY KEY NOT NULL,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    role            TEXT NOT NULL CHECK (role IN ('user','assistant')),
    content         TEXT NOT NULL CHECK (length(trim(content)) > 0),
    sequence        INTEGER NOT NULL CHECK (sequence > 0),
    created_at      TEXT NOT NULL,
    UNIQUE (conversation_id, sequence)
  );

  CREATE INDEX IF NOT EXISTS idx_messages_conversation_sequence
    ON messages(conversation_id, sequence);
`;

interface ConversationRow {
  id: string;
  created_at: string;
  updated_at: string;
}

interface MessageRow {
  id: string;
  conversation_id: string;
  role: MessageRole;
  content: string;
  sequence: number;
  created_at: string;
}

export interface SqliteConversationStoreOptions {
  path?: string;
  connection?: DatabaseSync;
  idGenerator?: () => string;
  now?: () => string;
}

export function toConversation(row: ConversationRow): Conversation {
  return {
    id: row.id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toMessage(row: MessageRow): Message {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role,
    content: row.content,
    sequence: Number(row.sequence),
    createdAt: row.created_at,
  };
}

function normalizeLimit(limit: number): number {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new InvalidHistoryLimitError(limit);
  }

  return limit;
}

export class SqliteConversationStore implements ConversationStore {
  private readonly db: DatabaseSync;
  private readonly idGenerator: () => string;
  private readonly now: () => string;

  constructor(options: SqliteConversationStoreOptions = {}) {
    const path = resolveSqlitePath(options.path);

    if (path !== ":memory:") {
      mkdirSync(dirname(path), { recursive: true });
    }

    this.db = options.connection ?? new DatabaseSync(path);
    this.idGenerator = options.idGenerator ?? (() => randomUUID());
    this.now = options.now ?? (() => new Date().toISOString());

    try {
      this.db.exec("PRAGMA foreign_keys = ON;");
      this.db.exec(SCHEMA_STATEMENTS);
    } catch (error) {
      throw this.persistenceError(error);
    }
  }

  close(): void {
    this.db.close();
  }

  async create(): Promise<Conversation> {
    return this.guard(() => {
      const timestamp = this.now();
      const conversation: Conversation = {
        id: this.idGenerator(),
        createdAt: timestamp,
        updatedAt: timestamp,
      };

      this.db
        .prepare("INSERT INTO conversations (id, created_at, updated_at) VALUES (?, ?, ?)")
        .run(conversation.id, conversation.createdAt, conversation.updatedAt);

      return conversation;
    });
  }

  async append(
    conversationId: string,
    messages: AppendMessageInput[],
  ): Promise<Message[]> {
    return this.guard(() => {
      this.assertConversationExists(conversationId);

      if (messages.length === 0) {
        return [];
      }

      const timestamp = this.now();
      this.db.exec("BEGIN IMMEDIATE");

      try {
        const row = this.db
          .prepare(
            "SELECT COALESCE(MAX(sequence), 0) + 1 AS next FROM messages WHERE conversation_id = ?",
          )
          .get(conversationId) as { next?: number } | undefined;
        let sequence = Number(row?.next ?? 1);
        const created: Message[] = [];
        const insert = this.db.prepare(
          `INSERT INTO messages
            (id, conversation_id, role, content, sequence, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        );

        for (const input of messages) {
          const message: Message = {
            id: this.idGenerator(),
            conversationId,
            role: input.role,
            content: input.content,
            sequence,
            createdAt: timestamp,
          };

          insert.run(
            message.id,
            message.conversationId,
            message.role,
            message.content,
            message.sequence,
            message.createdAt,
          );
          created.push(message);
          sequence += 1;
        }

        this.db
          .prepare("UPDATE conversations SET updated_at = ? WHERE id = ?")
          .run(timestamp, conversationId);
        this.db.exec("COMMIT");

        return created;
      } catch (error) {
        try {
          this.db.exec("ROLLBACK");
        } catch {
          // Preserve the original failure.
        }
        throw error;
      }
    });
  }

  async lastMessages(
    conversationId: string,
    limit: number = HISTORY_WINDOW,
  ): Promise<Message[]> {
    return this.guard(() => {
      const safeLimit = normalizeLimit(limit);
      this.assertConversationExists(conversationId);

      const rows = this.db
        .prepare(
          `SELECT id, conversation_id, role, content, sequence, created_at
           FROM messages
           WHERE conversation_id = ?
           ORDER BY sequence DESC
           LIMIT ?`,
        )
        .all(conversationId, safeLimit) as unknown as MessageRow[];

      return rows.map(toMessage).reverse();
    });
  }

  private assertConversationExists(conversationId: string): void {
    const row = this.db
      .prepare("SELECT 1 AS found FROM conversations WHERE id = ? LIMIT 1")
      .get(conversationId) as { found?: number } | undefined;

    if (!row) {
      throw new ConversationNotFoundError(conversationId);
    }
  }

  private guard<T>(operation: () => T): T {
    try {
      return operation();
    } catch (error) {
      if (error instanceof DomainError) {
        throw error;
      }

      throw this.persistenceError(error);
    }
  }

  private persistenceError(error: unknown): PersistenceError {
    if (error instanceof PersistenceError) {
      return error;
    }

    return new PersistenceError("Falha ao acessar o banco de dados.", {
      cause: error,
    });
  }
}
