import assert from "node:assert/strict";
import { test } from "node:test";
import { AIMessage } from "@langchain/core/messages";
import { InvalidIterationLimitError, InvalidPlanError } from "../agents/errors.js";
import {
  buildPlanAndExecuteGraph,
  createPlanAndExecuteStrategy,
  type Planner,
  type PlanStepResult,
  type Replanner,
  type ReplannerInput,
  type ReplannerResult,
  type StepExecutionContext,
  type StepExecutionResult,
  type StepExecutor,
  validatePlan,
} from "../agents/plan-and-execute.js";
import type { TraceEvent } from "../agents/strategy.js";
import { createAgentTools } from "../agents/tools.js";
import { InMemoryOpsStore } from "../store/in-memory.js";
import { ScriptedChatModel } from "./helpers/scripted-chat-model.js";

class ScriptedPlanner implements Planner {
  calls = 0;

  constructor(private readonly steps: string[]) {}

  async plan(): Promise<string[]> {
    this.calls += 1;
    return [...this.steps];
  }
}

class ScriptedExecutor implements StepExecutor {
  calls: string[] = [];
  contexts: StepExecutionContext[] = [];

  async execute(step: string, context: StepExecutionContext): Promise<StepExecutionResult> {
    this.calls.push(step);
    this.contexts.push(context);

    return {
      trace: [
        { type: "action" as const, tool: "list_alerts" as const, args: { status: "firing" }, node: "react" },
        { type: "observation" as const, content: `observação de ${step}`, node: "react" },
      ],
      observation: `observação de ${step}`,
    };
  }
}

class ScriptedReplanner implements Replanner {
  calls = 0;
  inputs: ReplannerInput[] = [];

  constructor(
    private readonly handler: (input: ReplannerInput, call: number) => ReplannerResult,
  ) {}

  async replan(input: ReplannerInput): Promise<ReplannerResult> {
    this.calls += 1;
    this.inputs.push(input);
    return this.handler(input, this.calls);
  }
}

test("plan-and-execute executes one step per iteration and accumulates done pairs", async () => {
  const planner = new ScriptedPlanner(["listar alertas", "abrir incidente"]);
  const executor = new ScriptedExecutor();
  const replanner = new ScriptedReplanner((input) =>
    input.remainingSteps.length === 0
      ? {
          decision: "finish",
          remainingSteps: [],
          critique: "concluído",
          answer: "Plano concluído.",
        }
      : {
          decision: "continue",
          remainingSteps: input.remainingSteps,
          critique: "seguir",
        },
  );

  const graph = buildPlanAndExecuteGraph({ planner, executor, replanner });
  const result = await graph.invoke({ input: "Cuidar do plantão.", maxIterations: 8 });

  assert.equal(planner.calls, 1);
  assert.deepEqual(executor.calls, ["listar alertas", "abrir incidente"]);
  assert.equal(executor.calls.length, 2, "executa exatamente um passo por iteração");
  assert.deepEqual(result.done, [
    ["listar alertas", "observação de listar alertas"],
    ["abrir incidente", "observação de abrir incidente"],
  ] satisfies PlanStepResult[]);
  assert.equal(executor.contexts[1]?.done.length, 1, "o executor recebe os passos concluídos");

  const types = result.trace.map((event: TraceEvent) => event.type);
  assert.equal(types[0], "plan");
  assert.ok(types.includes("action"));
  assert.ok(types.includes("observation"));
  assert.ok(types.includes("critique"));
  assert.equal(types.at(-1), "answer");
  assert.equal(result.answer, "Plano concluído.");
});

