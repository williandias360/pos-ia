import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { InvalidMemoryError } from "../memory/errors.js";
import { SqliteMemoryStore } from "../memory/sqlite-memory-store.js";
import { dotProduct } from "../memory/vector.js";
import {
  FakeEmbeddingProvider,
  axisEmbedding,
  embeddingAtScore,
} from "./helpers/memory-store.js";

function createStore(vectors: Record<string, Float32Array>) {
  const provider = new FakeEmbeddingProvider(
    (text) => vectors[text] ?? axisEmbedding(300),
  );
  const db = new DatabaseSync(":memory:");
  let counter = 0;

  const store = new SqliteMemoryStore({
    connection: db,
    embeddings: provider,
    idGenerator: () => `id-${++counter}`,
    now: () => `2026-01-01T00:00:${String(counter).padStart(2, "0")}.000Z`,
  });

  return { store, provider, db };
}

function countRows(db: DatabaseSync): number {
  const row = db.prepare("SELECT COUNT(*) AS total FROM memories").get() as {
    total: number;
  };

  return row.total;
}

test("remember creates a new fact and reports created", async () => {
  const { store } = createStore({ fato: axisEmbedding(0) });

  const result = await store.remember("user-a", "fato");

  assert.equal(result.created, true);
  assert.equal(result.memory.fact, "fato");
  assert.equal(result.memory.userId, "user-a");
  assert.match(result.memory.createdAt, /^\d{4}-\d{2}-\d{2}T/);
});

test("remember deduplicates a fact above 0.92 and returns the existing row", async () => {
  const { store, db } = createStore({
    "fato original": axisEmbedding(0),
    "fato paráfrase": embeddingAtScore(0.95, 1),
    "outro fato": embeddingAtScore(0.4, 2),
  });

  const first = await store.remember("user-a", "fato original");
  const second = await store.remember("user-a", "fato paráfrase");

  assert.equal(first.created, true);
  assert.equal(second.created, false);
  assert.equal(second.memory.id, first.memory.id);
  assert.equal(second.memory.fact, "fato original");
  assert.equal(countRows(db), 1);
});

test("remember returns the most similar existing fact when several are above the threshold", async () => {
  const { store, db } = createStore({
    "fato 93": embeddingAtScore(0.93, 1),
    "fato 96": embeddingAtScore(0.96, 2),
    "fato novo": embeddingAtScore(0.96, 2),
  });

  await store.remember("user-a", "fato 93");
  const best = await store.remember("user-a", "fato 96");
  const duplicate = await store.remember("user-a", "fato novo");

  assert.equal(duplicate.created, false);
  assert.equal(duplicate.memory.id, best.memory.id);
  assert.equal(countRows(db), 2);
});

test("remember treats similarity at or below 0.92 as a new fact", async () => {
  const vectors = {
    "fato de referência": axisEmbedding(0),
    "fato no limite": embeddingAtScore(0.919, 1),
  };
  const { store, db } = createStore(vectors);
  const score = dotProduct(vectors["fato de referência"]!, vectors["fato no limite"]!);

  assert.ok(score <= 0.92, `score calculado deveria ser <= 0.92, foi ${score}`);

  const first = await store.remember("user-a", "fato de referência");
  const second = await store.remember("user-a", "fato no limite");

  assert.equal(first.created, true);
  assert.equal(second.created, true);
  assert.notEqual(second.memory.id, first.memory.id);
  assert.equal(countRows(db), 2);
});

test("remember scopes deduplication per user", async () => {
  const { store, db } = createStore({ "fato compartilhado": axisEmbedding(0) });

  const first = await store.remember("user-a", "fato compartilhado");
  const second = await store.remember("user-b", "fato compartilhado");

  assert.equal(first.created, true);
  assert.equal(second.created, true);
  assert.notEqual(first.memory.id, second.memory.id);
  assert.equal(countRows(db), 2);
});

test("concurrent remember calls for the same fact create a single row", async () => {
  const { store, db } = createStore({ "fato concorrente": axisEmbedding(0) });

  const results = await Promise.all([
    store.remember("user-a", "fato concorrente"),
    store.remember("user-a", "fato concorrente"),
  ]);

  assert.equal(results.filter((result) => result.created).length, 1);
  assert.equal(results.filter((result) => !result.created).length, 1);
  assert.equal(countRows(db), 1);
});

test("remember trims user and fact before storing and comparing", async () => {
  const { store, provider } = createStore({ "fato limpo": axisEmbedding(0) });

  const result = await store.remember("  user-a  ", "  fato limpo  ");

  assert.equal(result.memory.userId, "user-a");
  assert.equal(result.memory.fact, "fato limpo");
  assert.equal(provider.calls[0], "fato limpo");
});

test("remember rejects empty user or fact", async () => {
  const { store } = createStore({});

  await assert.rejects(store.remember("   ", "fato"), InvalidMemoryError);
  await assert.rejects(store.remember("user-a", "   "), InvalidMemoryError);
});
