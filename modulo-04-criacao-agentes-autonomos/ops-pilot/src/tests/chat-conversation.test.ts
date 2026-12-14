import assert from "node:assert/strict";
import { test } from "node:test";
import type { StrategyRegistry } from "../agents/index.js";
import { createApp } from "../http/server.js";
import {
  createAgentLikeFakeRegistry,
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

test("POST /chat creates a conversation and returns its id", async () => {
  const registry = createAgentLikeFakeRegistry();
  const store = new FakeConversationStore();

  await withServer(registry, store, async (server) => {
    const response = await postChat(server.url, { message: "Liste os alertas." });
    const id = conversationId(response.body);

    assert.equal(response.status, 200);
    assert.ok(store.getConversation(id));
    assert.equal(registry.react.calls[0]?.objective, "Liste os alertas.");
    assert.deepEqual(
      store.messagesFor(id).map((message) => [message.role, message.content]),
      [
        ["user", "Liste os alertas."],
        ["assistant", "resposta react"],
      ],
    );
  });
});

test("POST /chat continues a conversation and includes prior messages in the prompt", async () => {
  const registry = createAgentLikeFakeRegistry();
  const store = new FakeConversationStore();

  await withServer(registry, store, async (server) => {
    const first = await postChat(server.url, { message: "primeira" });
    const id = conversationId(first.body);

    const second = await postChat(server.url, {
      message: "segunda",
      conversationId: id,
    });

    assert.equal(second.status, 200);
    assert.equal(conversationId(second.body), id);
    assert.equal(registry.react.calls.length, 2);
    assert.equal(
      registry.react.calls[1]?.objective,
      [
        "[Histórico recente da conversa]",
        "Usuário: primeira",
        "Assistente: resposta react",
        "",
        "[Pedido atual]",
        "segunda",
      ].join("\n"),
    );
    assert.deepEqual(
      store.messagesFor(id).map((message) => [message.role, message.content]),
      [
        ["user", "primeira"],
        ["assistant", "resposta react"],
        ["user", "segunda"],
        ["assistant", "resposta react"],
      ],
    );
  });
});

test("POST /chat keeps conversations isolated", async () => {
  const registry = createAgentLikeFakeRegistry();
  const store = new FakeConversationStore();

  await withServer(registry, store, async (server) => {
    const first = await postChat(server.url, { message: "alpha" });
    const second = await postChat(server.url, { message: "beta" });
    const firstId = conversationId(first.body);
    const secondId = conversationId(second.body);

    assert.notEqual(firstId, secondId);

    await postChat(server.url, { message: "gamma", conversationId: firstId });

    const objective = registry.react.calls[2]?.objective ?? "";
    assert.match(objective, /Usuário: alpha/);
    assert.doesNotMatch(objective, /beta/);
    assert.equal(store.messagesFor(secondId).length, 2);
  });
});
