import assert from "node:assert/strict";
import { test } from "node:test";
import type { StrategyRegistry } from "../agents/index.js";
import { createApp } from "../http/server.js";
import {
  createAgentLikeFakeRegistry,
  createFakeStrategy,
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
): Promise<T> {
  const app = createApp({
    registry,
    conversationStore: store,
    memoryStore: new FakeMemoryStore(),
  });
  const server = await startTestServer(app);

  try {
    return await run(server);
  } finally {
    await server.close();
  }
}

function conversationId(body: Record<string, unknown>): string {
  const value = body.conversationId;
  assert.equal(typeof value, "string", "conversationId deve ser texto");
  return value as string;
}

function metrics(body: Record<string, unknown>): Record<string, unknown> {
  const value = body.metrics;
  assert.ok(value && typeof value === "object", "metrics deve ser um objeto");
  return value as Record<string, unknown>;
}

async function seedTurns(
  store: FakeConversationStore,
  turns: number,
): Promise<string> {
  const conversation = await store.create();

  for (let turn = 1; turn <= turns; turn += 1) {
    await store.append(conversation.id, [
      { role: "user", content: `m${turn * 2 - 1}` },
      { role: "assistant", content: `m${turn * 2}` },
    ]);
  }

  return conversation.id;
}

test("a new conversation reports zero history messages", async () => {
  const registry = createAgentLikeFakeRegistry();
  const store = new FakeConversationStore();

  await withServer(registry, store, async (server) => {
    const response = await postChat(server.url, { message: "primeira" });

    assert.equal(response.status, 200);
    assert.equal(metrics(response.body).historyMessages, 0);
    assert.equal(registry.react.calls[0]?.objective, "primeira");
  });
});

test("a conversation with one prior turn reports two history messages", async () => {
  const registry = createAgentLikeFakeRegistry();
  const store = new FakeConversationStore();
  const id = await seedTurns(store, 1);

  await withServer(registry, store, async (server) => {
    const response = await postChat(server.url, { message: "atual", conversationId: id });

    assert.equal(response.status, 200);
    assert.equal(metrics(response.body).historyMessages, 2);
    assert.match(String(registry.react.calls[0]?.objective), /Usuário: m1/);
    assert.match(String(registry.react.calls[0]?.objective), /Assistente: m2/);
  });
});

test("exactly eight prior messages all enter the prompt", async () => {
  const registry = createAgentLikeFakeRegistry();
  const store = new FakeConversationStore();
  const id = await seedTurns(store, 6);

  await withServer(registry, store, async (server) => {
    const response = await postChat(server.url, { message: "atual", conversationId: id });
    const objective = String(registry.react.calls[0]?.objective);
    const lines = objective.split("\n");

    assert.equal(metrics(response.body).historyMessages, 8);
    assert.ok(lines.includes("Usuário: m5"));
    assert.ok(lines.includes("Assistente: m12"));
  });
});

test("more than eight prior messages keep only the eight most recent in order", async () => {
  const registry = createAgentLikeFakeRegistry();
  const store = new FakeConversationStore();
  const id = await seedTurns(store, 7);

  await withServer(registry, store, async (server) => {
    const response = await postChat(server.url, { message: "atual", conversationId: id });
    const objective = String(registry.react.calls[0]?.objective);
    const lines = objective.split("\n");

    assert.equal(metrics(response.body).historyMessages, 8);
    assert.ok(!lines.includes("Usuário: m1"));
    assert.ok(!lines.includes("Assistente: m2"));
    assert.ok(lines.includes("Usuário: m7"));
    assert.ok(lines.includes("Assistente: m14"));
    assert.ok(objective.indexOf("Usuário: m7") < objective.indexOf("Assistente: m14"));
  });
});

test("historyMessages is counted once with reflection enabled", async () => {
  const registry = createAgentLikeFakeRegistry();
  const store = new FakeConversationStore();
  const id = await seedTurns(store, 2);

  await withServer(registry, store, async (server) => {
    const response = await postChat(server.url, {
      message: "atual",
      conversationId: id,
      reflect: true,
    });

    assert.equal(response.status, 200);
    assert.deepEqual(metrics(response.body), {
      llmCalls: 2,
      latencyMs: 1,
      modelUsed: null,
      historyMessages: 4,
      promptTokens: null,
      contextBreakdown: {
        system: 0,
        history: 4,
        memories: 0,
        request: 2,
        total: 6,
      },
    });
    assert.equal(registry.react.calls.length, 0);
    assert.equal(registry.reflectedReact.calls.length, 1);
  });
});

test("custom limits still read the most recent window", async () => {
  const registry = createAgentLikeFakeRegistry();
  const store = new FakeConversationStore();
  const id = await seedTurns(store, 3);

  assert.deepEqual(
    (await store.lastMessages(id, 2)).map((message) => message.content),
    ["m5", "m6"],
  );
});

test("a strategy answer does not alter the injected history count", async () => {
  const registry = new FakeRegistry({
    react: createFakeStrategy("react", {
      answerFor: (input) => `eco de ${input.objective.length} caracteres`,
    }),
  });
  const store = new FakeConversationStore();
  const id = await seedTurns(store, 1);

  await withServer(registry, store, async (server) => {
    const response = await postChat(server.url, { message: "atual", conversationId: id });

    assert.equal(metrics(response.body).historyMessages, 2);
    assert.match(String(response.body.answer), /^eco de \d+ caracteres$/);
  });
});
