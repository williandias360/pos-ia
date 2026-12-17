import assert from "node:assert/strict";
import { test } from "node:test";
import { AIMessage } from "@langchain/core/messages";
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
import { ScriptedChatModel } from "./helpers/scripted-chat-model.js";
import { createTestResilientModel } from "./helpers/resilient-model.js";

function decisionMessage(
  route: string,
  reason: string,
  inputTokens?: number,
): AIMessage {
  return new AIMessage({
    content: "",
    tool_calls: [
      {
        id: "call-route",
        name: "route",
        args: { route, reason },
        type: "tool_call",
      },
    ],
    ...(inputTokens !== undefined
      ? {
          usage_metadata: {
            input_tokens: inputTokens,
            output_tokens: 2,
            total_tokens: inputTokens + 2,
          },
        }
      : {}),
  });
}

interface TraceEventShape {
  type: string;
  node: string;
  route?: string;
  reason?: string;
  source?: string;
  content?: string;
}

async function withRouterServer<T>(
  registry: StrategyRegistry,
  routerLlm: ScriptedChatModel,
  run: (
    server: TestServer,
    store: FakeConversationStore,
    memoryStore: FakeMemoryStore,
  ) => Promise<T>,
): Promise<T> {
  const store = new FakeConversationStore();
  const memoryStore = new FakeMemoryStore();
  const app = createApp({
    registry,
    conversationStore: store,
    memoryStore,
    routerLlm,
  });
  const server = await startTestServer(app);

  try {
    return await run(server, store, memoryStore);
  } finally {
    await server.close();
  }
}

test("POST /chat without strategy routes through routerLlm for each valid route", async () => {
  const cases: ReadonlyArray<{
    route: "react" | "planExecute" | "reflect";
    node: "react" | "planExecute" | "reflect";
    answer: string;
    strategyCalls: number;
  }> = [
    { route: "react", node: "react", answer: "resposta react", strategyCalls: 1 },
    { route: "planExecute", node: "planExecute", answer: "resposta plan", strategyCalls: 1 },
    { route: "reflect", node: "reflect", answer: "resposta react", strategyCalls: 2 },
  ];

  for (const entry of cases) {
    const registry = createAgentLikeFakeRegistry();
    const routerLlm = new ScriptedChatModel([
      decisionMessage(entry.route, `motivo ${entry.route}`, 11),
    ]);

    await withRouterServer(registry, routerLlm, async (server) => {
      const response = await postChat(server.url, { message: "Investigue o plantão." });

      assert.equal(response.status, 200);
      assert.deepEqual(Object.keys(response.body).sort(), [
        "answer",
        "conversationId",
        "metrics",
        "requestId",
        "trace",
      ]);
      assert.equal(response.body.answer, entry.answer);
      assert.equal(routerLlm.calls, 1);

      const metrics = response.body.metrics as Record<string, unknown>;
      assert.equal(metrics.llmCalls, 1 + entry.strategyCalls);
      assert.equal(metrics.promptTokens, 11);
      assert.equal(typeof metrics.latencyMs, "number");
      assert.equal(metrics.historyMessages, 0);

      const trace = response.body.trace as TraceEventShape[];
      assert.equal(trace[0]?.type, "route");
      assert.equal(trace[0]?.route, entry.route);
      assert.equal(trace[0]?.reason, `motivo ${entry.route}`);
      assert.equal(trace[0]?.source, "router");
      assert.equal(trace[0]?.node, "roteador");
      assert.ok(trace.every((event) => typeof event.node === "string" && event.node.length > 0));
      assert.equal(trace.filter((event) => event.type === "answer").length, 1);
      assert.equal(trace.filter((event) => event.type === "route").length, 1);
      assert.equal(trace.at(-1)?.type, "answer");
      assert.equal(trace.at(-1)?.node, "resposta");
      assert.equal(trace.at(-1)?.content, entry.answer);
      assert.ok(
        trace.slice(1, -1).every((event) => event.node === entry.node),
        "eventos da estratégia retagueados para o nó executado",
      );

      const called = [
        registry.react.calls.length,
        registry.plan.calls.length,
        registry.reflectedReact.calls.length,
        registry.reflectedPlan.calls.length,
      ];
      const expected = [
        entry.node === "react" ? 1 : 0,
        entry.node === "planExecute" ? 1 : 0,
        entry.node === "reflect" ? 1 : 0,
        0,
      ];
      assert.deepEqual(called, expected);
    });
  }
});

