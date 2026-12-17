import assert from "node:assert/strict";
import { test } from "node:test";
import type { StrategyRegistry } from "../agents/index.js";
import type { ReasoningStrategy } from "../agents/strategy.js";
import { createApp } from "../http/server.js";
import {
  createAgentLikeFakeRegistry,
  createFakeStrategy,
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
  run: (server: TestServer) => Promise<T>,
  timeoutMs?: number,
): Promise<T> {
  const app = createApp({
    registry,
    conversationStore: new FakeConversationStore(),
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

test("POST /chat falls back to react without router and returns answer, trace and metrics", async () => {
  const registry = createAgentLikeFakeRegistry();

  await withServer(registry, async (server) => {
    const response = await postChat(server.url, { message: "  olá  " });

    assert.equal(response.status, 200);
    assert.deepEqual(Object.keys(response.body).sort(), [
      "answer",
      "conversationId",
      "metrics",
      "requestId",
      "trace",
    ]);
    assert.equal(response.body.answer, "resposta react");
    assert.deepEqual(response.body.metrics, {
      llmCalls: 1,
      latencyMs: 0,
      modelUsed: null,
      historyMessages: 0,
      promptTokens: null,
      contextBreakdown: {
        system: 0,
        history: 0,
        memories: 0,
        request: 1,
        total: 1,
      },
    });

    const trace = response.body.trace as Array<{
      type: string;
      node: string;
      source?: string;
      route?: string;
    }>;
    assert.ok(Array.isArray(trace));
    assert.equal(trace[0]?.type, "route");
    assert.equal(trace[0]?.route, "react");
    assert.equal(trace[0]?.source, "fallback");
    assert.equal(trace[0]?.node, "roteador");
    assert.equal(trace[1]?.type, "observation");
    assert.equal(trace[1]?.node, "react");
    assert.equal(trace.at(-1)?.type, "answer");
    assert.equal(trace.at(-1)?.node, "resposta");
    assert.ok(trace.every((event) => typeof event.node === "string" && event.node.length > 0));

    assert.equal(registry.react.calls.length, 1);
    assert.equal(registry.react.calls[0]?.objective, "olá");
    assert.equal(registry.plan.calls.length, 0);
    assert.equal(registry.reflectCalls, 0);
  });
});

test("POST /chat runs an explicitly selected base strategy", async () => {
  const registry = createAgentLikeFakeRegistry();

  await withServer(registry, async (server) => {
    const response = await postChat(server.url, {
      message: "priorize os alertas",
      strategy: "plan-and-execute",
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.answer, "resposta plan");
    assert.equal(registry.plan.calls.length, 1);
    assert.equal(registry.react.calls.length, 0);
    assert.equal(registry.reflectCalls, 0);
  });
});

test("POST /chat applies reflection once when reflect is true", async () => {
  const registry = createAgentLikeFakeRegistry();

  await withServer(registry, async (server) => {
    const response = await postChat(server.url, { message: "x", reflect: true });

    assert.equal(response.status, 200);
    assert.equal(registry.reflectCalls, 1);
    assert.equal(registry.lastReflected?.name, "react");
    assert.equal(registry.reflectedReact.calls.length, 1);
    assert.equal(registry.react.calls.length, 0);
    assert.deepEqual(response.body.metrics, {
      llmCalls: 2,
      latencyMs: 1,
      modelUsed: null,
      historyMessages: 0,
      promptTokens: null,
      contextBreakdown: {
        system: 0,
        history: 0,
        memories: 0,
        request: 1,
        total: 1,
      },
    });

    const trace = response.body.trace as Array<{ type: string }>;
    assert.ok(trace.some((event) => event.type === "critique"));
  });
});

test("POST /chat does not reflect when reflect is false", async () => {
  const registry = createAgentLikeFakeRegistry();

  await withServer(registry, async (server) => {
    const response = await postChat(server.url, { message: "x", reflect: false });

    assert.equal(response.status, 200);
    assert.equal(registry.reflectCalls, 0);
    assert.equal(registry.react.calls.length, 1);
    assert.equal(registry.reflectedReact.calls.length, 0);
  });
});

test("POST /chat does not double-reflect an explicit reflected name", async () => {
  const registry = createAgentLikeFakeRegistry();

  await withServer(registry, async (server) => {
    const response = await postChat(server.url, {
      message: "x",
      strategy: "reflect:plan-and-execute",
      reflect: true,
    });

    assert.equal(response.status, 200);
    assert.equal(registry.reflectCalls, 0);
    assert.equal(registry.reflectedPlan.calls.length, 1);
  });
});

test("POST /chat rejects unknown strategies with 422 and no execution", async () => {
  const registry = createAgentLikeFakeRegistry();

  await withServer(registry, async (server) => {
    const response = await postChat(server.url, {
      message: "x",
      strategy: "reflect:bogus",
    });

    assert.equal(response.status, 422);
    assert.equal(response.body.code, "UNKNOWN_STRATEGY");
    assert.match(String(response.body.message), /reflect:bogus/);
    assert.deepEqual(response.body.validStrategies, registry.names);
    assert.equal(registry.react.calls.length, 0);
    assert.equal(registry.plan.calls.length, 0);
    assert.equal(registry.reflectCalls, 0);
  });
});

test("POST /chat rejects invalid bodies with 400 and per-field issues", async () => {
  const cases: Array<{ payload: unknown; expectedPaths: string[] }> = [
    { payload: {}, expectedPaths: ["message"] },
    { payload: { message: "   " }, expectedPaths: ["message"] },
    { payload: { message: "a".repeat(4001) }, expectedPaths: ["message"] },
    { payload: { message: "x", strategy: "   " }, expectedPaths: ["strategy"] },
    { payload: { message: "x", conversationId: "   " }, expectedPaths: ["conversationId"] },
    { payload: { message: "x", reflect: "sim" }, expectedPaths: ["reflect"] },
    { payload: { reflect: "sim" }, expectedPaths: ["message", "reflect"] },
  ];
  const registry = createAgentLikeFakeRegistry();

  await withServer(registry, async (server) => {
    for (const item of cases) {
      const response = await postChat(server.url, item.payload);

      assert.equal(response.status, 400);
      assert.equal(response.body.code, "INVALID_BODY");
      const paths = validationIssues(response.body).map((issue) => issue.path);

      for (const expectedPath of item.expectedPaths) {
        assert.ok(
          paths.includes(expectedPath),
          `esperava issue para '${expectedPath}', recebeu ${JSON.stringify(paths)}`,
        );
      }
    }

    assert.equal(registry.react.calls.length, 0);
    assert.equal(registry.plan.calls.length, 0);
    assert.equal(registry.reflectCalls, 0);
  });
});

test("POST /chat rejects malformed JSON with 400 and a body issue", async () => {
  const registry = createAgentLikeFakeRegistry();

  await withServer(registry, async (server) => {
    const response = await postChat(server.url, "{", { raw: true });

    assert.equal(response.status, 400);
    assert.equal(response.body.code, "INVALID_BODY");
    const issues = validationIssues(response.body);
    assert.equal(issues[0]?.path, "body");
    assert.equal(issues[0]?.code, "invalid_json");
    assert.equal(registry.react.calls.length, 0);
  });
});

test("POST /chat returns 504 when the strategy exceeds the injected timeout", async () => {
  const registry = new FakeRegistry({ react: createHangingStrategy("hanging") });

  await withServer(
    registry,
    async (server) => {
      const response = await postChat(server.url, { message: "x" });

      assert.equal(response.status, 504);
      assert.equal(response.body.code, "CHAT_TIMEOUT");
      assert.match(String(response.body.message), /25 ms/);
    },
    25,
  );
});

test("POST /chat returns 500 without leaking internal details", async () => {
  const registry = new FakeRegistry({ react: createThrowingStrategy("throwing") });

  await withServer(registry, async (server) => {
    const response = await postChat(server.url, { message: "x" });

    assert.equal(response.status, 500);
    assert.equal(response.body.code, "INTERNAL_ERROR");
    assert.equal(response.body.message, "Erro interno ao processar a requisição.");
    assert.doesNotMatch(JSON.stringify(response.body), /segredo interno/);
    assert.equal("stack" in response.body, false);
  });
});

test("POST /chat handles concurrent requests independently", async () => {
  const echo: ReasoningStrategy = {
    name: "react",
    async run(input) {
      const answer = `eco: ${input.objective}`;

      return {
        answer,
        trace: [{ type: "answer", content: answer, node: "react" }],
        metrics: { llmCalls: 1, latencyMs: 0 },
      };
    },
  };
  const registry = new FakeRegistry({ react: echo });

  await withServer(registry, async (server) => {
    const [first, second] = await Promise.all([
      postChat(server.url, { message: "um" }),
      postChat(server.url, { message: "dois" }),
    ]);

    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    assert.equal(first.body.answer, "eco: um");
    assert.equal(second.body.answer, "eco: dois");
  });
});

test("POST /chat exposes a stable default strategy in the registry", () => {
  const registry: StrategyRegistry = new FakeRegistry({
    react: createFakeStrategy("react"),
    "reflect:react": createFakeStrategy("reflect:react"),
  });

  assert.ok(registry.names.includes("react"));
  assert.equal(registry.get("react")?.name, "react");
});
