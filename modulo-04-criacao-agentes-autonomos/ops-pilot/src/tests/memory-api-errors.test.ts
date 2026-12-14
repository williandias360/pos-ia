import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../http/server.js";
import { FakeConversationStore } from "./helpers/conversation-store.js";
import { createAgentLikeFakeRegistry, startTestServer, type TestServer } from "./helpers/http-chat.js";
import { deleteMemory, getMemories, postMemory } from "./helpers/http-memories.js";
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

function assertNoLeak(body: Record<string, unknown>, values: string[]): void {
  const serialized = JSON.stringify(body);

  for (const value of values) {
    assert.equal(serialized.includes(value), false, `resposta vazou: ${value}`);
  }

  assert.equal(serialized.includes("Error"), false);
  assert.equal(serialized.includes("stack"), false);
}

test("POST /memories maps malformed JSON to 400 INVALID_BODY", async () => {
  const store = new FakeMemoryStore();

  await withServer(store, async (server) => {
    const response = await postMemory(server.url, "{", { raw: true });
    const issues = response.body.issues as Array<{ code: string }>;

    assert.equal(response.status, 400);
    assert.equal(response.body.code, "INVALID_BODY");
    assert.equal(issues[0]?.code, "invalid_json");
  });
});

test("POST /memories maps an oversized payload to 400 INVALID_BODY", async () => {
  const store = new FakeMemoryStore();

  await withServer(store, async (server) => {
    const response = await postMemory(
      server.url,
      JSON.stringify({ userId: "u-42", fact: "a".repeat(200_000) }),
      { raw: true },
    );
    const issues = response.body.issues as Array<{ code: string }>;

    assert.equal(response.status, 400);
    assert.equal(response.body.code, "INVALID_BODY");
    assert.equal(issues[0]?.code, "payload_too_large");
  });
});

test("store failures on all memory routes return a generic 500 without leaks", async () => {
  const store = new FakeMemoryStore({
    rememberFailure: new Error("falha SQL secreta"),
    listFailure: new Error("falha SQL secreta"),
    forgetFailure: new Error("falha SQL secreta"),
  });

  await withServer(store, async (server) => {
    const created = await postMemory(server.url, {
      userId: "user-secreto",
      fact: "fato sensível",
    });
    const listed = await getMemories(server.url, { userId: "user-secreto" });
    const removed = await deleteMemory(server.url, "mem-1", {
      userId: "user-secreto",
    });

    for (const response of [created, listed, removed]) {
      assert.equal(response.status, 500);
      assert.deepEqual(response.body, {
        code: "INTERNAL_ERROR",
        message: "Erro interno ao processar a requisição.",
      });
      assertNoLeak(response.body, [
        "falha SQL",
        "user-secreto",
        "fato sensível",
        "mem-1",
      ]);
    }
  });
});

test("unknown routes return the Express default 404 without touching memory", async () => {
  const store = new FakeMemoryStore();

  await withServer(store, async (server) => {
    const response = await fetch(`${server.url}/memories/extra/segment`);

    assert.equal(response.status, 404);
  });

  assert.equal(store.rememberCalls.length, 0);
  assert.equal(store.listCalls.length, 0);
  assert.equal(store.forgetCalls.length, 0);
});
