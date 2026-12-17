import assert from "node:assert/strict";
import { test } from "node:test";
import { AIMessage, HumanMessage, SystemMessage } from "@langchain/core/messages";
import { estimateTokens } from "../context/tokens.js";
import {
  adjustBreakdownSystem,
  buildRouterPrompt,
  consolidateGraphTrace,
  createProductionGraph,
  ROUTER_SYSTEM_PROMPT,
  ROUTE_TABLE,
  routerSchema,
  tagTraceEvents,
} from "../graph/production-graph.js";
import { formatTrace } from "../agents/trace.js";
import {
  createAgentLikeFakeRegistry,
  createFakeStrategy,
  FakeRegistry,
} from "./helpers/http-chat.js";
import { ScriptedChatModel } from "./helpers/scripted-chat-model.js";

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
            output_tokens: 3,
            total_tokens: inputTokens + 3,
          },
        }
      : {}),
  });
}

test("router prompt is deterministic and contains the strategy table", () => {
  const first = buildRouterPrompt();
  const second = buildRouterPrompt();

  assert.equal(first, second);
  assert.equal(first, ROUTER_SYSTEM_PROMPT);
  assert.match(first, /\| Estratégia \| Rota \| Quando usar \|/);
  for (const row of ROUTE_TABLE) {
    assert.ok(first.includes(row.strategy));
    assert.ok(first.includes(row.route));
    assert.ok(first.includes(row.whenToUse));
  }
  assert.match(first, /react/);
  assert.match(first, /planExecute/);
  assert.match(first, /reflect/);
});

test("router schema accepts only the three routes with a non-empty reason", () => {
  for (const route of ["react", "planExecute", "reflect"]) {
    assert.equal(routerSchema.safeParse({ route, reason: "motivo" }).success, true);
  }
  assert.equal(routerSchema.safeParse({ route: "bogus", reason: "x" }).success, false);
  assert.equal(routerSchema.safeParse({ route: "plan-and-execute", reason: "x" }).success, false);
  assert.equal(routerSchema.safeParse({ route: "react", reason: "   " }).success, false);
});

test("production graph routes to exactly one strategy node and consolidates trace", async () => {
  const cases: ReadonlyArray<{
    route: "react" | "planExecute" | "reflect";
    expectedNode: "react" | "planExecute" | "reflect";
    target: string;
    answer: string;
    strategyCalls: number;
  }> = [
    {
      route: "react",
      expectedNode: "react",
      target: "react",
      answer: "resposta react",
      strategyCalls: 1,
    },
    {
      route: "planExecute",
      expectedNode: "planExecute",
      target: "plan-and-execute",
      answer: "resposta plan",
      strategyCalls: 1,
    },
    {
      route: "reflect",
      expectedNode: "reflect",
      target: "reflect:react",
      answer: "resposta react",
      strategyCalls: 2,
    },
  ];

  for (const entry of cases) {
    const registry = createAgentLikeFakeRegistry();
    const router = new ScriptedChatModel([
      decisionMessage(entry.route, `motivo para ${entry.route}`, 12),
    ]);
    const graph = createProductionGraph({ registry, llm: router });
    const result = await graph.invoke({
      message: "Investigue o plantão.",
      history: [],
      memories: [],
    });

    assert.equal(result.answer, entry.answer);
    assert.equal(router.calls, 1);

    const called = [
      registry.react.calls.length,
      registry.plan.calls.length,
      registry.reflectedReact.calls.length,
      registry.reflectedPlan.calls.length,
    ];
    const expectedCalls = [
      entry.target === "react" ? 1 : 0,
      entry.target === "plan-and-execute" ? 1 : 0,
      entry.target === "reflect:react" ? 1 : 0,
      entry.target === "reflect:plan-and-execute" ? 1 : 0,
    ];
    assert.deepEqual(called, expectedCalls);

    assert.equal(result.trace[0]?.type, "route");
    const routeEvent = result.trace[0];
    assert.equal(routeEvent.type, "route");
    if (routeEvent.type === "route") {
      assert.equal(routeEvent.route, entry.route);
      assert.equal(routeEvent.reason, `motivo para ${entry.route}`);
      assert.equal(routeEvent.source, "router");
      assert.equal(routeEvent.node, "roteador");
    }

    assert.ok(result.trace.every((event) => event.node.length > 0));
    assert.equal(result.trace.filter((event) => event.type === "answer").length, 1);
    const last = result.trace.at(-1);
    assert.equal(last?.type, "answer");
    assert.equal(last?.type === "answer" ? last.content : undefined, entry.answer);
    assert.equal(last?.node, "resposta");

    const strategyEvents = result.trace.slice(1, -1);
    assert.ok(strategyEvents.length > 0);
    assert.ok(strategyEvents.every((event) => event.node === entry.expectedNode));

    assert.equal(
      result.metrics.llmCalls,
      1 + entry.strategyCalls,
      "roteador + estratégia",
    );
    assert.equal(result.usage?.promptTokens, 12);
    assert.deepEqual(result.contextBreakdown, {
      system: 0,
      history: 0,
      memories: 0,
      request: estimateTokens("Investigue o plantão."),
      total: estimateTokens("Investigue o plantão."),
    });
  }
});

