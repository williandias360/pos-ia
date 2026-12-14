import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { SqliteMemoryStore } from "../memory/sqlite-memory-store.js";
import {
  FakeEmbeddingProvider,
  axisEmbedding,
  embeddingAtScore,
} from "./helpers/memory-store.js";

const VECTORS: Record<string, Float32Array> = {
  "fato A": axisEmbedding(0),
  "fato B": embeddingAtScore(0.5, 1),
  consulta: axisEmbedding(0),
};

function createStore() {
  const provider = new FakeEmbeddingProvider(
    (text) => VECTORS[text] ?? axisEmbedding(30),
  );
  let counter = 0;

  return new SqliteMemoryStore({
    connection: new DatabaseSync(":memory:"),
    embeddings: provider,
    idGenerator: () => `id-${++counter}`,
    now: () => `2026-01-01T00:00:${String(counter).padStart(2, "0")}.000Z`,
  });
}

test("forget removes only the target fact of the user", async () => {
  const store = createStore();
  const first = await store.remember("user-a", "fato A");
  await store.remember("user-a", "fato B");

  const removed = await store.forget("user-a", first.memory.id);
  const recalled = await store.recall("user-a", "consulta");

  assert.equal(removed, true);
  assert.deepEqual(
    recalled.map((item) => item.memory.fact),
    ["fato B"],
  );
});

test("forget returns false for an unknown memory id", async () => {
  const store = createStore();

  await store.remember("user-a", "fato A");

  assert.equal(await store.forget("user-a", "missing"), false);
});

test("forget never removes a fact that belongs to another user", async () => {
  const store = createStore();
  const created = await store.remember("user-a", "fato A");

  const removed = await store.forget("user-b", created.memory.id);
  const recalled = await store.recall("user-a", "consulta");

  assert.equal(removed, false);
  assert.equal(recalled.length, 1);
  assert.equal(recalled[0]?.memory.id, created.memory.id);
});

test("remember, recall and forget stay isolated between users", async () => {
  const store = createStore();
  const fromA = await store.remember("user-a", "fato A");
  const fromB = await store.remember("user-b", "fato A");

  assert.equal(await store.forget("user-a", fromA.memory.id), true);

  const recalledA = await store.recall("user-a", "consulta");
  const recalledB = await store.recall("user-b", "consulta");

  assert.deepEqual(recalledA, []);
  assert.equal(recalledB.length, 1);
  assert.equal(recalledB[0]?.memory.id, fromB.memory.id);
});

test("forget persists across a file-backed store restart", async () => {
  const directory = mkdtempSync(join(tmpdir(), "opspilot-forget-"));
  const path = join(directory, "opspilot.db");
  const provider = new FakeEmbeddingProvider(
    (text) => VECTORS[text] ?? axisEmbedding(30),
  );
  let counter = 0;
  const options = {
    path,
    embeddings: provider,
    idGenerator: () => `id-${++counter}`,
    now: () => `2026-01-01T00:00:${String(counter).padStart(2, "0")}.000Z`,
  };

  try {
    const first = new SqliteMemoryStore(options);
    await first.remember("user-a", "fato A");
    const second = await first.remember("user-a", "fato B");
    assert.equal(await first.forget("user-a", second.memory.id), true);
    first.close();

    const reopened = new SqliteMemoryStore({ ...options, path });
    const recalled = await reopened.recall("user-a", "consulta");

    assert.deepEqual(
      recalled.map((item) => item.memory.fact),
      ["fato A"],
    );
    reopened.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
