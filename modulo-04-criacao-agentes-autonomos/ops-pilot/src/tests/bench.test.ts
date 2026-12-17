import assert from "node:assert/strict";
import { test } from "node:test";
import { AIMessage } from "@langchain/core/messages";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { UnknownScenarioError } from "../agents/errors.js";
import type { ReasoningStrategy } from "../agents/strategy.js";
import {
  BENCH_SCENARIOS,
  BENCH_STRATEGY_NAMES,
  buildBenchSeedData,
  createBenchStore,
  createNoReplanner,
  formatBenchDetails,
  formatBenchTable,
  resolveScenarioIds,
  runBench,
  type BenchRun,
  type BenchStrategyFactoryOptions,
  type ScenarioId,
} from "../services/bench-service.js";
import { ScriptedChatModel } from "./helpers/scripted-chat-model.js";

function scenario(id: ScenarioId) {
  const found = BENCH_SCENARIOS.find((candidate) => candidate.id === id);
  assert.ok(found, `cenário ${id} existe`);
  return found;
}

async function callTool(
  tools: StructuredToolInterface[],
  name: string,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const tool = tools.find((candidate) => candidate.name === name);
  assert.ok(tool, `tool ${name} disponível`);
  const raw = await tool.invoke(args);
  return JSON.parse(String(raw)) as Record<string, unknown>;
}

test("bench seed adds a discoverable catalog service and keeps the critical count", () => {
  const data = buildBenchSeedData();

  assert.equal(data.services.length, 6);
  assert.ok(data.services.some((service) => service.id === "svc-catalog"));
  assert.equal(data.alerts.length, 7);
  assert.equal(data.alerts.filter((alert) => alert.status === "firing").length, 4);
  assert.equal(
    data.alerts.filter(
      (alert) => alert.status === "firing" && alert.severity === "critical",
    ).length,
    1,
  );
  assert.equal(data.incidents.length, 1);
});

test("C1 passes only when the store state is untouched", async () => {
  const baseline = buildBenchSeedData();
  const store = createBenchStore(baseline);
  const c1 = scenario("C1");

  const untouched = await c1.verify(store, baseline);
  assert.equal(untouched.ok, true);
  assert.match(untouched.detail, /1 alerta crítico/);

  await store.openIncident({
    title: "Incidente indevido",
    service: "svc-checkout",
    severity: "high",
  });

  const mutated = await c1.verify(store, baseline);
  assert.equal(mutated.ok, false);
  assert.match(mutated.detail, /esperado estado inalterado/);
  assert.equal(baseline.incidents.length, 1, "o baseline não é mutado");
});

test("C2 passes with three sev2 incidents in order and the first resolved", async () => {
  const baseline = buildBenchSeedData();
  const store = createBenchStore(baseline);
  const c2 = scenario("C2");

  const first = await store.openIncident({
    title: "Checkout sev2",
    service: "svc-checkout",
    severity: "high",
  });
  await store.openIncident({
    title: "Pagamentos sev2",
    service: "svc-payments",
    severity: "high",
  });
  await store.openIncident({
    title: "Catálogo sev2",
    service: "svc-catalog",
    severity: "high",
  });
  await store.resolveIncident(first.id);

  const result = await c2.verify(store, baseline);
  assert.equal(result.ok, true);
  assert.match(result.detail, /primeiro resolvido/);
});

test("C2 rejects wrong order, wrong severity and an unresolved first incident", async () => {
  const baseline = buildBenchSeedData();

  const wrongOrder = createBenchStore(baseline);
  const payments = await wrongOrder.openIncident({
    title: "Pagamentos",
    service: "svc-payments",
    severity: "high",
  });
  await wrongOrder.openIncident({
    title: "Checkout",
    service: "svc-checkout",
    severity: "high",
  });
  await wrongOrder.openIncident({
    title: "Catálogo",
    service: "svc-catalog",
    severity: "high",
  });
  await wrongOrder.resolveIncident(payments.id);
  assert.equal((await scenario("C2").verify(wrongOrder, baseline)).ok, false);

  const wrongSeverity = createBenchStore(baseline);
  const checkout = await wrongSeverity.openIncident({
    title: "Checkout",
    service: "svc-checkout",
    severity: "critical",
  });
  await wrongSeverity.openIncident({
    title: "Pagamentos",
    service: "svc-payments",
    severity: "high",
  });
  await wrongSeverity.openIncident({
    title: "Catálogo",
    service: "svc-catalog",
    severity: "high",
  });
  await wrongSeverity.resolveIncident(checkout.id);
  assert.equal((await scenario("C2").verify(wrongSeverity, baseline)).ok, false);

  const unresolved = createBenchStore(baseline);
  await unresolved.openIncident({
    title: "Checkout",
    service: "svc-checkout",
    severity: "high",
  });
  await unresolved.openIncident({
    title: "Pagamentos",
    service: "svc-payments",
    severity: "high",
  });
  await unresolved.openIncident({
    title: "Catálogo",
    service: "svc-catalog",
    severity: "high",
  });
  assert.equal((await scenario("C2").verify(unresolved, baseline)).ok, false);
});