test("production graph sends the router table plus budgeted context to the model", async () => {
  const registry = new FakeRegistry({
    react: createFakeStrategy("react", {
      answer: "ok",
      systemPrompt: "Instrução principal da estratégia.",
      usage: { promptTokens: 8 },
    }),
  });
  const router = new ScriptedChatModel([decisionMessage("react", "pedido direto", 20)]);
  const graph = createProductionGraph({
    registry,
    llm: router,
    env: {
      CONTEXT_BUDGET_SUMMARY: "2",
      CONTEXT_BUDGET_WINDOW: "3",
      CONTEXT_BUDGET_MEMORIES: "4",
    },
  });
  const history = [
    { role: "user" as const, content: "mensagem antiga" },
    { role: "assistant" as const, content: "resposta recente" },
  ];
  const memories = [
    { fact: "fato relevante", score: 0.9 },
    { fact: "fato irrelevante muito longo demais", score: 0.1 },
  ];
  const originalHistory = JSON.stringify(history);
  const originalMemories = JSON.stringify(memories);

  const result = await graph.invoke({
    message: "pedido atual",
    summary: "resumo longo que precisa ser cortado",
    history,
    memories,
  });

  const sent = router.received[0]!;
  assert.ok(sent[0] instanceof SystemMessage);
  assert.equal(sent[0]?.content, ROUTER_SYSTEM_PROMPT);
  assert.ok(sent[1] instanceof HumanMessage);
  const objective = registry.get("react")?.name === "react" ? sent[1]?.content : "";
  const strategy = registry.entries.react as ReturnType<typeof createFakeStrategy>;
  assert.equal(typeof objective, "string");
  assert.equal(objective, strategy.calls[0]?.objective);
  assert.match(String(objective), /\[Pedido atual\]\npedido atual/);
  assert.match(String(objective), /fato relevante/);
  assert.doesNotMatch(String(objective), /fato irrelevante/);
  assert.doesNotMatch(String(objective), /mensagem antiga/);
  assert.equal(JSON.stringify(history), originalHistory);
  assert.equal(JSON.stringify(memories), originalMemories);

  assert.equal(result.contextBreakdown.system, estimateTokens("Instrução principal da estratégia."));
  assert.equal(result.contextBreakdown.request, estimateTokens("pedido atual"));
  assert.equal(
    result.contextBreakdown.total,
    result.contextBreakdown.system +
      result.contextBreakdown.history +
      result.contextBreakdown.memories +
      result.contextBreakdown.request,
  );
  assert.equal(result.metrics.llmCalls, 2);
  assert.equal(result.usage?.promptTokens, 28, "20 do roteador + 8 da estratégia");
});

test("invalid or failed router decisions fall back to react with a trace event", async () => {
  const scenarios: Array<{ label: string; model?: ScriptedChatModel; expectedModelCalls: number }> = [
    {
      label: "unknown route",
      model: new ScriptedChatModel([decisionMessage("bogus", "não existe", 5)]),
      expectedModelCalls: 1,
    },
    {
      label: "legacy route name",
      model: new ScriptedChatModel([decisionMessage("plan-and-execute", "nome antigo", 5)]),
      expectedModelCalls: 1,
    },
    {
      label: "empty reason",
      model: new ScriptedChatModel([decisionMessage("reflect", "   ", 5)]),
      expectedModelCalls: 1,
    },
    {
      label: "malformed structured output",
      model: new ScriptedChatModel([new AIMessage("isto não é JSON")]),
      expectedModelCalls: 1,
    },
    {
      label: "missing router model",
      expectedModelCalls: 0,
    },
  ];

  for (const scenario of scenarios) {
    const registry = createAgentLikeFakeRegistry();
    const graph = createProductionGraph({
      registry,
      ...(scenario.model ? { llm: scenario.model } : {}),
    });

    const result = await graph.invoke({
      message: "Investigue.",
      history: [],
      memories: [],
    });

    assert.equal(result.answer, "resposta react", scenario.label);
    assert.equal(registry.react.calls.length, 1, scenario.label);
    assert.equal(registry.plan.calls.length, 0, scenario.label);
    assert.equal(registry.reflectedReact.calls.length, 0, scenario.label);
    assert.equal(scenario.model?.calls ?? 0, scenario.expectedModelCalls, scenario.label);

    const routeEvent = result.trace[0];
    assert.equal(routeEvent?.type, "route", scenario.label);
    if (routeEvent?.type === "route") {
      assert.equal(routeEvent.route, "react", scenario.label);
      assert.equal(routeEvent.source, "fallback", scenario.label);
      assert.equal(routeEvent.node, "roteador", scenario.label);
      assert.ok(routeEvent.reason.trim().length > 0, scenario.label);
    }

    assert.equal(
      result.metrics.llmCalls,
      1 + scenario.expectedModelCalls,
      scenario.label,
    );
    assert.equal(result.trace.at(-1)?.node, "resposta", scenario.label);
  }
});

