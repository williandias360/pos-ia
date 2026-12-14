import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { MemoryIntegrityError } from "../memory/errors.js";
import { SqliteMemoryStore } from "../memory/sqlite-memory-store.js";
import { SqliteConversationStore } from "../store/sqlite-conversation-store.js";
import { SqliteOpsStore } from "../store/sqlite-ops-store.js";
import { FakeEmbeddingProvider, axisEmbedding } from "./helpers/memory-store.js";

function createStore(provider = new FakeEmbeddingProvider(() => axisEmbedding(0))) {
  const db = new DatabaseSync(":memory:");
  let counter = 0;

  const store = new SqliteMemoryStore({
    connection: db,
    embeddings: provider,
    idGenerator: () => `id-${++counter}`,
    now: () => `2026-01-01T00:00:0${counter}.000Z`,
  });

  return { db, store };
}

test("creates the memories table with exactly the expected columns", () => {
  const { db } = createStore();

  const rows = db.prepare("PRAGMA table_info(memories)").all() as Array<{ name: string }>;

  assert.deepEqual(
    rows.map((row) => row.name),
    ["id", "user_id", "fact", "embedding", "created_at"],
  );
});

test("DDL is idempotent and preserves existing rows", async () => {
  const provider = new FakeEmbeddingProvider(() => axisEmbedding(0));
  const db = new DatabaseSync(":memory:");
  const first = new SqliteMemoryStore({ connection: db, embeddings: provider });

  await first.remember("user-a", "fato existente");

  const second = new SqliteMemoryStore({ connection: db, embeddings: provider });
  const recalled = await second.recall("user-a", "qualquer consulta");
  const count = db.prepare("SELECT COUNT(*) AS total FROM memories").get() as { total: number };

  assert.equal(count.total, 1);
  assert.equal(recalled.length, 1);
  assert.equal(recalled[0]?.memory.fact, "fato existente");
});

test("remember inserts a row with a 1536-byte BLOB and trimmed values", async () => {
  const provider = new FakeEmbeddingProvider(() => axisEmbedding(0));
  const { db, store } = createStore(provider);

  const result = await store.remember("  user-a  ", "  fato importante  ");
  const row = db
    .prepare(
      `SELECT id, user_id, fact, length(embedding) AS bytes, created_at
       FROM memories WHERE id = ?`,
    )
    .get(result.memory.id) as {
    id: string;
    user_id: string;
    fact: string;
    bytes: number;
    created_at: string;
  };

  assert.equal(result.created, true);
  assert.equal(result.memory.userId, "user-a");
  assert.equal(result.memory.fact, "fato importante");
  assert.equal(row.user_id, "user-a");
  assert.equal(row.fact, "fato importante");
  assert.equal(row.bytes, 1536);
  assert.match(row.created_at, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(provider.calls.length, 1);
  assert.equal(provider.calls[0], "fato importante");
});

test("SQLite CHECK constraints reject empty user_id, fact and wrong BLOB size", () => {
  const { db } = createStore();
  const insert = db.prepare(
    `INSERT INTO memories (id, user_id, fact, embedding, created_at)
     VALUES (?, ?, ?, ?, ?)`,
  );
  const blob = new Uint8Array(1536);

  assert.throws(() => insert.run("id-1", "   ", "fato", blob, "2026-01-01"), /CHECK/);
  assert.throws(() => insert.run("id-2", "user", "   ", blob, "2026-01-01"), /CHECK/);
  assert.throws(
    () => insert.run("id-3", "user", "fato", new Uint8Array(10), "2026-01-01"),
    /CHECK/,
  );
});

test("remember rejects provider vectors with the wrong dimension or non-finite values", async () => {
  const tooShort = new FakeEmbeddingProvider(() => new Float32Array(3));
  const notFinite = new FakeEmbeddingProvider(() => {
    const vector = new Float32Array(384);
    vector[0] = Number.NaN;
    return vector;
  });

  await assert.rejects(
    createStore(tooShort).store.remember("user", "fato"),
    MemoryIntegrityError,
  );
  await assert.rejects(
    createStore(notFinite).store.remember("user", "fato"),
    MemoryIntegrityError,
  );
});

test("memories survive a file-backed store restart", async () => {
  const directory = mkdtempSync(join(tmpdir(), "opspilot-memory-"));
  const path = join(directory, "opspilot.db");
  const provider = new FakeEmbeddingProvider(() => axisEmbedding(0));

  try {
    const first = new SqliteMemoryStore({ path, embeddings: provider });
    const created = await first.remember("user-a", "fato persistente");
    first.close();

    const second = new SqliteMemoryStore({ path, embeddings: provider });
    const recalled = await second.recall("user-a", "consulta");

    assert.equal(recalled.length, 1);
    assert.deepEqual(recalled[0]?.memory, created.memory);
    assert.equal(recalled[0]?.score, 1);
    second.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("memory store coexists with operational and conversation stores", async () => {
  const directory = mkdtempSync(join(tmpdir(), "opspilot-coexist-"));
  const path = join(directory, "opspilot.db");
  const provider = new FakeEmbeddingProvider(() => axisEmbedding(0));

  try {
    const ops = new SqliteOpsStore({ path });
    const conversations = new SqliteConversationStore({ path });
    const memories = new SqliteMemoryStore({ path, embeddings: provider });
    const alerts = await ops.listAlerts();
    const conversation = await conversations.create();
    await conversations.append(conversation.id, [
      { role: "user", content: "olá" },
      { role: "assistant", content: "oi" },
    ]);
    const remembered = await memories.remember("user-a", "fato coexistente");
    ops.close();
    conversations.close();
    memories.close();

    const reopenedOps = new SqliteOpsStore({ path });
    const reopenedConversations = new SqliteConversationStore({ path });
    const reopenedMemories = new SqliteMemoryStore({ path, embeddings: provider });

    assert.equal((await reopenedOps.listAlerts()).length, alerts.length);
    assert.equal((await reopenedConversations.lastMessages(conversation.id)).length, 2);
    const recalled = await reopenedMemories.recall("user-a", "consulta");

    assert.equal(recalled.length, 1);
    assert.equal(recalled[0]?.memory.id, remembered.memory.id);
    reopenedOps.close();
    reopenedConversations.close();
    reopenedMemories.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
