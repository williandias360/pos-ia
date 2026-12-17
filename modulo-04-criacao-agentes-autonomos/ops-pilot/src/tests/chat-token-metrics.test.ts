import assert from "node:assert/strict";
import { test } from "node:test";
import type { StrategyRegistry } from "../agents/index.js";
import type { ReasoningStrategy } from "../agents/strategy.js";
import { createApp } from "../http/server.js";
import { FakeConversationStore } from "./helpers/conversation-store.js";
import {
  createFakeStrategy,
  createThrowingStrategy,
  FakeRegistry,
  postChat,
  startTestServer,
  type TestServer,
} from "./helpers/http-chat.js";
import { FakeMemoryStore } from "./helpers/memory-store.js";

async function withServer<T>(
  registry: StrategyRegistry,
  run: (server: TestServer) => Promise<T>,
): Promise<T> {
  const app = createApp({
    registry,
    conversationStore: new FakeConversationStore(),
    memoryStore: new FakeMemoryStore(),
  });
  const server = await startTestServer(app);

  try {
    return await run(server);
  } finally {
    await server.close();
  }
}

function metricsOf(body: Record<string, unknown>): Record<string, unknown> {
  const value = body.metrics;
  assert.ok(value && typeof value === "object", "metrics deve ser um objeto");
  return value as Record<string, unknown>;
}

test("POST /chat reports the real prompt tokens of a single call", async () => {
  const registry = new FakeRegistry({
    react: createFakeStrategy("react", {
      answer: "Há 3 alertas.",
      usage: { promptTokens: 812 },
    }),
  });

  await withServer(registry, async (server) => {
    const response = await postChat(server.url, { message: "Liste os alertas." });

    assert.equal(response.status, 200);
    assert.equal(metricsOf(response.body).promptTokens, 812);
    assert.equal(metricsOf(response.body).llmCalls, 1);
  });
});

test("POST /chat sums the usage of every model call in the turn", async () => {
  const registry = new FakeRegistry({
    react: createFakeStrategy("react", { answer: "x" }),
    "reflect:react": createFakeStrategy("reflect:react", {
      answer: "x",
      metrics: { llmCalls: 4, latencyMs: 0 },
      usage: { promptTokens: 1240 },
    }),
  });

  await withServer(registry, async (server) => {
    const response = await postChat(server.url, { message: "x", reflect: true });

    assert.equal(response.status, 200);
    assert.equal(metricsOf(response.body).llmCalls, 4);
    assert.equal(metricsOf(response.body).promptTokens, 1240);
  });
});

test("POST /chat reports null when the provider reports no usage", async () => {
  const registry = new FakeRegistry({
    react: createFakeStrategy("react", { answer: "x" }),
  });

  await withServer(registry, async (server) => {
    const response = await postChat(server.url, { message: "x" });

    assert.equal(response.status, 200);
    assert.equal(metricsOf(response.body).promptTokens, null);
  });
});

test("POST /chat keeps partial usage instead of estimating the missing part", async () => {
  const registry = new FakeRegistry({
    react: createFakeStrategy("react", {
      answer: "x",
      metrics: { llmCalls: 3, latencyMs: 0 },
      usage: { promptTokens: 80 },
    }),
  });

  await withServer(registry, async (server) => {
    const response = await postChat(server.url, { message: "x" });
    const metrics = metricsOf(response.body);

    assert.equal(metrics.llmCalls, 3);
    assert.equal(metrics.promptTokens, 80);
  });
});

test("POST /chat preserves an explicit zero usage", async () => {
  const registry = new FakeRegistry({
    react: createFakeStrategy("react", {
      answer: "x",
      usage: { promptTokens: 0 },
    }),
  });

  await withServer(registry, async (server) => {
    const response = await postChat(server.url, { message: "x" });

    assert.equal(metricsOf(response.body).promptTokens, 0);
  });
});

test("concurrent requests never share prompt usage", async () => {
  const registry = new FakeRegistry({
    react: {
      name: "react",
      async run(input) {
        // Forces the two requests to overlap before answering.
        await new Promise((resolve) => setTimeout(resolve, input.objective === "a" ? 30 : 1));

        return {
          answer: `eco ${input.objective}`,
          trace: [{ type: "answer", content: `eco ${input.objective}`, node: "react" }],
          metrics: { llmCalls: 1, latencyMs: 0 },
          usage: { promptTokens: input.objective === "a" ? 111 : 222 },
        };
      },
    },
  });

  await withServer(registry, async (server) => {
    const [first, second] = await Promise.all([
      postChat(server.url, { message: "a" }),
      postChat(server.url, { message: "b" }),
    ]);

    assert.equal(metricsOf(first.body).promptTokens, 111);
    assert.equal(metricsOf(second.body).promptTokens, 222);
  });
});

test("error responses never expose prompt metrics", async () => {
  const registry = new FakeRegistry({
    throwing: createThrowingStrategy(),
  });

  await withServer(registry, async (server) => {
    const unknown = await postChat(server.url, { message: "x", strategy: "missing" });
    const failed = await postChat(server.url, { message: "x", strategy: "throwing" });
    const invalid = await postChat(server.url, { message: "   " });

    assert.equal(unknown.status, 422);
    assert.equal(failed.status, 500);
    assert.equal(invalid.status, 400);

    for (const response of [unknown, failed, invalid]) {
      assert.equal(response.body.metrics, undefined);
      assert.equal(response.body.promptTokens, undefined);
    }
  });
});

test("strategies without usage keep the field null", async () => {
  const strategy: ReasoningStrategy = {
    name: "react",
    async run() {
      return {
        answer: "sem usage",
        trace: [{ type: "answer", content: "sem usage", node: "react" }],
        metrics: { llmCalls: 1, latencyMs: 0 },
      };
    },
  };

  await withServer(new FakeRegistry({ react: strategy }), async (server) => {
    const response = await postChat(server.url, { message: "x" });

    assert.equal(metricsOf(response.body).promptTokens, null);
  });
});
