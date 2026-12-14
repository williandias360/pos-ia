export const EMBEDDING_DIMENSIONS = 384;
export const EMBEDDING_BYTES = EMBEDDING_DIMENSIONS * 4;
export const DEDUP_THRESHOLD = 0.92;
export const RECALL_LIMIT = 3;
export const RECALL_MIN_SCORE = 0.3;
export const MAX_USER_ID_LENGTH = 200;
export const DEFAULT_MEMORY_LIST_LIMIT = 50;
export const MAX_MEMORY_LIST_LIMIT = 200;

/** A fact remembered about a user. The embedding stays internal to the store. */
export interface Memory {
  id: string;
  userId: string;
  fact: string;
  createdAt: string;
}

export interface RememberResult {
  memory: Memory;
  created: boolean;
}

export interface RecalledMemory {
  memory: Memory;
  score: number;
}

export interface ForgetByFactResult {
  removed: boolean;
  removedCount: number;
}

export interface MemoryStore {
  remember(userId: string, fact: string): Promise<RememberResult>;
  recall(userId: string, query: string): Promise<RecalledMemory[]>;
  forget(userId: string, memoryId: string): Promise<boolean>;
  forgetByFact(userId: string, fact: string): Promise<ForgetByFactResult>;
  list(userId: string, limit: number): Promise<Memory[]>;
}
