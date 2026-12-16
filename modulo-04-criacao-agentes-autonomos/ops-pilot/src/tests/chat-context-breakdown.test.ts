import assert from "node:assert/strict";
import { test } from "node:test";
import type { StrategyRegistry } from "../agents/index.js";
import { createApp } from "../http/server.js";
import { estimateTokens } from "../context/tokens.js";
import { FakeConversationStore } from "./helpers/conversation-store.js";
import {
  createFakeStrategy,
  FakeRegistry,
  postChat,
  startTestServer,
  type TestServer,
} from "./helpers/http-chat.js";
import { FakeMemoryStore } from "./helpers/memory-store.js";

async function withServer<T>(
  registry: StrategyRegistry,
  store: FakeConversationStore,
  memoryStore: FakeMemoryStore,
  run: (server: TestServer) => Promise<T>,
): Promise<T> {
  const app = createApp({ registry, conversationStore: store, memoryStore });
  const server = await startTestServer(app);

  try {
    return await run(server);
  } finally {
    await server.close();
  }
}

function breakdownOf(body: Record<string, unknown>): Record<string, number> {
  const metrics = body.metrics as Record<string, unknown> | undefined;
  assert.ok(metrics && typeof metrics === "object", "metrics deve ser um objeto");
  const value = metrics.contextBreakdown;

  assert.ok(value && typeof value === "object", "contextBreakdown deve ser um objeto");
  return value as Record<string, number>;
}

async function seedTurns(store: FakeConversationStore, turns: number): Promise<string> {
  const conversation = await store.create();

  for (let turn = 1; turn <= turns; turn += 1) {
    await store.append(conversation.id, [
      { role: "user", content: `pergunta ${turn}` },
      { role: "assistant", content: `resposta ${turn}` },
    ]);
  }

  return conversation.id;
}

test("contextBreakdown reports only the request on a fresh conversation", async () => {
  const registry = new FakeRegistry({
    react: createFakeStrategy("react", { answer: "x" }),
  });

  await withServer(
    registry,
    new FakeConversationStore(),
    new FakeMemoryStore(),
    async (server) => {
      const response = await postChat(server.url, { message: "Liste os alertas." });

      assert.deepEqual(breakdownOf(response.body), {
        system: 0,
        history: 0,
        memories: 0,
        request: estimateTokens("Liste os alertas."),
        total: estimateTokens("Liste os alertas."),
      });
    },
  );
});

test("contextBreakdown estimates the loaded history per message", async () => {
  const registry = new FakeRegistry({
    react: createFakeStrategy("react", { answer: "x" }),
  });
  const store = new FakeConversationStore();
  const id = await seedTurns(store, 2);

  await withServer(registry, store, new FakeMemoryStore(), async (server) => {
    const response = await postChat(server.url, { message: "atual", conversationId: id });
    const breakdown = breakdownOf(response.body);
    const expectedHistory = [
      "pergunta 1",
      "resposta 1",
      "pergunta 2",
      "resposta 2",
    ].reduce((total, content) => total + estimateTokens(content), 0);

    assert.equal(breakdown.history, expectedHistory);
    assert.equal(
      breakdown.total,
      breakdown.system + breakdown.history + breakdown.memories + breakdown.request,
    );
  });
});

test("contextBreakdown counts only the memories injected into the prompt", async () => {
  const registry = new FakeRegistry({
    react: createFakeStrategy("react", { answer: "x" }),
  });
  const memoryStore = new FakeMemoryStore({
    facts: { "user-a": ["Prefiro alertas por serviço.", "   "] },
  });

  await withServer(
    registry,
    new FakeConversationStore(),
    memoryStore,
    async (server) => {
      const response = await postChat(server.url, {
        message: "oi",
        userId: "user-a",
      });
      const breakdown = breakdownOf(response.body);

      assert.equal(breakdown.memories, estimateTokens("Prefiro alertas por serviço."));
    },
  );
});

test("contextBreakdown estimates the strategy system prompt", async () => {
  const prompt = "Você é o OpsPilot e responde de forma curta.";
  const registry = new FakeRegistry({
    react: createFakeStrategy("react", { answer: "x", systemPrompt: prompt }),
  });

  await withServer(
    registry,
    new FakeConversationStore(),
    new FakeMemoryStore(),
    async (server) => {
      const response = await postChat(server.url, { message: "oi" });

      assert.equal(breakdownOf(response.body).system, estimateTokens(prompt));
    },
  );
});

test("contextBreakdown total is always the exact sum of its sources", async () => {
  const registry = new FakeRegistry({
    react: createFakeStrategy("react", { answer: "x", systemPrompt: "Instrução." }),
  });
  const store = new FakeConversationStore();
  const id = await seedTurns(store, 1);
  const memoryStore = new FakeMemoryStore({
    facts: { "user-a": ["Prefere checkout."] },
  });

  await withServer(registry, store, memoryStore, async (server) => {
    const response = await postChat(server.url, {
      message: "E os incidentes?",
      conversationId: id,
      userId: "user-a",
    });
    const breakdown = breakdownOf(response.body);

    assert.deepEqual(Object.keys(breakdown).sort(), [
      "history",
      "memories",
      "request",
      "system",
      "total",
    ]);
    assert.equal(
      breakdown.total,
      breakdown.system + breakdown.history + breakdown.memories + breakdown.request,
    );
    assert.ok(breakdown.history > 0);
    assert.ok(breakdown.memories > 0);
    assert.ok(breakdown.system > 0);
    assert.ok(breakdown.request > 0);
  });
});

test("contextBreakdown is deterministic and never leaks content", async () => {
  const fact = "Prefiro alertas por serviço.";
  const payload = {
    message: "Liste os alertas do checkout.",
    userId: "user-a",
  };

  async function runOnce(): Promise<Record<string, number>> {
    const registry = new FakeRegistry({
      react: createFakeStrategy("react", {
        answer: "x",
        systemPrompt: "Instrução principal.",
      }),
    });
    const store = new FakeConversationStore();
    const id = await seedTurns(store, 1);
    const memoryStore = new FakeMemoryStore({ facts: { "user-a": [fact] } });

    return withServer(registry, store, memoryStore, async (server) => {
      const response = await postChat(server.url, { ...payload, conversationId: id });
      return breakdownOf(response.body);
    });
  }

  const first = await runOnce();
  const second = await runOnce();

  assert.deepEqual(first, second);

  const serialized = JSON.stringify(first);
  assert.doesNotMatch(serialized, /alertas do checkout/);
  assert.doesNotMatch(serialized, /Prefiro/);
  assert.doesNotMatch(serialized, /Instrução principal/);
  assert.doesNotMatch(serialized, /pergunta 1/);

  for (const value of Object.values(first)) {
    assert.equal(typeof value, "number");
    assert.ok(Number.isInteger(value) && value >= 0);
  }
});
