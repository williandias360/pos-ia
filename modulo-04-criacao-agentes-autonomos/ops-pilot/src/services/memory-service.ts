import { normalizeLearnedFact } from "../learning/fact.js";
import { containsSecret } from "../learning/secrets.js";
import {
  InvalidMemoryError,
  MemoryNotFoundError,
  SensitiveMemoryError,
} from "../memory/errors.js";
import {
  DEFAULT_MEMORY_LIST_LIMIT,
  type Memory,
  type MemoryStore,
  type RememberResult,
} from "../memory/memory-store.js";

export interface CreateMemoryInput {
  userId: string;
  fact: string;
}

export interface ListMemoriesQuery {
  userId: string;
  limit?: number;
}

export interface DeleteMemoryQuery {
  memoryId: string;
  userId: string;
}

export interface MemoryService {
  create(input: CreateMemoryInput): Promise<RememberResult>;
  list(query: ListMemoriesQuery): Promise<Memory[]>;
  remove(query: DeleteMemoryQuery): Promise<void>;
}

export interface MemoryServiceDependencies {
  memoryStore: MemoryStore;
}

export function createMemoryService(
  dependencies: MemoryServiceDependencies,
): MemoryService {
  const { memoryStore } = dependencies;

  return {
    async create(input: CreateMemoryInput): Promise<RememberResult> {
      const fact = normalizeLearnedFact(input.fact);

      if (!fact) {
        throw new InvalidMemoryError("O fato informado é inválido.");
      }

      if (containsSecret(fact)) {
        throw new SensitiveMemoryError();
      }

      return memoryStore.remember(input.userId, fact);
    },

    async list(query: ListMemoriesQuery): Promise<Memory[]> {
      return memoryStore.list(
        query.userId,
        query.limit ?? DEFAULT_MEMORY_LIST_LIMIT,
      );
    },

    async remove(query: DeleteMemoryQuery): Promise<void> {
      const removed = await memoryStore.forget(query.userId, query.memoryId);

      if (!removed) {
        throw new MemoryNotFoundError();
      }
    },
  };
}