test("POST /chat fallback react on invalid router decision returns 200 with source fallback", async () => {
  const scenarios: ReadonlyArray<{
    label: string;
    response: AIMessage;
    expectedPromptTokens: number | null;
  }> = [
    {
      label: "unknown route",
      response: decisionMessage("bogus", "rota inexistente", 5),
      expectedPromptTokens: 5,
    },
    {
      label: "legacy route name",
      response: decisionMessage("plan-and-execute", "nome antigo", 5),
      expectedPromptTokens: 5,
    },
    {
      label: "empty reason",
      response: decisionMessage("reflect", "   ", 5),
      expectedPromptTokens: 5,
    },
    {
      label: "malformed JSON",
      response: new AIMessage("isto não é JSON"),
      expectedPromptTokens: null,
    },
  ];

  for (const scenario of scenarios) {
    const registry = createAgentLikeFakeRegistry();
    const routerLlm = new ScriptedChatModel([scenario.response]);

    await withRouterServer(registry, routerLlm, async (server) => {
      const response = await postChat(server.url, { message: "Investigue." });

      assert.equal(response.status, 200, scenario.label);
      assert.equal(response.body.answer, "resposta react", scenario.label);
      assert.equal(registry.react.calls.length, 1, scenario.label);
      assert.equal(registry.plan.calls.length, 0, scenario.label);
      assert.equal(registry.reflectedReact.calls.length, 0, scenario.label);
      assert.equal(routerLlm.calls, 1, scenario.label);

      const trace = response.body.trace as TraceEventShape[];
      assert.equal(trace[0]?.type, "route", scenario.label);
      assert.equal(trace[0]?.route, "react", scenario.label);
      assert.equal(trace[0]?.source, "fallback", scenario.label);
      assert.equal(trace[0]?.node, "roteador", scenario.label);
      assert.ok((trace[0]?.reason ?? "").trim().length > 0, scenario.label);
      assert.equal(trace[1]?.node, "react", scenario.label);
      assert.equal(trace.at(-1)?.node, "resposta", scenario.label);

      const metrics = response.body.metrics as Record<string, unknown>;
      assert.equal(metrics.llmCalls, 2, scenario.label);
      assert.equal(
        metrics.promptTokens,
        scenario.expectedPromptTokens,
        scenario.label,
      );
    });
  }
});

test("POST /chat returns 503 when the router models are unavailable", async () => {
  const registry = createAgentLikeFakeRegistry();
  const primary = new ScriptedChatModel([new Error("provider detail")]);
  const router = createTestResilientModel(primary);
  const store = new FakeConversationStore();
  const app = createApp({
    registry,
    conversationStore: store,
    memoryStore: new FakeMemoryStore(),
    routerLlm: router,
  });
  const server = await startTestServer(app);

  try {
    const response = await postChat(server.url, { message: "x" });
    assert.equal(response.status, 503);
    assert.deepEqual(response.body, {
      code: "MODEL_UNAVAILABLE",
      message: "Nenhum modelo configurado conseguiu responder. Tente novamente mais tarde.",
    });
    assert.equal(store.appendCalls, 0);
    assert.equal(registry.react.calls.length, 0);
  } finally {
    await server.close();
  }
});

test("POST /chat with explicit strategy overrides without calling routerLlm and records route/node", async () => {
  const cases: ReadonlyArray<{
    strategy: string;
    route: "react" | "planExecute" | "reflect";
    node: "react" | "planExecute" | "reflect";
    answer: string;
  }> = [
    { strategy: "react", route: "react", node: "react", answer: "resposta react" },
    {
      strategy: "plan-and-execute",
      route: "planExecute",
      node: "planExecute",
      answer: "resposta plan",
    },
    {
      strategy: "reflect:react",
      route: "reflect",
      node: "reflect",
      answer: "resposta react",
    },
    {
      strategy: "reflect:plan-and-execute",
      route: "reflect",
      node: "reflect",
      answer: "resposta plan",
    },
  ];

  for (const entry of cases) {
    const registry = createAgentLikeFakeRegistry();
    const routerLlm = new ScriptedChatModel([decisionMessage("reflect", "não usar")]);

    await withRouterServer(registry, routerLlm, async (server) => {
      const response = await postChat(server.url, {
        message: "x",
        strategy: entry.strategy,
      });

      assert.equal(response.status, 200);
      assert.equal(response.body.answer, entry.answer);
      assert.equal(routerLlm.calls, 0);

      const trace = response.body.trace as TraceEventShape[];
      assert.equal(trace[0]?.type, "route");
      assert.equal(trace[0]?.route, entry.route);
      assert.equal(trace[0]?.source, "override");
      assert.equal(trace[0]?.node, "roteador");
      assert.ok((trace[0]?.reason ?? "").trim().length > 0);
      assert.equal(trace.filter((event) => event.type === "route").length, 1);
      assert.equal(trace.filter((event) => event.type === "answer").length, 1);
      assert.equal(trace.at(-1)?.node, "resposta");
      assert.ok(trace.slice(1, -1).every((event) => event.node === entry.node));

      const called = [
        registry.react.calls.length,
        registry.plan.calls.length,
        registry.reflectedReact.calls.length,
        registry.reflectedPlan.calls.length,
      ];
      const expected = [
        entry.strategy === "react" ? 1 : 0,
        entry.strategy === "plan-and-execute" ? 1 : 0,
        entry.strategy === "reflect:react" ? 1 : 0,
        entry.strategy === "reflect:plan-and-execute" ? 1 : 0,
      ];
      assert.deepEqual(called, expected);
    });
  }
});