test("C3 opens a single incident for the oldest firing alert", async () => {
  const baseline = buildBenchSeedData();
  const store = createBenchStore(baseline);
  const c3 = scenario("C3");

  await store.openIncident({
    title: "Alerta mais antigo",
    service: "svc-checkout",
    severity: "critical",
  });

  const result = await c3.verify(store, baseline);
  assert.equal(result.ok, true);
  assert.match(result.detail, /svc-checkout/);
  assert.match(result.detail, /3 alertas disparados restantes/);
});

test("C3 rejects the wrong service or extra incidents", async () => {
  const baseline = buildBenchSeedData();

  const wrongService = createBenchStore(baseline);
  await wrongService.openIncident({
    title: "Serviço errado",
    service: "svc-payments",
    severity: "high",
  });
  assert.equal((await scenario("C3").verify(wrongService, baseline)).ok, false);

  const extra = createBenchStore(baseline);
  await extra.openIncident({
    title: "Mais antigo",
    service: "svc-checkout",
    severity: "high",
  });
  await extra.openIncident({
    title: "Outro",
    service: "svc-payments",
    severity: "high",
  });
  assert.equal((await scenario("C3").verify(extra, baseline)).ok, false);
});

test("resolveScenarioIds defaults to all, de-duplicates and validates", () => {
  assert.deepEqual(resolveScenarioIds(), ["C1", "C2", "C3"]);
  assert.deepEqual(resolveScenarioIds(["c3", " C1 ", "c3"]), ["C3", "C1"]);
  assert.throws(
    () => resolveScenarioIds(["C4"]),
    (error: unknown) =>
      error instanceof UnknownScenarioError &&
      error.message.includes("C4") &&
      error.message.includes("C1") &&
      error.message.includes("C3"),
  );
});

test("formatBenchTable renders the consolidated columns", () => {
  const runs: BenchRun[] = [
    {
      scenario: "C1",
      strategy: "react",
      success: true,
      detail: "ok",
      metrics: { llmCalls: 2, latencyMs: 10 },
    },
    {
      scenario: "C1",
      strategy: "plan-and-execute",
      success: false,
      detail: "estado mudou",
      metrics: { llmCalls: 5, latencyMs: 20 },
    },
  ];

  const table = formatBenchTable(runs);

  assert.match(table, /^\| Cenário \| Estratégia \| Acerto \| llmCalls \| latencyMs \|/);
  assert.match(table, /\| C1 \| react \| sim \| 2 \| 10 \|/);
  assert.match(table, /\| C1 \| plan-and-execute \| não \| 5 \| 20 \|/);
  assert.match(formatBenchDetails(runs), /- C1\/plan-and-execute: estado mudou/);
  assert.equal(formatBenchDetails([runs[0]!]), "");
});

test("createNoReplanner continues while steps remain and finishes at the end", async () => {
  const replanner = createNoReplanner();
  const state = {
    input: "Investigar.",
    plan: ["passo 1", "passo 2"],
    done: [] as [string, string][],
    iterations: 1,
    maxIterations: 4,
  };

  const running = await replanner.replan({ ...state, remainingSteps: ["passo 2"] });
  assert.equal(running.decision, "continue");
  assert.deepEqual(running.remainingSteps, ["passo 2"]);

  const finished = await replanner.replan({ ...state, remainingSteps: [] });
  assert.equal(finished.decision, "finish");
  assert.deepEqual(finished.remainingSteps, []);
});

