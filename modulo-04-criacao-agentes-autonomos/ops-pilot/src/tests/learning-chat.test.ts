import assert from "node:assert/strict";
import { test } from "node:test";
import { createMemoryTools } from "../agents/memory-tools.js";
import type { StrategyRegistry } from "../agents/index.js";
import type { ReasoningStrategy } from "../agents/strategy.js";
import { createApp } from "../http/server.js";
import {
  FakeRegistry,
  createAgentLikeFakeRegistry,
  createHangingStrategy,
  createThrowingStrategy,
  postChat,
  startTestServer,
} from "./helpers/http-chat.js";
import { FakeConversationStore } from "./helpers/conversation-store.js";
import { FakeLearningScheduler } from "./helpers/learning.js";
import { FakeMemoryStore } from "./helpers/memory-store.js";

// Contract: data-model.md -> ChatTurnContext.userId, LearningTurn.forgetUsed

async function withServer<T>(
  run: (context: {
    server: Awaited<ReturnType<typeof startTestServer>>;
    registry: StrategyRegistry;
    conversationStore: FakeConversationStore;
    memoryStore: FakeMemoryStore;
    learning: FakeLearningScheduler;
  }) => Promise<T>,
  options: {
    registry?: StrategyRegistry;
    conversationStore?: FakeConversationStore;
    memoryStore?: FakeMemoryStore;
    learning?: FakeLearningScheduler;
    timeoutMs?: number;
  } = {},
): Promise<T> {
  const registry = options.registry ?? createAgentLikeFakeRegistry();
  const conversationStore = options.conversationStore ?? new FakeConversationStore();
  const memoryStore = options.memoryStore ?? new FakeMemoryStore();
  const learning = options.learning ?? new FakeLearningScheduler();
  const app = createApp({
    registry,
    conversationStore,
    memoryStore,
    learning,
    timeoutMs: options.timeoutMs,
  });
  const server = await startTestServer(app);

  try {
    return await run({ server, registry, conversationStore, memoryStore, learning });
  } finally {
    await server.close();
  }
}

test("successful turn with userId schedules learning once after the response", async () => {
  await withServer(async ({ server, learning }) => {
    const response = await postChat(server.url, {
      message: "Trabalho no time de checkout.",
      userId: "user-a",
    });

    assert.equal(response.status, 200);
    assert.deepEqual(Object.keys(response.body).sort(), [
      "answer",
      "conversationId",
      "metrics",
      "requestId",
      "trace",
    ]);
    assert.deepEqual(learning.scheduled, [
      { userId: "user-a", message: "Trabalho no time de checkout." },
    ]);
  });
});

test("turn without userId never schedules learning", async () => {
  await withServer(async ({ server, learning }) => {
    const response = await postChat(server.url, { message: "olá" });

    assert.equal(response.status, 200);
    assert.equal(learning.scheduled.length, 0);
  });
});

test("strategy failure returns 500 without scheduling learning", async () => {
  await withServer(
    async ({ server, learning }) => {
      const response = await postChat(server.url, {
        message: "x",
        userId: "user-a",
      });

      assert.equal(response.status, 500);
      assert.equal(response.body.code, "INTERNAL_ERROR");
      assert.equal(learning.scheduled.length, 0);
    },
    { registry: new FakeRegistry({ react: createThrowingStrategy("react") }) },
  );
});

test("timeout returns 504 without scheduling learning", async () => {
  await withServer(
    async ({ server, learning }) => {
      const response = await postChat(server.url, {
        message: "x",
        userId: "user-a",
      });

      assert.equal(response.status, 504);
      assert.equal(response.body.code, "CHAT_TIMEOUT");
      assert.equal(learning.scheduled.length, 0);
    },
    {
      registry: new FakeRegistry({ react: createHangingStrategy("react") }),
      timeoutMs: 10,
    },
  );
});

test("recall failure returns 500 without scheduling learning", async () => {
  const memoryStore = new FakeMemoryStore({
    recallFailure: new Error("falha interna de recall"),
  });

  await withServer(
    async ({ server, learning }) => {
      const response = await postChat(server.url, {
        message: "x",
        userId: "user-a",
      });

      assert.equal(response.status, 500);
      assert.equal(learning.scheduled.length, 0);
    },
    { memoryStore },
  );
});

test("invalid userId returns 400 without scheduling learning", async () => {
  await withServer(async ({ server, learning }) => {
    const response = await postChat(server.url, {
      message: "x",
      userId: "   ",
    });

    assert.equal(response.status, 400);
    assert.equal(learning.scheduled.length, 0);
  });
});

test("a throwing scheduler never breaks the 200 response", async () => {
  const learning = new FakeLearningScheduler();
  learning.failure = new Error("falha do scheduler");

  await withServer(
    async ({ server }) => {
      const response = await postChat(server.url, {
        message: "olá",
        userId: "user-a",
      });

      assert.equal(response.status, 200);
      assert.deepEqual(Object.keys(response.body).sort(), [
        "answer",
        "conversationId",
        "metrics",
        "requestId",
        "trace",
      ]);
    },
    { learning },
  );
});

test("learning does not add metrics to the response", async () => {
  await withServer(async ({ server }) => {
    const response = await postChat(server.url, {
      message: "olá",
      userId: "user-a",
    });

    const metrics = response.body.metrics as Record<string, unknown>;

    assert.deepEqual(Object.keys(metrics).sort(), [
      "contextBreakdown",
      "historyMessages",
      "latencyMs",
      "llmCalls",
      "modelUsed",
      "promptTokens",
    ]);
    assert.equal(metrics.llmCalls, 1);
  });
});

test("a turn that forgets a preference removes it and suppresses learning", async () => {
  const memoryStore = new FakeMemoryStore({
    facts: { "user-a": ["Prefiro alertas por serviço."] },
  });
  const strategy: ReasoningStrategy = {
    name: "react",
    async run() {
      const [tool] = createMemoryTools(memoryStore);
      await tool!.invoke({ fact: "Prefiro alertas por serviço." });

      return {
        answer: "Preferência esquecida.",
        trace: [{ type: "answer", content: "Preferência esquecida.", node: "react" }],
        metrics: { llmCalls: 1, latencyMs: 0 },
      };
    },
  };

  await withServer(
    async ({ server, learning }) => {
      const response = await postChat(server.url, {
        message: "Esqueça que eu prefiro alertas por serviço.",
        userId: "user-a",
      });

      assert.equal(response.status, 200);
      assert.equal(response.body.answer, "Preferência esquecida.");
      assert.equal(learning.scheduled.length, 0);
      assert.deepEqual(memoryStore.memories, []);
    },
    { memoryStore, registry: new FakeRegistry({ react: strategy }) },
  );
});

test("a turn that fails after forgetting still does not schedule learning", async () => {
  const memoryStore = new FakeMemoryStore({
    facts: { "user-a": ["Prefiro alertas por serviço."] },
  });
  const strategy: ReasoningStrategy = {
    name: "react",
    async run() {
      const [tool] = createMemoryTools(memoryStore);
      await tool!.invoke({ fact: "Prefiro alertas por serviço." });
      throw new Error("falha depois do esquecimento");
    },
  };

  await withServer(
    async ({ server, learning }) => {
      const response = await postChat(server.url, {
        message: "Esqueça.",
        userId: "user-a",
      });

      assert.equal(response.status, 500);
      assert.equal(learning.scheduled.length, 0);
      assert.deepEqual(memoryStore.memories, []);
    },
    { memoryStore, registry: new FakeRegistry({ react: strategy }) },
  );
});
