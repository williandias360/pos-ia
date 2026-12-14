import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../http/server.js";
import { FakeConversationStore } from "./helpers/conversation-store.js";
import { createAgentLikeFakeRegistry, startTestServer, type TestServer } from "./helpers/http-chat.js";
import { getMemories } from "./helpers/http-memories.js";
import { FakeMemoryStore } from "./helpers/memory-store.js";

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

function seed(store: FakeMemoryStore): void {
  store.memories.push(
    {
      id: "a1",
      userId: "user-a",
      fact: "primeiro",
      createdAt: "2026-01-01T00:00:00.000Z",
    },
    {
      id: "a2",
      userId: "user-a",
      fact: "terceiro",
      createdAt: "2026-01-03T00:00:00.000Z",
    },
    {
      id: "a3",
      userId: "user-a",
      fact: "segundo",
      createdAt: "2026-01-02T00:00:00.000Z",
    },
    {
      id: "b1",
      userId: "user-b",
      fact: "de outro usuário",
      createdAt: "2026-01-04T00:00:00.000Z",
    },
  );
}

test("GET /memories returns only the requested user's memories in order", async () => {
  const store = new FakeMemoryStore();
  seed(store);

  await withServer(store, async (server) => {
    const response = await getMemories(server.url, { userId: "user-a" });
    const memories = response.body.memories as Array<Record<string, unknown>>;

    assert.equal(response.status, 200);
    assert.equal(memories.length, 3);
    assert.deepEqual(
      memories.map((memory) => memory.id),
      ["a2", "a3", "a1"],
    );
    assert.deepEqual(Object.keys(memories[0]!).sort(), [
      "createdAt",
      "fact",
      "id",
      "userId",
    ]);
    assert.ok(memories.every((memory) => memory.userId === "user-a"));
  });
});

test("GET /memories applies limit and returns an empty list for an empty user", async () => {
  const store = new FakeMemoryStore();
  seed(store);

  await withServer(store, async (server) => {
    const limited = await getMemories(server.url, { userId: "user-a", limit: 2 });
    const empty = await getMemories(server.url, { userId: "user-empty" });

    assert.equal((limited.body.memories as unknown[]).length, 2);
    assert.deepEqual(empty.body, { memories: [] });
  });
});

test("GET /memories defaults to 50 and accepts the maximum of 200", async () => {
  const store = new FakeMemoryStore();

  for (let index = 0; index < 60; index += 1) {
    store.memories.push({
      id: `id-${String(index).padStart(2, "0")}`,
      userId: "user-a",
      fact: `fato ${index}`,
      createdAt: "2026-01-01T00:00:00.000Z",
    });
  }

  await withServer(store, async (server) => {
    const defaults = await getMemories(server.url, { userId: "user-a" });
    const maximum = await getMemories(server.url, { userId: "user-a", limit: 200 });

    assert.equal((defaults.body.memories as unknown[]).length, 50);
    assert.equal((maximum.body.memories as unknown[]).length, 60);
  });
});

test("GET /memories rejects invalid query values with 400 and no store access", async () => {
  const store = new FakeMemoryStore();
  const queries = [
    "",
    "userId=",
    "userId=%20%20",
    `userId=${"u".repeat(201)}`,
    "userId=user-a&limit=0",
    "userId=user-a&limit=-1",
    "userId=user-a&limit=1.5",
    "userId=user-a&limit=201",
    "userId=user-a&limit=abc",
    "userId=user-a&limit=1&limit=2",
  ];

  await withServer(store, async (server) => {
    for (const query of queries) {
      const response = await getMemories(server.url, query);

      assert.equal(response.status, 400, query);
      assert.equal(response.body.code, "INVALID_BODY");
    }
  });

  assert.equal(store.listCalls.length, 0);
});

test("GET /memories returns a generic 500 on store failure", async () => {
  const store = new FakeMemoryStore({
    listFailure: new Error("falha interna com SQL"),
    facts: { "user-a": ["fato"] },
  });

  await withServer(store, async (server) => {
    const response = await getMemories(server.url, { userId: "user-a" });
    const serialized = JSON.stringify(response.body);

    assert.equal(response.status, 500);
    assert.deepEqual(response.body, {
      code: "INTERNAL_ERROR",
      message: "Erro interno ao processar a requisição.",
    });
    assert.equal(serialized.includes("falha interna"), false);
    assert.equal(serialized.includes("user-a"), false);
  });
});
