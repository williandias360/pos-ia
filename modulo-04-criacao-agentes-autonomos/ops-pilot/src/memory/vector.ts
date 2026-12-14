import { MemoryIntegrityError } from "./errors.js";
import {
  DEDUP_THRESHOLD,
  EMBEDDING_BYTES,
  EMBEDDING_DIMENSIONS,
  RECALL_LIMIT,
  RECALL_MIN_SCORE,
  type Memory,
  type RecalledMemory,
} from "./memory-store.js";

export interface EmbeddingEntry {
  memory: Memory;
  embedding: Float32Array;
}

/** Pure dot product. Both vectors must have the same length. */
export function dotProduct(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) {
    throw new MemoryIntegrityError(
      `Vetores com dimensões diferentes (${a.length} e ${b.length}).`,
    );
  }

  let total = 0;

  for (let index = 0; index < a.length; index += 1) {
    total += a[index]! * b[index]!;
  }

  return total;
}

/** Strictly greater than the threshold means a semantic duplicate. */
export function isDuplicateScore(score: number): boolean {
  return score > DEDUP_THRESHOLD;
}

/** Validates dimension and finiteness before persisting or comparing a vector. */
export function assertEmbedding(vector: Float32Array, label = "embedding"): void {
  if (!(vector instanceof Float32Array) || vector.length !== EMBEDDING_DIMENSIONS) {
    throw new MemoryIntegrityError(
      `${label} deve ter ${EMBEDDING_DIMENSIONS} dimensões.`,
    );
  }

  for (const value of vector) {
    if (!Number.isFinite(value)) {
      throw new MemoryIntegrityError(`${label} contém valores não finitos.`);
    }
  }
}

/** Returns the most similar entry, or undefined when there is no entry. */
export function findMostSimilar(
  entries: ReadonlyArray<EmbeddingEntry>,
  query: Float32Array,
): { entry: EmbeddingEntry; score: number } | undefined {
  let best: { entry: EmbeddingEntry; score: number } | undefined;

  for (const entry of entries) {
    const score = dotProduct(query, entry.embedding);

    if (
      !best ||
      score > best.score ||
      (score === best.score && compareMemories(entry.memory, best.entry.memory) < 0)
    ) {
      best = { entry, score };
    }
  }

  return best;
}

function compareMemories(a: Memory, b: Memory): number {
  if (a.createdAt < b.createdAt) {
    return -1;
  }

  if (a.createdAt > b.createdAt) {
    return 1;
  }

  if (a.id < b.id) {
    return -1;
  }

  if (a.id > b.id) {
    return 1;
  }

  return 0;
}

/**
 * Filters by the inclusive minimum score, orders by score descending and breaks
 * ties by createdAt/id ascending. Always limits the result to `limit`.
 */
export function rankMemories(
  entries: ReadonlyArray<EmbeddingEntry>,
  query: Float32Array,
  minScore: number = RECALL_MIN_SCORE,
  limit: number = RECALL_LIMIT,
): RecalledMemory[] {
  return entries
    .map((entry) => ({ memory: entry.memory, score: dotProduct(query, entry.embedding) }))
    .filter((item) => item.score >= minScore)
    .sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score;
      }

      return compareMemories(a.memory, b.memory);
    })
    .slice(0, limit);
}

/** Serializes a 384-float vector into 1536 little-endian bytes. */
export function serializeEmbedding(vector: Float32Array): Uint8Array {
  assertEmbedding(vector);

  const bytes = new Uint8Array(EMBEDDING_BYTES);
  const view = new DataView(bytes.buffer);

  for (let index = 0; index < vector.length; index += 1) {
    view.setFloat32(index * 4, vector[index]!, true);
  }

  return bytes;
}

/** Rebuilds a vector from a BLOB, rejecting wrong sizes and non-finite values. */
export function deserializeEmbedding(blob: Uint8Array): Float32Array {
  if (!(blob instanceof Uint8Array) || blob.length !== EMBEDDING_BYTES) {
    throw new MemoryIntegrityError(
      `Embedding persistido deve ter ${EMBEDDING_BYTES} bytes.`,
    );
  }

  const copy = new Uint8Array(blob.length);
  copy.set(blob);

  const view = new DataView(copy.buffer);
  const vector = new Float32Array(EMBEDDING_DIMENSIONS);

  for (let index = 0; index < vector.length; index += 1) {
    vector[index] = view.getFloat32(index * 4, true);
  }

  assertEmbedding(vector, "embedding persistido");

  return vector;
}
