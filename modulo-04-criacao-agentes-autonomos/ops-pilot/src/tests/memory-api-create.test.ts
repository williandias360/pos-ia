import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createApp } from "../http/server.js";
import { SqliteMemoryStore } from "../memory/sqlite-memory-store.js";
import { FakeConversationStore } from "./helpers/conversation-store.js";
import { createAgentLikeFakeRegistry, startTestServer, type TestServer } from "./helpers/http-chat.js";
import { getMemories, postMemory } from "./helpers/http-memories.js";
import {
  FakeEmbeddingProvider,
  FakeMemoryStore,
  axisEmbedding,
} from "./helpers/memory-store.js";

async function withServer<T>(
  store: FakeMemoryStore,
  run: (server: TestServer) => Promise<T>,
): Promise<T> {
  const app = createApp({
    registry: createAgentLikeFakeRegistry(),
    conversationStore: new FakeConversationStore(),
    memoryStore: store,
  });
  const server = await startTestServer(app);

  try {
    return await run(server);
  } finally {
    await server.close();
  }
}

test("POST /memories creates a memory and returns 201", async () => {
  const store = new FakeMemoryStore();

  await withServer(store, async (server) => {
    const response = await postMemory(server.url, {
      userId: "u-42",
      fact: "  Prefere alertas críticos primeiro.  ",
    });

    assert.equal(response.status, 201);
    assert.deepEqual(Object.keys(response.body).sort(), ["created", "memory"]);

    const memory = response.body.memory as Record<string, unknown>;
    assert.equal(response.body.created, true);
    assert.equal(memory.userId, "u-42");
    assert.equal(memory.fact, "Prefere alertas críticos primeiro.");
    assert.equal(typeof memory.id, "string");
    assert.ok(String(memory.id).length > 0);
    assert.match(String(memory.createdAt), /^\d{4}-\d{2}-\d{2}T/);
    assert.deepEqual(store.rememberCalls, [
      { userId: "u-42", fact: "Prefere alertas críticos primeiro." },
    ]);
  });
});

test("POST /memories returns 200 and the existing memory for a duplicate", async () => {
  const store = new FakeMemoryStore();

  await withServer(store, async (server) => {
    const first = await postMemory(server.url, {
      userId: "u-42",
      fact: "Prefere alertas críticos primeiro.",
    });
    const second = await postMemory(server.url, {
      userId: "u-42",
      fact: "Prefere alertas críticos primeiro.",
    });

    assert.equal(first.status, 201);
    assert.equal(second.status, 200);
    assert.equal(second.body.created, false);
    assert.equal(
      (second.body.memory as Record<string, unknown>).id,
      (first.body.memory as Record<string, unknown>).id,
    );
    assert.equal(store.memories.length, 1);
    assert.equal(store.rememberCalls.length, 2);
  });
});

test("POST /memories rejects invalid input with 400 and no write", async () => {
  const store = new FakeMemoryStore();
  const cases: Array<{ payload: unknown; path: string }> = [
    { payload: { fact: "fato" }, path: "userId" },
    { payload: { userId: "   ", fact: "fato" }, path: "userId" },
    { payload: { userId: "u".repeat(201), fact: "fato" }, path: "userId" },
    { payload: { userId: "u-42" }, path: "fact" },
    { payload: { userId: "u-42", fact: "   " }, path: "fact" },
    { payload: { userId: "u-42", fact: "a\nb" }, path: "fact" },
    { payload: { userId: "u-42", fact: "a".repeat(501) }, path: "fact" },
    { payload: { userId: "u-42", fact: 42 }, path: "fact" },
  ];

  await withServer(store, async (server) => {
    for (const item of cases) {
      const response = await postMemory(server.url, item.payload);
      const issues = response.body.issues as Array<{ path: string }>;

      assert.equal(response.status, 400, JSON.stringify(item.payload));
      assert.equal(response.body.code, "INVALID_BODY");
      assert.ok(issues.some((issue) => issue.path === item.path));
    }
  });

  assert.equal(store.rememberCalls.length, 0);
  assert.equal(store.memories.length, 0);
});

test("POST /memories rejects secrets with 422 without echoing content", async () => {
  const store = new FakeMemoryStore();
  const secret = "Minha senha é hunter2";

  await withServer(store, async (server) => {
    const response = await postMemory(server.url, {
      userId: "u-42",
      fact: secret,
    });
    const serialized = JSON.stringify(response.body);

    assert.equal(response.status, 422);
    assert.equal(response.body.code, "SENSITIVE_MEMORY_FACT");
    assert.equal(response.body.message, "O fato informado não pode ser armazenado.");
    assert.equal(serialized.includes(secret), false);
    assert.equal(serialized.includes("hunter2"), false);
  });

  assert.equal(store.rememberCalls.length, 0);
  assert.equal(store.memories.length, 0);
});

test("POST /memories returns a generic 500 on store failure", async () => {
  const store = new FakeMemoryStore({
    rememberFailure: new Error("SQL interno e segredo"),
  });

  await withServer(store, async (server) => {
    const response = await postMemory(server.url, {
      userId: "u-42",
      fact: "fato válido",
    });
    const serialized = JSON.stringify(response.body);

    assert.equal(response.status, 500);
    assert.deepEqual(response.body, {
      code: "INTERNAL_ERROR",
      message: "Erro interno ao processar a requisição.",
    });
    assert.equal(serialized.includes("fato válido"), false);
    assert.equal(serialized.includes("u-42"), false);
    assert.equal(serialized.includes("SQL interno"), false);
  });
});

test("a created memory is visible to a later list and recall", async () => {
  const store = new FakeMemoryStore();

  await withServer(store, async (server) => {
    const created = await postMemory(server.url, {
      userId: "u-42",
      fact: "Trabalha no time de checkout.",
    });
    const listed = await getMemories(server.url, { userId: "u-42" });
    const recalled = await store.recall("u-42", "alertas");

    assert.equal(created.status, 201);
    assert.equal(listed.status, 200);
    assert.equal((listed.body.memories as unknown[]).length, 1);
    assert.equal(recalled.length, 1);
    assert.equal(recalled[0]?.memory.fact, "Trabalha no time de checkout.");
  });
});

test("POST /memories integrates with the real SQLite store", async () => {
  const store = new SqliteMemoryStore({
    connection: new DatabaseSync(":memory:"),
    embeddings: new FakeEmbeddingProvider(() => axisEmbedding(0)),
  });
  const app = createApp({
    registry: createAgentLikeFakeRegistry(),
    conversationStore: new FakeConversationStore(),
    memoryStore: store,
  });
  const server = await startTestServer(app);

  try {
    const created = await postMemory(server.url, {
      userId: "u-42",
      fact: "Trabalha no time de checkout.",
    });
    const listed = await getMemories(server.url, { userId: "u-42" });
    const recalled = await store.recall("u-42", "checkout");

    assert.equal(created.status, 201);
    assert.equal((listed.body.memories as unknown[]).length, 1);
    assert.equal(recalled.length, 1);
    assert.equal(recalled[0]?.memory.fact, "Trabalha no time de checkout.");
  } finally {
    await server.close();
    store.close();
  }
});