test("explicit strategy overrides the router without calling its model", async () => {
  const registry = createAgentLikeFakeRegistry();
  const router = new ScriptedChatModel([decisionMessage("reflect", "não deveria usar")]);
  const graph = createProductionGraph({ registry, llm: router });

  const result = await graph.invoke({
    message: "x",
    history: [],
    memories: [],
    strategy: "plan-and-execute",
  });

  assert.equal(router.calls, 0);
  assert.equal(registry.plan.calls.length, 1);
  assert.equal(registry.react.calls.length, 0);
  assert.equal(result.answer, "resposta plan");

  const routeEvent = result.trace[0];
  assert.equal(routeEvent?.type, "route");
  if (routeEvent?.type === "route") {
    assert.equal(routeEvent.route, "planExecute");
    assert.equal(routeEvent.source, "override");
    assert.equal(routeEvent.node, "roteador");
  }
  assert.ok(result.trace.slice(1, -1).every((event) => event.node === "planExecute"));
  assert.equal(result.metrics.llmCalls, 1);
});

test("override and reflect stay applied at most once and reflect maps to the reflect node", async () => {
  const registry = createAgentLikeFakeRegistry();
  const graph = createProductionGraph({ registry });

  await graph.invoke({
    message: "x",
    history: [],
    memories: [],
    strategy: "reflect:plan-and-execute",
    reflect: true,
  });
  assert.equal(registry.reflectCalls, 0);
  assert.equal(registry.reflectedPlan.calls.length, 1);

  const reflected = await graph.invoke({
    message: "x",
    history: [],
    memories: [],
    strategy: "react",
    reflect: true,
  });
  assert.equal(registry.reflectCalls, 1);
  assert.equal(registry.reflectedReact.calls.length, 1);
  const routeEvent = reflected.trace[0];
  assert.equal(routeEvent?.type, "route");
  assert.equal(reflected.trace.at(-1)?.node, "resposta");
  assert.ok(
    reflected.trace
      .filter((event) => event.type !== "route" && event.type !== "answer")
      .every((event) => event.node === "reflect"),
  );
});

test("router reflect route with reflect true never double-reflects", async () => {
  const registry = createAgentLikeFakeRegistry();
  const router = new ScriptedChatModel([decisionMessage("reflect", "precisa criticar")]);
  const graph = createProductionGraph({ registry, llm: router });

  const result = await graph.invoke({
    message: "x",
    history: [],
    memories: [],
    reflect: true,
  });

  assert.equal(registry.reflectCalls, 0);
  assert.equal(registry.reflectedReact.calls.length, 1);
  assert.equal(result.trace[0]?.type, "route");
  assert.ok(result.trace.slice(1, -1).every((event) => event.node === "reflect"));
});

test("trace helpers retag events, consolidate one answer and adjust breakdown purely", () => {
  const raw = [
    { type: "thought" as const, content: "pensando", node: "roteador" as const },
    { type: "answer" as const, content: "interna", node: "react" as const },
  ];
  const tagged = tagTraceEvents(raw, "planExecute");
  assert.deepEqual(tagged, [
    { type: "thought", content: "pensando", node: "planExecute" },
  ]);
  assert.equal(raw.length, 2);

  const routeEvent = {
    type: "route" as const,
    route: "planExecute" as const,
    reason: "plano",
    source: "router" as const,
    node: "roteador" as const,
  };
  const finalTrace = consolidateGraphTrace(routeEvent, raw, "final");
  assert.equal(finalTrace.filter((event) => event.type === "answer").length, 1);
  const last = finalTrace.at(-1);
  assert.equal(last?.type, "answer");
  assert.equal(last?.node, "resposta");
  assert.equal(last?.type === "answer" ? last.content : "", "final");

  const adjusted = adjustBreakdownSystem(
    { system: 99, history: 2, memories: 3, request: 4, total: 108 },
    "Instrução",
  );
  assert.equal(adjusted.system, estimateTokens("Instrução"));
  assert.equal(adjusted.total, adjusted.system + 2 + 3 + 4);

  assert.match(formatTrace(finalTrace), /1\. \[roteador\] route: planExecute \(router\) — plano/);
  assert.match(formatTrace(finalTrace), /3\. \[resposta\] answer: final/);
});