test("plan-and-execute applies replanner adjust decisions to the remaining steps", async () => {
  const planner = new ScriptedPlanner(["passo 1", "passo 2"]);
  const executor = new ScriptedExecutor();
  const replanner = new ScriptedReplanner((input, call) => {
    if (call === 1) {
      return {
        decision: "adjust",
        remainingSteps: ["passo revisado"],
        critique: "o plano mudou",
      };
    }

    return {
      decision: "finish",
      remainingSteps: input.remainingSteps,
      critique: "finalizado",
      answer: "Feito.",
    };
  });

  const graph = buildPlanAndExecuteGraph({ planner, executor, replanner });
  const result = await graph.invoke({ input: "Investigar.", maxIterations: 8 });

  assert.deepEqual(executor.calls, ["passo 1", "passo revisado"]);
  const plans = result.trace.filter((event: TraceEvent) => event.type === "plan");
  assert.equal(plans.length, 2, "o ajuste registra um novo plano");
  assert.deepEqual(
    result.done.map(([step]) => step),
    ["passo 1", "passo revisado"],
  );
});

test("plan-and-execute stops at the iteration limit and reports remaining work", async () => {
  const planner = new ScriptedPlanner(["passo 1", "passo 2", "passo 3"]);
  const executor = new ScriptedExecutor();
  const replanner = new ScriptedReplanner((input) => ({
    decision: "continue",
    remainingSteps: input.remainingSteps,
    critique: "continuar",
  }));

  const strategy = createPlanAndExecuteStrategy({ planner, executor, replanner });
  const result = await strategy.run({ objective: "Investigar." }, { maxIterations: 2 });

  assert.equal(executor.calls.length, 2);
  assert.match(result.answer, /limite de 2 passos/i);
  assert.match(result.answer, /passo 3/);
  assert.equal(result.trace.at(-1)?.type, "answer");
});

test("plan-and-execute never exceeds eight total steps", async () => {
  const steps = Array.from({ length: 12 }, (_, index) => `passo ${index + 1}`);
  const planner = new ScriptedPlanner(steps);
  const executor = new ScriptedExecutor();
  const replanner = new ScriptedReplanner((input) => ({
    decision: "continue",
    remainingSteps: input.remainingSteps,
    critique: "continuar",
  }));

  const strategy = createPlanAndExecuteStrategy({ planner, executor, replanner });
  const result = await strategy.run({ objective: "Investigar." }, { maxIterations: 8 });

  assert.equal(executor.calls.length, 8, "executa no máximo oito passos no total");
  assert.match(result.answer, /limite de 8 passos/i);

  const planEvent = result.trace.find((event: TraceEvent) => event.type === "plan");
  assert.ok(planEvent && planEvent.type === "plan");
  assert.equal(planEvent.steps.length, 8, "o plano é truncado em oito passos");
});

test("plan-and-execute finishes when the replanner says finish", async () => {
  const planner = new ScriptedPlanner(["passo 1", "passo 2"]);
  const executor = new ScriptedExecutor();
  const replanner = new ScriptedReplanner(() => ({
    decision: "finish",
    remainingSteps: [],
    critique: "não precisa continuar",
    answer: "Encerrado pelo replanner.",
  }));

  const strategy = createPlanAndExecuteStrategy({ planner, executor, replanner });
  const result = await strategy.run({ objective: "Investigar." });

  assert.equal(executor.calls.length, 1);
  assert.equal(result.answer, "Encerrado pelo replanner.");
});

test("plan-and-execute rejects invalid plans and iteration limits", async () => {
  assert.throws(() => validatePlan([]), InvalidPlanError);
  assert.throws(() => validatePlan(["a", "a"]), InvalidPlanError);

  const strategy = createPlanAndExecuteStrategy({
    planner: new ScriptedPlanner(["passo"]),
    executor: new ScriptedExecutor(),
    replanner: new ScriptedReplanner((input) => ({
      decision: "continue",
      remainingSteps: input.remainingSteps,
      critique: "ok",
    })),
  });

  await assert.rejects(
    () => strategy.run({ objective: "x" }, { maxIterations: 0 }),
    InvalidIterationLimitError,
  );
});

