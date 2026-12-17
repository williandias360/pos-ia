import assert from "node:assert/strict";
import { test } from "node:test";
import type { StrategyRegistry } from "../agents/index.js";
import type { ReasoningStrategy } from "../agents/strategy.js";
import { createApp } from "../http/server.js";
import {
  createAgentLikeFakeRegistry,
  postChat,
  startTestServer,
  FakeRegistry,
} from "./helpers/http-chat.js";
import { FakeConversationStore } from "./helpers/conversation-store.js";
import { FakeMemoryStore } from "./helpers/memory-store.js";

async function withServer<T>(
  memoryStore: FakeMemoryStore,
  run: (context: {
    server: Awaited<ReturnType<typeof startTestServer>>;
    registry: StrategyRegistry;
    conversationStore: FakeConversationStore;
  }) => Promise<T>,
  registry: StrategyRegistry = createAgentLikeFakeRegistry(),
  conversationStore = new FakeConversationStore(),
): Promise<T> {
  const app = createApp({ registry, conversationStore, memoryStore });
  const server = await startTestServer(app);

  try {
    return await run({ server, registry, conversationStore });
  } finally {
    await server.close();
  }
}

test("recall failure returns 500 without details, strategy execution or turn append", async () => {
  const memoryStore = new FakeMemoryStore({
    recallFailure: new Error("segredo interno do embedding"),
  });

  await withServer(memoryStore, async ({ server, registry, conversationStore }) => {
    const agentRegistry = registry as ReturnType<typeof createAgentLikeFakeRegistry>;
    const response = await postChat(server.url, {
      message: "x",
      userId: "user-a",
    });

    assert.equal(response.status, 500);
    assert.equal(response.body.code, "INTERNAL_ERROR");
    assert.equal(response.body.message, "Erro interno ao processar a requisição.");
    assert.doesNotMatch(JSON.stringify(response.body), /segredo interno/);
    assert.equal("stack" in response.body, false);
    assert.equal(memoryStore.recallCalls.length, 1);
    assert.equal(agentRegistry.react.calls.length, 0);
    assert.equal(agentRegistry.reflectCalls, 0);
    assert.equal(conversationStore.appendCalls, 0);
  });
});

test("unknown conversation returns 404 before recall", async () => {
  const memoryStore = new FakeMemoryStore({
    recallFailure: new Error("não deveria ser consultado"),
  });

  await withServer(memoryStore, async ({ server }) => {
    const response = await postChat(server.url, {
      message: "x",
      userId: "user-a",
      conversationId: "missing",
    });

    assert.equal(response.status, 404);
    assert.equal(response.body.code, "CONVERSATION_NOT_FOUND");
    assert.equal(memoryStore.recallCalls.length, 0);
  });
});

test("unknown strategy returns 422 before recall", async () => {
  const memoryStore = new FakeMemoryStore({
    recallFailure: new Error("não deveria ser consultado"),
  });

  await withServer(memoryStore, async ({ server }) => {
    const response = await postChat(server.url, {
      message: "x",
      userId: "user-a",
      strategy: "bogus",
    });

    assert.equal(response.status, 422);
    assert.equal(response.body.code, "UNKNOWN_STRATEGY");
    assert.equal(memoryStore.recallCalls.length, 0);
  });
});

test("memory stays isolated between userIds over HTTP", async () => {
  const memoryStore = new FakeMemoryStore({
    facts: { "user-a": ["Trabalho no checkout da empresa."] },
  });
  const echo: ReasoningStrategy = {
    name: "react",
    async run(input) {
      return {
        answer: `eco: ${input.objective}`,
        trace: [{ type: "answer", content: "eco", node: "react" }],
        metrics: { llmCalls: 1, latencyMs: 0 },
      };
    },
  };
  const registry = new FakeRegistry({ react: echo });

  await withServer(
    memoryStore,
    async ({ server }) => {
      const fromA = await postChat(server.url, {
        message: "quem cuida dos pagamentos?",
        userId: "user-a",
      });
      const fromB = await postChat(server.url, {
        message: "quem cuida dos pagamentos?",
        userId: "user-b",
      });

      assert.match(String(fromA.body.answer), /Trabalho no checkout da empresa\./);
      assert.doesNotMatch(String(fromB.body.answer), /Trabalho no checkout da empresa\./);
    },
    registry,
  );
});
