import { randomUUID } from "node:crypto";
import type { EmbeddingProvider } from "../../memory/embeddings.js";
import { InvalidMemoryError } from "../../memory/errors.js";
import { factsMatch } from "../../memory/fact.js";
import {
  EMBEDDING_DIMENSIONS,
  MAX_MEMORY_LIST_LIMIT,
  RECALL_LIMIT,
  type ForgetByFactResult,
  type Memory,
  type MemoryStore,
  type RecalledMemory,
  type RememberResult,
} from "../../memory/memory-store.js";

/** Builds a 384-dimension vector from sparse components. */
export function buildEmbedding(components: Record<number, number>): Float32Array {
  const vector = new Float32Array(EMBEDDING_DIMENSIONS);

  for (const [index, value] of Object.entries(components)) {
    vector[Number(index)] = value;
  }

  return vector;
}

/** Unit vector along a single axis; axis 0 is the default query direction. */
export function axisEmbedding(axis = 0): Float32Array {
  return buildEmbedding({ [axis]: 1 });
}

/**
 * Vector with an exact dot product of `score` against axis 0. The remainder of
 * the norm lives on another axis, so unrelated vectors stay far apart.
 */
export function embeddingAtScore(score: number, axis = 1): Float32Array {
  return buildEmbedding({
    0: score,
    [axis]: Math.sqrt(1 - score * score),
  });
}

export class FakeEmbeddingProvider implements EmbeddingProvider {
  readonly dimensions = EMBEDDING_DIMENSIONS;
  readonly calls: string[] = [];
  private readonly resolver: (text: string) => Float32Array;

  constructor(resolver?: (text: string) => Float32Array) {
    this.resolver = resolver ?? (() => axisEmbedding(2));
  }

  async embed(text: string): Promise<Float32Array> {
    this.calls.push(text);
    return this.resolver(text);
  }
}

export interface FakeMemoryStoreOptions {
  facts?: Record<string, string[]>;
  idGenerator?: () => string;
  now?: () => string;
  recallFailure?: Error;
  recallHandler?: (userId: string, query: string) => RecalledMemory[];
  recallLimit?: number;
  rememberFailure?: Error;
  forgetByFactFailure?: Error;
  forgetFailure?: Error;
  listFailure?: Error;
}

export class FakeMemoryStore implements MemoryStore {
  readonly memories: Memory[] = [];
  readonly rememberCalls: Array<{ userId: string; fact: string }> = [];
  readonly recallCalls: Array<{ userId: string; query: string }> = [];
  readonly forgetCalls: Array<{ userId: string; memoryId: string }> = [];
  readonly forgetByFactCalls: Array<{ userId: string; fact: string }> = [];
  readonly listCalls: Array<{ userId: string; limit: number }> = [];

  recallFailure?: Error;
  recallHandler?: (userId: string, query: string) => RecalledMemory[];
  rememberFailure?: Error;
  forgetByFactFailure?: Error;
  forgetFailure?: Error;
  listFailure?: Error;

  private readonly idGenerator: () => string;
  private readonly now: () => string;
  private readonly recallLimit: number;

  constructor(options: FakeMemoryStoreOptions = {}) {
    this.idGenerator = options.idGenerator ?? (() => randomUUID());
    this.now = options.now ?? (() => new Date().toISOString());
    this.recallLimit = options.recallLimit ?? RECALL_LIMIT;
    this.recallFailure = options.recallFailure;
    this.recallHandler = options.recallHandler;
    this.rememberFailure = options.rememberFailure;
    this.forgetByFactFailure = options.forgetByFactFailure;
    this.forgetFailure = options.forgetFailure;
    this.listFailure = options.listFailure;

    for (const [userId, facts] of Object.entries(options.facts ?? {})) {
      for (const fact of facts) {
        this.memories.push({
          id: this.idGenerator(),
          userId,
          fact,
          createdAt: this.now(),
        });
      }
    }
  }

  async remember(userId: string, fact: string): Promise<RememberResult> {
    this.rememberCalls.push({ userId, fact });

    if (this.rememberFailure) {
      throw this.rememberFailure;
    }

    const existing = this.memories.find(
      (memory) => memory.userId === userId && factsMatch(memory.fact, fact),
    );

    if (existing) {
      return { memory: { ...existing }, created: false };
    }

    const memory: Memory = {
      id: this.idGenerator(),
      userId,
      fact,
      createdAt: this.now(),
    };

    this.memories.push(memory);

    return { memory: { ...memory }, created: true };
  }

  async recall(userId: string, query: string): Promise<RecalledMemory[]> {
    this.recallCalls.push({ userId, query });

    if (this.recallFailure) {
      throw this.recallFailure;
    }

    if (this.recallHandler) {
      return this.recallHandler(userId, query);
    }

    return this.memories
      .filter((memory) => memory.userId === userId)
      .slice(0, this.recallLimit)
      .map((memory) => ({ memory: { ...memory }, score: 1 }));
  }

  async list(userId: string, limit: number): Promise<Memory[]> {
    this.listCalls.push({ userId, limit });

    if (this.listFailure) {
      throw this.listFailure;
    }

    if (typeof userId !== "string" || userId.trim().length === 0) {
      throw new InvalidMemoryError("userId não pode ser vazio.");
    }

    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_MEMORY_LIST_LIMIT) {
      throw new InvalidMemoryError(
        `limit deve ser um inteiro entre 1 e ${MAX_MEMORY_LIST_LIMIT}.`,
      );
    }

    return this.memories
      .filter((memory) => memory.userId === userId)
      .slice()
      .sort(
        (a, b) =>
          b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id),
      )
      .slice(0, limit)
      .map((memory) => ({ ...memory }));
  }

  async forget(userId: string, memoryId: string): Promise<boolean> {
    this.forgetCalls.push({ userId, memoryId });

    if (this.forgetFailure) {
      throw this.forgetFailure;
    }

    const index = this.memories.findIndex(
      (memory) => memory.id === memoryId && memory.userId === userId,
    );

    if (index < 0) {
      return false;
    }

    this.memories.splice(index, 1);
    return true;
  }

  async forgetByFact(userId: string, fact: string): Promise<ForgetByFactResult> {
    this.forgetByFactCalls.push({ userId, fact });

    if (this.forgetByFactFailure) {
      throw this.forgetByFactFailure;
    }

    let removedCount = 0;

    for (let index = this.memories.length - 1; index >= 0; index -= 1) {
      const memory = this.memories[index]!;

      if (memory.userId === userId && factsMatch(memory.fact, fact)) {
        this.memories.splice(index, 1);
        removedCount += 1;
      }
    }

    return { removed: removedCount > 0, removedCount };
  }
}