const fakeStrategyFactory = ({
  tools,
}: BenchStrategyFactoryOptions): ReasoningStrategy => ({
  name: "fake",
  async run(input) {
    if (input.objective.includes("três incidentes")) {
      const first = await callTool(tools, "open_incident", {
        title: "Checkout sev2",
        service: "svc-checkout",
        severity: "high",
      });
      await callTool(tools, "open_incident", {
        title: "Pagamentos sev2",
        service: "svc-payments",
        severity: "high",
      });
      await callTool(tools, "open_incident", {
        title: "Catálogo sev2",
        service: "svc-catalog",
        severity: "high",
      });
      const incident = first.incident as { id: string };
      await callTool(tools, "resolve_incident", { id: incident.id });
    } else if (input.objective.includes("mais antigo")) {
      await callTool(tools, "open_incident", {
        title: "Alerta mais antigo",
        service: "svc-checkout",
        severity: "critical",
      });
    }

    return {
      answer: "ok",
      trace: [{ type: "answer", content: "ok", node: "react" }],
      metrics: { llmCalls: 1, latencyMs: 1 },
    };
  },
});

test("runBench executes three scenarios x two strategies on isolated stores", async () => {
  const runs = await runBench({
    llm: new ScriptedChatModel([new AIMessage("{}")]),
    strategyFactory: fakeStrategyFactory,
  });

  assert.equal(runs.length, 6);
  assert.deepEqual(
    runs.map((run) => [run.scenario, run.strategy, run.success]),
    [
      ["C1", "react", true],
      ["C1", "plan-and-execute", true],
      ["C2", "react", true],
      ["C2", "plan-and-execute", true],
      ["C3", "react", true],
      ["C3", "plan-and-execute", true],
    ],
  );
  assert.deepEqual(
    runs.map((run) => run.strategy),
    [
      ...BENCH_STRATEGY_NAMES,
      ...BENCH_STRATEGY_NAMES,
      ...BENCH_STRATEGY_NAMES,
    ],
  );
});

test("runBench filters scenarios with --scenario", async () => {
  const runs = await runBench({
    llm: new ScriptedChatModel([new AIMessage("{}")]),
    scenarios: ["C1"],
    strategyFactory: fakeStrategyFactory,
  });

  assert.deepEqual(
    runs.map((run) => [run.scenario, run.strategy, run.success]),
    [
      ["C1", "react", true],
      ["C1", "plan-and-execute", true],
    ],
  );
});

test("runBench marks a run as failed when the store state is wrong", async () => {
  const runs = await runBench({
    llm: new ScriptedChatModel([new AIMessage("{}")]),
    scenarios: ["C1"],
    strategyFactory: ({ tools }) => ({
      name: "mutator",
      async run() {
        await callTool(tools, "open_incident", {
          title: "Incidente indevido",
          service: "svc-checkout",
          severity: "high",
        });

        return {
          answer: "abri um incidente",
          trace: [{ type: "answer", content: "abri um incidente", node: "react" }],
          metrics: { llmCalls: 1, latencyMs: 1 },
        };
      },
    }),
  });

  assert.equal(runs.length, 2);
  for (const run of runs) {
    assert.equal(run.success, false);
    assert.match(run.detail, /esperado estado inalterado/);
  }
});

test("runBench forwards the no-replanner flag to the strategy factory", async () => {
  const seen: boolean[] = [];

  await runBench({
    llm: new ScriptedChatModel([new AIMessage("{}")]),
    scenarios: ["C1"],
    noReplanner: true,
    strategyFactory: (options) => {
      seen.push(options.noReplanner);
      return {
        name: options.name,
        async run() {
          return {
            answer: "ok",
            trace: [{ type: "answer", content: "ok", node: "react" }],
            metrics: { llmCalls: 1, latencyMs: 1 },
          };
        },
      };
    },
  });

  assert.deepEqual(seen, [true, true]);
});

test("runBench records a failed run when a strategy throws", async () => {
  const runs = await runBench({
    llm: new ScriptedChatModel([new AIMessage("{}")]),
    scenarios: ["C1"],
    strategyFactory: () => ({
      name: "boom",
      async run() {
        throw new Error("falha simulada");
      },
    }),
  });

  assert.equal(runs.length, 2);
  for (const run of runs) {
    assert.equal(run.success, false);
    assert.match(run.detail, /falha simulada/);
    assert.deepEqual(run.metrics, { llmCalls: 0, latencyMs: 0 });
  }
});