test("step executor allows several tool calls inside a single plan step", async () => {
  const toolCall = (index: number) =>
    new AIMessage({
      content: `Listando alertas (${index}).`,
      tool_calls: [
        {
          id: `call-${index}`,
          name: "list_alerts",
          args: { status: "firing" },
          type: "tool_call" as const,
        },
      ],
    });

  const llm = new ScriptedChatModel([
    new AIMessage(JSON.stringify({ steps: ["listar alertas em disparo"] })),
    toolCall(1),
    toolCall(2),
    toolCall(3),
    toolCall(4),
    new AIMessage("Há quatro alertas em disparo."),
    new AIMessage(
      JSON.stringify({
        decision: "finish",
        remainingSteps: [],
        critique: "passo concluído",
        answer: "Plantão listado.",
      }),
    ),
  ]);

  const strategy = createPlanAndExecuteStrategy({
    llm,
    tools: createAgentTools(new InMemoryOpsStore()),
  });

  const result = await strategy.run(
    { objective: "Liste os alertas em disparo." },
    { maxIterations: 4 },
  );

  assert.equal(result.answer, "Plantão listado.");
  assert.equal(
    result.trace.filter((event) => event.type === "action").length,
    4,
    "o executor suporta mais de duas chamadas de ferramenta no mesmo passo",
  );
});

test("model adapters plan, execute with tools and finish with scripted responses", async () => {
  const llm = new ScriptedChatModel([
    new AIMessage(JSON.stringify({ steps: ["listar alertas em disparo"] })),
    new AIMessage({
      content: "Vou listar os alertas em disparo.",
      tool_calls: [
        {
          id: "call-1",
          name: "list_alerts",
          args: { status: "firing" },
          type: "tool_call",
        },
      ],
    }),
    new AIMessage("Há três alertas em disparo."),
    new AIMessage(
      JSON.stringify({
        decision: "finish",
        remainingSteps: [],
        critique: "o passo já respondeu ao objetivo",
        answer: "Plantão priorizado.",
      }),
    ),
  ]);

  const store = new InMemoryOpsStore();
  const strategy = createPlanAndExecuteStrategy({
    llm,
    tools: createAgentTools(store),
  });

  const result = await strategy.run(
    { objective: "Priorize os alertas em disparo." },
    { maxIterations: 8 },
  );

  assert.equal(result.answer, "Plantão priorizado.");
  assert.ok(result.trace.some((event) => event.type === "plan"));
  assert.ok(
    result.trace.some((event) => event.type === "action" && event.tool === "list_alerts"),
  );
  assert.ok(result.trace.some((event) => event.type === "observation"));
  assert.ok(result.trace.some((event) => event.type === "critique"));
  assert.equal(result.trace.at(-1)?.type, "answer");
  assert.ok(result.metrics.llmCalls >= 4, "conta planner, executor e replanner");
});

test("plan-and-execute aggregates real prompt usage from planner, executor and replanner", async () => {
  const usage = (input: number, output: number) => ({
    input_tokens: input,
    output_tokens: output,
    total_tokens: input + output,
  });

  const llm = new ScriptedChatModel([
    new AIMessage({
      content: JSON.stringify({ steps: ["listar alertas em disparo"] }),
      usage_metadata: usage(30, 10),
    }),
    new AIMessage({
      content: "Há três alertas em disparo.",
      usage_metadata: usage(70, 12),
    }),
    new AIMessage({
      content: JSON.stringify({
        decision: "finish",
        remainingSteps: [],
        critique: "o passo já respondeu ao objetivo",
        answer: "Plantão priorizado.",
      }),
      usage_metadata: usage(20, 8),
    }),
  ]);

  const strategy = createPlanAndExecuteStrategy({
    llm,
    tools: createAgentTools(new InMemoryOpsStore()),
  });

  const result = await strategy.run(
    { objective: "Priorize os alertas em disparo." },
    { maxIterations: 2 },
  );

  assert.equal(result.answer, "Plantão priorizado.");
  assert.equal(result.metrics.llmCalls, 3);
  assert.deepEqual(result.usage, { promptTokens: 120 });
});

test("plan-and-execute exposes the planner prompt as the main system prompt", () => {
  const strategy = createPlanAndExecuteStrategy({
    llm: new ScriptedChatModel([new AIMessage("{}")]),
    tools: createAgentTools(new InMemoryOpsStore()),
  });

  assert.match(strategy.systemPrompt ?? "", /planejador do OpsPilot/);
});
