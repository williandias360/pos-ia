import assert from "node:assert/strict";
import { test } from "node:test";
import { MemoryIntegrityError } from "../memory/errors.js";
import { EMBEDDING_BYTES, type Memory } from "../memory/memory-store.js";
import {
  deserializeEmbedding,
  dotProduct,
  findMostSimilar,
  isDuplicateScore,
  rankMemories,
  serializeEmbedding,
} from "../memory/vector.js";
import {
  axisEmbedding,
  buildEmbedding,
  embeddingAtScore,
} from "./helpers/memory-store.js";

function memory(id: string, createdAt = "2026-01-01T00:00:00.000Z"): Memory {
  return { id, userId: "u", fact: `fato ${id}`, createdAt };
}

function assertClose(actual: number, expected: number): void {
  assert.ok(
    Math.abs(actual - expected) < 1e-6,
    `esperava ${expected}, recebeu ${actual}`,
  );
}

test("dotProduct computes the scalar product", () => {
  assertClose(dotProduct(buildEmbedding({ 0: 1 }), buildEmbedding({ 0: 0.8, 1: 0.6 })), 0.8);
  assertClose(dotProduct(buildEmbedding({ 0: 1 }), buildEmbedding({ 0: 0.3 })), 0.3);
  assertClose(dotProduct(buildEmbedding({ 0: 1, 1: 2 }), buildEmbedding({ 0: 3, 1: 4 })), 11);
});

test("dotProduct rejects vectors with different dimensions", () => {
  assert.throws(
    () => dotProduct(buildEmbedding({ 0: 1 }), new Float32Array(2)),
    MemoryIntegrityError,
  );
});

test("isDuplicateScore is strictly greater than 0.92", () => {
  assert.equal(isDuplicateScore(0.91), false);
  assert.equal(isDuplicateScore(0.92), false);
  assert.equal(isDuplicateScore(0.9200001), true);
  assert.equal(isDuplicateScore(0.93), true);
});

test("rankMemories keeps the inclusive 0.3 minimum and drops below it", () => {
  const query = axisEmbedding(0);
  const entries = [
    { memory: memory("a"), embedding: embeddingAtScore(0.5, 1) },
    { memory: memory("b"), embedding: embeddingAtScore(0.3, 2) },
    { memory: memory("c"), embedding: embeddingAtScore(0.299, 3) },
  ];

  const ranked = rankMemories(entries, query, 0.3, 10);

  assert.deepEqual(ranked.map((item) => item.memory.id), ["a", "b"]);
  assertClose(ranked[0]!.score, 0.5);
  assertClose(ranked[1]!.score, 0.3);
});

test("rankMemories orders by score descending and limits to three", () => {
  const query = axisEmbedding(0);
  const entries = [0.8, 0.95, 0.85, 0.9].map((score, index) => ({
    memory: memory(`m${index}`),
    embedding: embeddingAtScore(score, index + 1),
  }));

  const ranked = rankMemories(entries, query);

  assert.equal(ranked.length, 3);
  assertClose(ranked[0]!.score, 0.95);
  assertClose(ranked[1]!.score, 0.9);
  assertClose(ranked[2]!.score, 0.85);
});

test("rankMemories breaks ties by createdAt and then id ascending", () => {
  const query = axisEmbedding(0);
  const entries = [
    { memory: memory("b", "2026-01-02T00:00:00.000Z"), embedding: embeddingAtScore(0.5, 1) },
    { memory: memory("a", "2026-01-01T00:00:00.000Z"), embedding: embeddingAtScore(0.5, 2) },
    { memory: memory("c", "2026-01-01T00:00:00.000Z"), embedding: embeddingAtScore(0.5, 3) },
  ];

  const ranked = rankMemories(entries, query, 0.3, 10);

  assert.deepEqual(ranked.map((item) => item.memory.id), ["a", "c", "b"]);
});

test("findMostSimilar returns the highest score or undefined for no entries", () => {
  const query = axisEmbedding(0);
  const entries = [
    { memory: memory("low"), embedding: embeddingAtScore(0.4, 1) },
    { memory: memory("high"), embedding: embeddingAtScore(0.8, 2) },
  ];

  const best = findMostSimilar(entries, query);

  assert.equal(best?.entry.memory.id, "high");
  assertClose(best?.score ?? 0, 0.8);
  assert.equal(findMostSimilar([], query), undefined);
});

test("embedding serialization round-trips at 1536 little-endian bytes", () => {
  const vector = buildEmbedding({ 0: 0.6, 1: 0.8 });
  const blob = serializeEmbedding(vector);

  assert.equal(blob.length, EMBEDDING_BYTES);
  assert.equal(blob.byteLength, 1536);
  assert.deepEqual(Array.from(blob.slice(0, 4)), [154, 153, 25, 63]);

  const restored = deserializeEmbedding(blob);

  assert.equal(restored.length, 384);
  assertClose(restored[0]!, 0.6);
  assertClose(restored[1]!, 0.8);
});

test("embedding serialization rejects wrong dimensions and non-finite values", () => {
  assert.throws(() => serializeEmbedding(new Float32Array(10)), MemoryIntegrityError);

  const notFinite = new Float32Array(384);
  notFinite[10] = Number.NaN;
  assert.throws(() => serializeEmbedding(notFinite), MemoryIntegrityError);

  const infinite = new Float32Array(384);
  infinite[20] = Number.POSITIVE_INFINITY;
  assert.throws(() => serializeEmbedding(infinite), MemoryIntegrityError);
});

test("embedding deserialization rejects wrong sizes and non-finite payloads", () => {
  assert.throws(() => deserializeEmbedding(new Uint8Array(10)), MemoryIntegrityError);

  const blob = serializeEmbedding(buildEmbedding({ 0: 1 }));
  const corrupted = new Uint8Array(blob);
  corrupted[0] = 0x00;
  corrupted[1] = 0x00;
  corrupted[2] = 0xc0;
  corrupted[3] = 0x7f;

  assert.throws(() => deserializeEmbedding(corrupted), MemoryIntegrityError);
});