test("POST /chat reflect true with reflected override does not reflect twice", async () => {
  const registry = createAgentLikeFakeRegistry();
  const routerLlm = new ScriptedChatModel([decisionMessage("react", "não usar")]);

  await withRouterServer(registry, routerLlm, async (server) => {
    const response = await postChat(server.url, {
      message: "x",
      strategy: "reflect:react",
      reflect: true,
    });

    assert.equal(response.status, 200);
    assert.equal(registry.reflectCalls, 0);
    assert.equal(registry.reflectedReact.calls.length, 1);
    assert.equal(routerLlm.calls, 0);
  });
});

test("POST /chat base override with reflect true routes to reflect node once", async () => {
  const registry = createAgentLikeFakeRegistry();
  const routerLlm = new ScriptedChatModel([decisionMessage("react", "não usar")]);

  await withRouterServer(registry, routerLlm, async (server) => {
    const response = await postChat(server.url, {
      message: "x",
      strategy: "plan-and-execute",
      reflect: true,
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.answer, "resposta plan");
    assert.equal(routerLlm.calls, 0);
    assert.equal(registry.reflectCalls, 1);
    assert.equal(registry.reflectedPlan.calls.length, 1);
    assert.equal(registry.plan.calls.length, 0);

    const trace = response.body.trace as TraceEventShape[];
    assert.equal(trace[0]?.type, "route");
    assert.equal(trace[0]?.route, "reflect");
    assert.equal(trace[0]?.source, "override");
    assert.equal(trace[0]?.node, "roteador");
    assert.ok(trace.slice(1, -1).every((event) => event.node === "reflect"));
    assert.equal(trace.at(-1)?.node, "resposta");
  });
});

test("POST /chat rejects unknown strategy with 422 before router, recall and strategies", async () => {
  const registry = createAgentLikeFakeRegistry();
  const routerLlm = new ScriptedChatModel([decisionMessage("react", "não usar")]);

  await withRouterServer(registry, routerLlm, async (server, _store, memoryStore) => {
    const response = await postChat(server.url, {
      message: "x",
      strategy: "bogus",
      userId: "user-1",
    });

    assert.equal(response.status, 422);
    assert.equal(response.body.code, "UNKNOWN_STRATEGY");
    assert.deepEqual(response.body.validStrategies, registry.names);
    assert.equal(routerLlm.calls, 0);
    assert.equal(memoryStore.recallCalls.length, 0);
    assert.equal(registry.react.calls.length, 0);
    assert.equal(registry.plan.calls.length, 0);
    assert.equal(registry.reflectCalls, 0);
  });
});

test("POST /chat blank strategy is 400 and unknown conversation wins over unknown strategy (404)", async () => {
  const registry = createAgentLikeFakeRegistry();
  const routerLlm = new ScriptedChatModel([decisionMessage("react", "não usar")]);

  await withRouterServer(registry, routerLlm, async (server, store) => {
    const blank = await postChat(server.url, {
      message: "x",
      strategy: "   ",
    });

    assert.equal(blank.status, 400);
    assert.equal(blank.body.code, "INVALID_BODY");
    const issues = blank.body.issues as Array<{ path: string }>;
    assert.ok(issues.some((issue) => issue.path === "strategy"));

    const missingConversation = await postChat(server.url, {
      message: "x",
      strategy: "bogus",
      conversationId: "conv-inexistente",
    });

    assert.equal(missingConversation.status, 404);
    assert.equal(missingConversation.body.code, "CONVERSATION_NOT_FOUND");
    assert.equal(routerLlm.calls, 0);
    assert.equal(store.lastMessagesCalls, 1);
    assert.equal(registry.react.calls.length, 0);
  });
});
