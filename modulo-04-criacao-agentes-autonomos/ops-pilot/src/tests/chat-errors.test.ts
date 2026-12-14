import assert from "node:assert/strict";
import { test } from "node:test";
import { PersistenceError } from "../agents/errors.js";
import type { StrategyRegistry } from "../agents/index.js";
import { createApp } from "../http/server.js";
import type { Message } from "../store/conversation-store.js";
import {
  createAgentLikeFakeRegistry,
  createHangingStrategy,
  createThrowingStrategy,
  FakeRegistry,
  postChat,
  startTestServer,
  type TestServer,
} from "./helpers/http-chat.js";
import { FakeConversationStore } from "./helpers/conversation-store.js";
import { FakeMemoryStore } from "./helpers/memory-store.js";

async function withServer<T>(
  registry: StrategyRegistry,
  store: FakeConversationStore,
  run: (server: TestServer) => Promise<T>,
  timeoutMs?: number,
): Promise<T> {
  const app = createApp({
    registry,
    conversationStore: store,
    memoryStore: new FakeMemoryStore(),
    timeoutMs,
  });
  const server = await startTestServer(app);

  try {
    return await run(server);
  } finally {
    await server.close();
  }
}

function validationIssues(
  body: Record<string, unknown>,
): Array<{ path: string; message: string; code: string }> {
  const issues = body.issues as Array<{ path: string; message: string; code: string }>;
  assert.ok(Array.isArray(issues), "issues deve ser uma lista");
  return issues;
}

class AppendFailingStore extends FakeConversationStore {
  attempts = 0;

  override async append(): Promise<Message[]> {
    this.attempts += 1;
    throw new PersistenceError("falha interna de persistência");
  }
}

test("unknown conversation returns 404 without executing or appending", async () => {
  const registry = createAgentLikeFakeRegistry();
  const store = new FakeConversationStore();

  await withServer(registry, store, async (server) => {
    const response = await postChat(server.url, {
      message: "x",
      conversationId: "missing",
    });

    assert.equal(response.status, 404);
    assert.equal(response.body.code, "CONVERSATION_NOT_FOUND");
    assert.match(String(response.body.message), /missing/);
    assert.equal(registry.react.calls.length, 0);
    assert.equal(store.createCalls, 0);
    assert.equal(store.appendCalls, 0);
  });
});

test("empty conversationId is rejected with 400 before any store access", async () => {
  const registry = createAgentLikeFakeRegistry();
  const store = new FakeConversationStore();

  await withServer(registry, store, async (server) => {
    const response = await postChat(server.url, {
      message: "x",
      conversationId: "   ",
    });

    assert.equal(response.status, 400);
    assert.equal(response.body.code, "INVALID_BODY");
    assert.ok(
      validationIssues(response.body).some((issue) => issue.path === "conversationId"),
    );
    assert.equal(registry.react.calls.length, 0);
    assert.equal(store.createCalls, 0);
    assert.equal(store.appendCalls, 0);
  });
});

test("unknown conversation takes precedence over an unknown strategy", async () => {
  const registry = createAgentLikeFakeRegistry();
  const store = new FakeConversationStore();

  await withServer(registry, store, async (server) => {
    const response = await postChat(server.url, {
      message: "x",
      conversationId: "missing",
      strategy: "bogus",
    });

    assert.equal(response.status, 404);
    assert.equal(response.body.code, "CONVERSATION_NOT_FOUND");
    assert.equal(registry.react.calls.length, 0);
  });
});

test("unknown strategy returns 422 without appending a turn", async () => {
  const registry = createAgentLikeFakeRegistry();
  const store = new FakeConversationStore();

  await withServer(registry, store, async (server) => {
    const response = await postChat(server.url, {
      message: "x",
      strategy: "bogus",
    });

    assert.equal(response.status, 422);
    assert.equal(response.body.code, "UNKNOWN_STRATEGY");
    assert.equal(store.appendCalls, 0);
  });
});

test("strategy failure returns 500 and does not persist the turn", async () => {
  const registry = new FakeRegistry({ react: createThrowingStrategy("throwing") });
  const store = new FakeConversationStore();

  await withServer(registry, store, async (server) => {
    const response = await postChat(server.url, { message: "x" });

    assert.equal(response.status, 500);
    assert.equal(response.body.code, "INTERNAL_ERROR");
    assert.doesNotMatch(JSON.stringify(response.body), /segredo interno/);
    assert.equal(store.appendCalls, 0);
    assert.equal(store.conversationCount(), 1);
    assert.deepEqual(store.allMessages(), []);
  });
});

test("timeout returns 504 and does not persist the turn", async () => {
  const registry = new FakeRegistry({ react: createHangingStrategy("hanging") });
  const store = new FakeConversationStore();

  await withServer(
    registry,
    store,
    async (server) => {
      const response = await postChat(server.url, { message: "x" });

      assert.equal(response.status, 504);
      assert.equal(response.body.code, "CHAT_TIMEOUT");
      assert.equal(store.appendCalls, 0);
      assert.equal(store.conversationCount(), 1);
      assert.deepEqual(store.allMessages(), []);
    },
    25,
  );
});

test("append failure returns 500 without exposing details or a partial turn", async () => {
  const registry = createAgentLikeFakeRegistry();
  const store = new AppendFailingStore();

  await withServer(registry, store, async (server) => {
    const response = await postChat(server.url, { message: "x" });

    assert.equal(response.status, 500);
    assert.equal(response.body.code, "INTERNAL_ERROR");
    assert.doesNotMatch(JSON.stringify(response.body), /falha interna/);
    assert.equal(store.attempts, 1);
    assert.deepEqual(store.allMessages(), []);
  });
});
