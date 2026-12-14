import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../http/server.js";
import { FakeConversationStore } from "./helpers/conversation-store.js";
import { createAgentLikeFakeRegistry, startTestServer, type TestServer } from "./helpers/http-chat.js";
import { deleteMemory, getMemories } from "./helpers/http-memories.js";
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
      fact: "fato do usuário a",
      createdAt: "2026-01-01T00:00:00.000Z",
    },
    {
      id: "b1",
      userId: "user-b",
      fact: "fato do usuário b",
      createdAt: "2026-01-02T00:00:00.000Z",
    },
  );
}

test("DELETE /memories/:memoryId removes only the matching user's memory", async () => {
  const store = new FakeMemoryStore();
  seed(store);

  await withServer(store, async (server) => {
    const response = await deleteMemory(server.url, "a1", { userId: "user-a" });
    const listed = await getMemories(server.url, { userId: "user-a" });
    const other = await getMemories(server.url, { userId: "user-b" });

    assert.equal(response.status, 200);
    assert.deepEqual(response.body, { removed: true });
    assert.deepEqual(listed.body, { memories: [] });
    assert.equal((other.body.memories as unknown[]).length, 1);
  });
});

test("DELETE /memories/:memoryId returns 404 for unknown and already removed ids", async () => {
  const store = new FakeMemoryStore();
  seed(store);

  await withServer(store, async (server) => {
    const unknown = await deleteMemory(server.url, "missing", { userId: "user-a" });
    const first = await deleteMemory(server.url, "a1", { userId: "user-a" });
    const second = await deleteMemory(server.url, "a1", { userId: "user-a" });

    assert.equal(unknown.status, 404);
    assert.equal(first.status, 200);
    assert.equal(second.status, 404);
    assert.deepEqual(second.body, unknown.body);
    assert.equal(second.body.code, "MEMORY_NOT_FOUND");
    assert.equal(second.body.message, "Memória não encontrada.");
  });
});

test("DELETE /memories/:memoryId returns the same 404 for a cross-user id", async () => {
  const store = new FakeMemoryStore();
  seed(store);

  await withServer(store, async (server) => {
    const unknown = await deleteMemory(server.url, "missing", { userId: "user-a" });
    const crossUser = await deleteMemory(server.url, "b1", { userId: "user-a" });
    const other = await getMemories(server.url, { userId: "user-b" });

    assert.equal(crossUser.status, 404);
    assert.deepEqual(crossUser.body, unknown.body);
    assert.equal((other.body.memories as unknown[]).length, 1);
  });
});

test("DELETE /memories/:memoryId rejects invalid ids and users with 400", async () => {
  const store = new FakeMemoryStore();
  seed(store);
  const cases = [
    { memoryId: "", userId: "user-a" },
    { memoryId: "   ", userId: "user-a" },
    { memoryId: "m".repeat(201), userId: "user-a" },
    { memoryId: "a1", userId: "" },
    { memoryId: "a1", userId: "   " },
    { memoryId: "a1", userId: "u".repeat(201) },
  ];

  await withServer(store, async (server) => {
    for (const item of cases) {
      const response = await deleteMemory(server.url, item.memoryId, {
        userId: item.userId,
      });

      assert.equal(response.status, 400, JSON.stringify(item));
      assert.equal(response.body.code, "INVALID_BODY");
    }

    const missingQuery = await fetch(`${server.url}/memories/a1`, {
      method: "DELETE",
    });
    const missingId = await fetch(`${server.url}/memories`, {
      method: "DELETE",
    });

    assert.equal(missingQuery.status, 400);
    assert.equal(missingId.status, 400);
  });

  assert.equal(store.memories.length, 2);
});

test("DELETE /memories/:memoryId returns a generic 500 on store failure", async () => {
  const store = new FakeMemoryStore({
    forgetFailure: new Error("falha com SQL e user-a"),
  });

  await withServer(store, async (server) => {
    const response = await deleteMemory(server.url, "a1", { userId: "user-a" });
    const serialized = JSON.stringify(response.body);

    assert.equal(response.status, 500);
    assert.deepEqual(response.body, {
      code: "INTERNAL_ERROR",
      message: "Erro interno ao processar a requisição.",
    });
    assert.equal(serialized.includes("SQL"), false);
    assert.equal(serialized.includes("user-a"), false);
  });
});
