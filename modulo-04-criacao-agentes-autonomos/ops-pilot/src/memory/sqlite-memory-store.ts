import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { DomainError, PersistenceError } from "../agents/errors.js";
import { resolveSqlitePath } from "../store/sqlite-ops-store.js";
import type { EmbeddingProvider } from "./embeddings.js";
import { InvalidMemoryError } from "./errors.js";
import { factsMatch, normalizeFactForComparison } from "./fact.js";
import {
  MAX_MEMORY_LIST_LIMIT,
  type ForgetByFactResult,
  type Memory,
  type MemoryStore,
  type RecalledMemory,
  type RememberResult,
} from "./memory-store.js";
import {
  assertEmbedding,
  deserializeEmbedding,
  findMostSimilar,
  isDuplicateScore,
  rankMemories,
  serializeEmbedding,
  type EmbeddingEntry,
} from "./vector.js";

const SCHEMA_STATEMENTS = `
  CREATE TABLE IF NOT EXISTS memories (
    id         TEXT PRIMARY KEY NOT NULL,
    user_id    TEXT NOT NULL CHECK (length(trim(user_id)) > 0),
    fact       TEXT NOT NULL CHECK (length(trim(fact)) > 0),
    embedding  BLOB NOT NULL CHECK (length(embedding) = 1536),
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_memories_user_created
    ON memories(user_id, created_at);
`;

interface MemoryRow {
  id: string;
  user_id: string;
  fact: string;
  embedding: Uint8Array;
  created_at: string;
}

interface MemoryListRow {
  id: string;
  user_id: string;
  fact: string;
  created_at: string;
}

export interface SqliteMemoryStoreOptions {
  path?: string;
  connection?: DatabaseSync;
  embeddings: EmbeddingProvider;
  idGenerator?: () => string;
  now?: () => string;
}

function normalizeRequired(value: string, label: string): string {
  if (typeof value !== "string") {
    throw new InvalidMemoryError(`${label} deve ser texto.`);
  }

  const normalized = value.trim();

  if (normalized.length === 0) {
    throw new InvalidMemoryError(`${label} não pode ser vazio.`);
  }

  return normalized;
}

function toMemory(row: MemoryRow): Memory {
  return {
    id: row.id,
    userId: row.user_id,
    fact: row.fact,
    createdAt: row.created_at,
  };
}

export class SqliteMemoryStore implements MemoryStore {
  private readonly db: DatabaseSync;
  private readonly embeddings: EmbeddingProvider;
  private readonly idGenerator: () => string;
  private readonly now: () => string;

  constructor(options: SqliteMemoryStoreOptions) {
    const path = resolveSqlitePath(options.path);

    if (path !== ":memory:") {
      mkdirSync(dirname(path), { recursive: true });
    }

    this.db = options.connection ?? new DatabaseSync(path);
    this.embeddings = options.embeddings;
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

  async remember(userId: string, fact: string): Promise<RememberResult> {
    return this.guard(async () => {
      const safeUserId = normalizeRequired(userId, "userId");
      const safeFact = normalizeRequired(fact, "fact");
      const embedding = await this.embeddings.embed(safeFact);
      assertEmbedding(embedding);
      const serialized = serializeEmbedding(embedding);

      return this.transaction((): RememberResult => {
        const entries = this.loadEntries(safeUserId);
        const duplicate = findMostSimilar(entries, embedding);

        if (duplicate && isDuplicateScore(duplicate.score)) {
          return { memory: duplicate.entry.memory, created: false };
        }

        const memory: Memory = {
          id: this.idGenerator(),
          userId: safeUserId,
          fact: safeFact,
          createdAt: this.now(),
        };

        this.db
          .prepare(
            `INSERT INTO memories (id, user_id, fact, embedding, created_at)
             VALUES (?, ?, ?, ?, ?)`,
          )
          .run(memory.id, memory.userId, memory.fact, serialized, memory.createdAt);

        return { memory, created: true };
      });
    });
  }

  async recall(userId: string, query: string): Promise<RecalledMemory[]> {
    return this.guard(async () => {
      const safeUserId = normalizeRequired(userId, "userId");
      const safeQuery = normalizeRequired(query, "query");

      if (!this.hasMemories(safeUserId)) {
        return [];
      }

      const embedding = await this.embeddings.embed(safeQuery);
      assertEmbedding(embedding);

      return rankMemories(this.loadEntries(safeUserId), embedding);
    });
  }

  async forget(userId: string, memoryId: string): Promise<boolean> {
    return this.guard(() => {
      const safeUserId = normalizeRequired(userId, "userId");
      const safeMemoryId = normalizeRequired(memoryId, "memoryId");

      const result = this.db
        .prepare("DELETE FROM memories WHERE id = ? AND user_id = ?")
        .run(safeMemoryId, safeUserId);

      return Number(result.changes) > 0;
    });
  }

  async list(userId: string, limit: number): Promise<Memory[]> {
    return this.guard(() => {
      const safeUserId = normalizeRequired(userId, "userId");

      if (
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > MAX_MEMORY_LIST_LIMIT
      ) {
        throw new InvalidMemoryError(
          `limit deve ser um inteiro entre 1 e ${MAX_MEMORY_LIST_LIMIT}.`,
        );
      }

      const rows = this.db
        .prepare(
          `SELECT id, user_id, fact, created_at
           FROM memories
           WHERE user_id = ?
           ORDER BY created_at DESC, id ASC
           LIMIT ?`,
        )
        .all(safeUserId, limit) as unknown as MemoryListRow[];

      return rows.map((row) => ({
        id: row.id,
        userId: row.user_id,
        fact: row.fact,
        createdAt: row.created_at,
      }));
    });
  }

  async forgetByFact(userId: string, fact: string): Promise<ForgetByFactResult> {
    return this.guard(() => {
      const safeUserId = normalizeRequired(userId, "userId");
      const safeFact = normalizeRequired(fact, "fact");

      if (normalizeFactForComparison(safeFact).length === 0) {
        return { removed: false, removedCount: 0 };
      }

      return this.transaction((): ForgetByFactResult => {
        const rows = this.db
          .prepare("SELECT id, fact FROM memories WHERE user_id = ?")
          .all(safeUserId) as unknown as Array<{ id: string; fact: string }>;
        const matches = rows.filter((row) => factsMatch(row.fact, safeFact));
        const remove = this.db.prepare(
          "DELETE FROM memories WHERE id = ? AND user_id = ?",
        );

        for (const row of matches) {
          remove.run(row.id, safeUserId);
        }

        return { removed: matches.length > 0, removedCount: matches.length };
      });
    });
  }

  private hasMemories(userId: string): boolean {
    const row = this.db
      .prepare("SELECT 1 AS found FROM memories WHERE user_id = ? LIMIT 1")
      .get(userId) as { found?: number } | undefined;

    return Boolean(row);
  }

  private loadEntries(userId: string): EmbeddingEntry[] {
    const rows = this.db
      .prepare(
        `SELECT id, user_id, fact, embedding, created_at
         FROM memories
         WHERE user_id = ?`,
      )
      .all(userId) as unknown as MemoryRow[];

    return rows.map((row) => ({
      memory: toMemory(row),
      embedding: deserializeEmbedding(row.embedding),
    }));
  }

  private transaction<T>(operation: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");

    try {
      const result = operation();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      try {
        this.db.exec("ROLLBACK");
      } catch {
        // Preserve the original failure.
      }

      throw error;
    }
  }

  private async guard<T>(operation: () => Promise<T> | T): Promise<T> {
    try {
      return await operation();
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
