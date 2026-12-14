import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { InvalidMemoryError } from "../memory/errors.js";
import { SqliteMemoryStore } from "../memory/sqlite-memory-store.js";
import {
  FakeEmbeddingProvider,
  FakeMemoryStore,
  axisEmbedding,
} from "./helpers/memory-store.js";

function createStore(vectors: Record<string, Float32Array> = {}) {
  const db = new DatabaseSync(":memory:");
  let ids = 0;
  let timestamps = 0;

  const store = new SqliteMemoryStore({
    connection: db,
    embeddings: new FakeEmbeddingProvider(
      (text) => vectors[text] ?? axisEmbedding(300),
    ),
    idGenerator: () => `id-${++ids}`,
    now: () => `2026-01-01T00:00:${String(++timestamps).padStart(2, "0")}.000Z`,
  });

  return { db, store };
}

test("list returns only the requested user's memories in createdAt DESC order", async () => {
  const { store } = createStore({
    primeiro: axisEmbedding(0),
    segundo: axisEmbedding(1),
    "de outro usuário": axisEmbedding(2),
    terceiro: axisEmbedding(3),
  });

  await store.remember("user-a", "primeiro");
  await store.remember("user-a", "segundo");
  await store.remember("user-b", "de outro usuário");
  await store.remember("user-a", "terceiro");

  const memories = await store.list("user-a", 10);

  assert.deepEqual(
    memories.map((memory) => memory.fact),
    ["terceiro", "segundo", "primeiro"],
  );
  assert.ok(memories.every((memory) => memory.userId === "user-a"));
  assert.deepEqual(Object.keys(memories[0]!).sort(), [
    "createdAt",
    "fact",
    "id",
    "userId",
  ]);
});

test("list breaks createdAt ties by id ascending", async () => {
  const db = new DatabaseSync(":memory:");
  const store = new SqliteMemoryStore({
    connection: db,
    embeddings: new FakeEmbeddingProvider((text) =>
      text === "primeiro" ? axisEmbedding(0) : axisEmbedding(1),
    ),
    idGenerator: () => "same-id",
    now: () => "2026-01-01T00:00:00.000Z",
  });

  await store.remember("user-a", "primeiro");
  db.prepare("UPDATE memories SET id = ? WHERE fact = ?").run("id-b", "primeiro");
  await store.remember("user-a", "segundo");
  db.prepare("UPDATE memories SET id = ? WHERE fact = ?").run("id-a", "segundo");

  const memories = await store.list("user-a", 10);

  assert.deepEqual(
    memories.map((memory) => memory.id),
    ["id-a", "id-b"],
  );
});

test("list applies the limit and never selects the embedding column", async () => {
  const { store } = createStore({
    um: axisEmbedding(0),
    dois: axisEmbedding(1),
    três: axisEmbedding(2),
  });

  await store.remember("user-a", "um");
  await store.remember("user-a", "dois");
  await store.remember("user-a", "três");

  const memories = await store.list("user-a", 2);

  assert.equal(memories.length, 2);
  assert.equal("embedding" in memories[0]!, false);
});

test("list returns an empty list for a user without memories", async () => {
  const { store } = createStore();

  assert.deepEqual(await store.list("user-empty", 10), []);
});

test("list rejects invalid user and limit values", async () => {
  const { store } = createStore();

  await assert.rejects(store.list("   ", 10), InvalidMemoryError);
  await assert.rejects(store.list("user-a", 0), InvalidMemoryError);
  await assert.rejects(store.list("user-a", 1.5), InvalidMemoryError);
  await assert.rejects(store.list("user-a", 201), InvalidMemoryError);
});

test("FakeMemoryStore.list filters, orders, limits and records calls", async () => {
  const store = new FakeMemoryStore();
  store.memories.push(
    { id: "b", userId: "user-a", fact: "segundo", createdAt: "2026-01-02T00:00:00.000Z" },
    { id: "a", userId: "user-a", fact: "primeiro", createdAt: "2026-01-01T00:00:00.000Z" },
    { id: "c", userId: "user-b", fact: "outro", createdAt: "2026-01-03T00:00:00.000Z" },
    { id: "d", userId: "user-a", fact: "terceiro", createdAt: "2026-01-02T00:00:00.000Z" },
  );

  const memories = await store.list("user-a", 2);

  assert.deepEqual(
    memories.map((memory) => memory.id),
    ["b", "d"],
  );
  assert.deepEqual(store.listCalls, [{ userId: "user-a", limit: 2 }]);
});

test("FakeMemoryStore.list validates user and limit and propagates failures", async () => {
  const store = new FakeMemoryStore();

  await assert.rejects(store.list("   ", 10), InvalidMemoryError);
  await assert.rejects(store.list("user-a", 0), InvalidMemoryError);

  const failing = new FakeMemoryStore({ listFailure: new Error("falha da lista") });
  await assert.rejects(failing.list("user-a", 10), /falha da lista/);
});
