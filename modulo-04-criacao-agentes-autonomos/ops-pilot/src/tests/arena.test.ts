import assert from "node:assert/strict";
import { test } from "node:test";
import { UnknownStrategyError } from "../agents/errors.js";
import type {
  ReasoningInput,
  ReasoningStrategy,
  RunOptions,
  StrategyResult,
} from "../agents/strategy.js";
import {
  ALL_STRATEGY_NAMES,
  BASE_STRATEGY_NAMES,
  formatArenaOutput,
  REFLECTED_STRATEGY_NAMES,
  resolveStrategyNames,
  runArena,
  STRATEGY_NAMES,
  type StrategyRegistry,
} from "../services/arena-service.js";

interface RecordedCall {
  input: ReasoningInput;
  options?: RunOptions;
}

function fakeStrategy(
  name: string,
  calls: RecordedCall[],
  answer = `resposta ${name}`,
): ReasoningStrategy {
  return {
    name,
    async run(input, options) {
      calls.push({ input, options });
      const result: StrategyResult = {
        answer,
        trace: [
          { type: "thought", content: `pensando em ${name}`, node: "react" },
          { type: "answer", content: answer, node: "react" },
        ],
        metrics: { llmCalls: 2, latencyMs: 10 },
      };
      return result;
    },
  };
}

test("resolveStrategyNames defaults to registry order and de-duplicates", () => {
  const available = ["react", "plan-and-execute"];

  assert.deepEqual(resolveStrategyNames(available), available);
  assert.deepEqual(
    resolveStrategyNames(available, ["plan-and-execute", "react", "react"]),
    ["plan-and-execute", "react"],
  );
});

test("resolveStrategyNames rejects unknown strategies listing valid names", () => {
  assert.throws(
    () => resolveStrategyNames(["react"], ["bogus"]),
    (error: unknown) =>
      error instanceof UnknownStrategyError && error.message.includes("react"),
  );
});

test("runArena sends the same objective and options to every strategy", async () => {
  const calls: RecordedCall[] = [];
  const registry: StrategyRegistry = {
    react: fakeStrategy("react", calls),
    "plan-and-execute": fakeStrategy("plan-and-execute", calls),
  };

  const runs = await runArena({
    objective: "Investigar o plantão.",
    registry,
    strategies: ["react", "plan-and-execute"],
    maxIterations: 3,
  });

  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.deepEqual(call.input, { objective: "Investigar o plantão." });
    assert.deepEqual(call.options, { maxIterations: 3 });
  }
  assert.deepEqual(runs.map((run) => run.name), ["react", "plan-and-execute"]);
});

test("runArena formats answer, trace and metrics per section", async () => {
  const registry: StrategyRegistry = {
    react: fakeStrategy("react", [], "Três alertas em disparo."),
  };

  const runs = await runArena({ objective: "x", registry, strategies: ["react"] });
  const output = formatArenaOutput(runs);

  assert.match(output, /^=== react ===/);
  assert.match(output, /Resposta:\nTrês alertas em disparo\./);
  assert.match(output, /Trace:\n1\. \[react\] thought: pensando em react\n2\. \[react\] answer:/);
  assert.match(output, /Métricas:\n- chamadas de LLM: 2\n- latência: 10 ms/);
});

test("runArena validates every strategy before running any", async () => {
  const calls: RecordedCall[] = [];
  const registry: StrategyRegistry = {
    react: fakeStrategy("react", calls),
  };

  await assert.rejects(
    () => runArena({ objective: "x", registry, strategies: ["react", "bogus"] }),
    UnknownStrategyError,
  );
  assert.equal(calls.length, 0, "nenhuma estratégia deve rodar após falha de validação");
});

test("strategy names expose the base and reflected variants", () => {
  assert.deepEqual([...BASE_STRATEGY_NAMES], ["react", "plan-and-execute"]);
  assert.deepEqual([...REFLECTED_STRATEGY_NAMES], [
    "reflect:react",
    "reflect:plan-and-execute",
  ]);
  assert.deepEqual([...ALL_STRATEGY_NAMES], [
    ...BASE_STRATEGY_NAMES,
    ...REFLECTED_STRATEGY_NAMES,
  ]);
  assert.equal(STRATEGY_NAMES, BASE_STRATEGY_NAMES, "alias preserva as base como padrão");
});

test("resolveStrategyNames accepts reflected names and lists all four on failure", () => {
  assert.deepEqual(
    resolveStrategyNames([...ALL_STRATEGY_NAMES], ["reflect:react", "react", "reflect:react"]),
    ["reflect:react", "react"],
  );

  assert.throws(
    () => resolveStrategyNames([...ALL_STRATEGY_NAMES], ["reflect:bogus"]),
    (error: unknown) =>
      error instanceof UnknownStrategyError &&
      error.message.includes("reflect:bogus") &&
      error.message.includes("reflect:react") &&
      error.message.includes("reflect:plan-and-execute"),
  );
});

test("runArena runs every registry entry by default, including reflected ones", async () => {
  const calls: RecordedCall[] = [];
  const registry: StrategyRegistry = {
    react: fakeStrategy("react", calls),
    "plan-and-execute": fakeStrategy("plan-and-execute", calls),
    "reflect:react": fakeStrategy("reflect:react", calls),
    "reflect:plan-and-execute": fakeStrategy("reflect:plan-and-execute", calls),
  };

  const runs = await runArena({ objective: "Investigar.", registry });

  assert.deepEqual(
    runs.map((run) => run.name),
    [...ALL_STRATEGY_NAMES],
  );
  assert.equal(calls.length, 4);
});

test("runArena shows critique events and summed metrics for reflected strategies", async () => {
  const registry: StrategyRegistry = {
    "reflect:react": {
      name: "reflect:react",
      async run() {
        return {
          answer: "Resposta revisada.",
          trace: [
            { type: "observation", tool: "list_alerts", content: "3 alertas em disparo", node: "react" },
            { type: "critique", content: "faltou citar o alerta crítico", node: "react" },
            { type: "answer", content: "Resposta revisada.", node: "react" },
          ],
          metrics: { llmCalls: 4, latencyMs: 20 },
          reflection: { attempts: 1, approved: true, exhausted: false, feedback: "ok" },
        };
      },
    },
  };

  const runs = await runArena({ objective: "x", registry, strategies: ["reflect:react"] });
  const output = formatArenaOutput(runs);

  assert.match(output, /^=== reflect:react ===/);
  assert.match(output, /critique: faltou citar o alerta crítico/);
  assert.match(output, /chamadas de LLM: 4/);
});
