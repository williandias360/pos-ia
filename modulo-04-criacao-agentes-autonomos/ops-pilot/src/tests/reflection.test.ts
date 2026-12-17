import assert from "node:assert/strict";
import { test } from "node:test";
import { AIMessage } from "@langchain/core/messages";
import { CriticOutputError, InvalidReflectionLimitError } from "../agents/errors.js";
import { createPlanAndExecuteStrategy } from "../agents/plan-and-execute.js";
import type { Planner, Replanner, StepExecutor } from "../agents/plan-and-execute.js";
import { createReactStrategy } from "../agents/react.js";
import {
  ModelCritic,
  observationsOf,
  sumMetrics,
  withReflection,
} from "../agents/reflection.js";
import {
  applyReflectionFeedback,
  type ReasoningInput,
  type ReasoningStrategy,
  type RunMetrics,
  type RunOptions,
  type StrategyResult,
  type TraceEvent,
} from "../agents/strategy.js";
import { createAgentTools } from "../agents/tools.js";
import type { TokenUsage } from "../context/tokens.js";
import { InMemoryOpsStore } from "../store/in-memory.js";
import { ScriptedChatModel } from "./helpers/scripted-chat-model.js";
import { ScriptedCritic } from "./helpers/scripted-critic.js";

const BASE_METRICS: RunMetrics = { llmCalls: 2, latencyMs: 5 };

function answerOf(trace: TraceEvent[]): string {
  for (let index = trace.length - 1; index >= 0; index -= 1) {
    const event = trace[index];
    if (event?.type === "answer") {
      return event.content;
    }
  }

  return "";
}

function baseTrace(answer: string, observation = "3 alertas em disparo"): TraceEvent[] {
  return [
    { type: "thought", content: "vou consultar os alertas", node: "react" },
    { type: "action", tool: "list_alerts", args: { status: "firing" }, node: "react" },
    { type: "observation", tool: "list_alerts", content: observation, node: "react" },
    { type: "answer", content: answer, node: "react" },
  ];
}

class ScriptedStrategy implements ReasoningStrategy {
  readonly inputs: ReasoningInput[] = [];
  readonly optionCalls: (RunOptions | undefined)[] = [];

  constructor(
    readonly name: string,
    private readonly traces: TraceEvent[][],
    private readonly metrics: RunMetrics = BASE_METRICS,
    private readonly usage?: TokenUsage,
    readonly systemPrompt?: string,
  ) {}

  async run(input: ReasoningInput, options?: RunOptions): Promise<StrategyResult> {
    this.inputs.push(input);
    this.optionCalls.push(options);
    const index = Math.min(this.inputs.length - 1, this.traces.length - 1);
    const trace = (this.traces[index] ?? this.traces[0]!).map((event) => ({ ...event }));

    return {
      answer: answerOf(trace),
      trace,
      metrics: { ...this.metrics },
      ...(this.usage ? { usage: { ...this.usage } } : {}),
    };
  }
}

function scriptedLlm(): ScriptedChatModel {
  return new ScriptedChatModel([new AIMessage("{}")]);
}

test("applyReflectionFeedback appends actionable feedback without mutating the input", () => {
  const input: ReasoningInput = {
    objective: "Investigar o plantão.",
    context: { reflectionFeedback: "faltou citar o alerta crítico", reflectionAttempt: 2 },
  };

  const prompt = applyReflectionFeedback(input);

  assert.match(prompt, /^Investigar o plantão\./);
  assert.match(prompt, /\[Reflexão anterior — tentativa 2\]/);
  assert.match(prompt, /faltou citar o alerta crítico/);
  assert.match(prompt, /Corrija a resposta considerando as observações das ferramentas\./);
  assert.equal(input.objective, "Investigar o plantão.");
  assert.deepEqual(input.context, {
    reflectionFeedback: "faltou citar o alerta crítico",
    reflectionAttempt: 2,
  });
});

test("applyReflectionFeedback returns the objective unchanged without feedback", () => {
  assert.equal(applyReflectionFeedback({ objective: "x" }), "x");
  assert.equal(
    applyReflectionFeedback({ objective: "x", context: { reflectionFeedback: "   " } }),
    "x",
  );
  assert.equal(
    applyReflectionFeedback({ objective: "x", context: { reflectionFeedback: 42 } }),
    "x",
  );
});

test("reflection summary helpers expose their domain codes", () => {
  assert.equal(new InvalidReflectionLimitError("x").code, "INVALID_REFLECTION_LIMIT");
  assert.equal(new CriticOutputError("x").code, "CRITIC_OUTPUT_ERROR");
});

test("observationsOf and sumMetrics are pure and deterministic", () => {
  const trace = baseTrace("resposta");
  const observations = observationsOf(trace);

  assert.deepEqual(observations, [
    { tool: "list_alerts", content: "3 alertas em disparo" },
  ]);
  assert.deepEqual(sumMetrics({ llmCalls: 1, latencyMs: 2 }, { llmCalls: 3, latencyMs: 4 }), {
    llmCalls: 4,
    latencyMs: 6,
  });
  assert.deepEqual(trace, baseTrace("resposta"), "o trace original não é mutado");
});

test("reflection approves the first answer without regenerating", async () => {
  const strategy = new ScriptedStrategy("fake", [baseTrace("resposta base")]);
  const critic = new ScriptedCritic([
    { approved: true, feedback: "sustentada pelas observações", metrics: { llmCalls: 1, latencyMs: 3 } },
  ]);
  const reflected = withReflection(strategy, { llm: scriptedLlm(), critic });

  const result = await reflected.run({ objective: "Investigar." });

  assert.equal(reflected.name, "reflect:fake");
  assert.equal(strategy.inputs.length, 1, "não regenera quando aprovado");
  assert.equal(critic.contexts.length, 1);
  assert.equal(result.answer, "resposta base");
  assert.deepEqual(result.reflection, {
    attempts: 1,
    approved: true,
    exhausted: false,
    feedback: "sustentada pelas observações",
  });
  assert.deepEqual(result.metrics, { llmCalls: 3, latencyMs: 8 });
  const last = result.trace.at(-1);
  assert.equal(last?.type, "answer");
  assert.equal(last?.type === "answer" ? last.content : undefined, "resposta base");
});

test("reflection regenerates with feedback and stops on approval", async () => {
  const strategy = new ScriptedStrategy("fake", [
    baseTrace("primeira resposta"),
    baseTrace("resposta corrigida", "3 alertas em disparo, 1 crítico"),
  ]);
  const critic = new ScriptedCritic([
    { approved: false, feedback: "faltou citar o alerta crítico", metrics: { llmCalls: 1, latencyMs: 2 } },
    { approved: true, feedback: "agora está sustentada", metrics: { llmCalls: 1, latencyMs: 2 } },
  ]);
  const reflected = withReflection(strategy, { llm: scriptedLlm(), critic });

  const result = await reflected.run({ objective: "Investigar." }, { maxIterations: 5 });

  assert.equal(strategy.inputs.length, 2);
  assert.deepEqual(strategy.inputs[1]?.context, {
    reflectionFeedback: "faltou citar o alerta crítico",
    reflectionAttempt: 1,
  });
  assert.deepEqual(strategy.optionCalls[1], { maxIterations: 5 });
  assert.equal(critic.contexts.length, 2);
  assert.equal(critic.contexts[1]?.previousFeedback, "faltou citar o alerta crítico");

  assert.equal(result.answer, "resposta corrigida");
  assert.deepEqual(result.reflection, {
    attempts: 2,
    approved: true,
    exhausted: false,
    feedback: "agora está sustentada",
  });
  assert.deepEqual(result.metrics, { llmCalls: 6, latencyMs: 14 });

  const types = result.trace.map((event) => event.type);
  assert.deepEqual(types, [
    "thought",
    "action",
    "observation",
    "answer",
    "critique",
    "thought",
    "action",
    "observation",
    "answer",
    "critique",
    "answer",
  ]);
  assert.deepEqual(
    result.trace.filter((event) => event.type === "critique").map((event) => event.content),
    ["faltou citar o alerta crítico", "agora está sustentada"],
  );
});

test("reflection stops at maxReflections and reports exhaustion", async () => {
  const strategy = new ScriptedStrategy("fake", [
    baseTrace("primeira"),
    baseTrace("segunda"),
    baseTrace("terceira"),
  ]);
  const critic = new ScriptedCritic([
    { approved: false, feedback: "ainda falta evidência" },
    { approved: false, feedback: "continua sem evidência" },
  ]);
  const reflected = withReflection(strategy, {
    llm: scriptedLlm(),
    critic,
    maxReflections: 2,
  });

  const result = await reflected.run({ objective: "Investigar." });

  assert.equal(strategy.inputs.length, 2, "uma regeneração para maxReflections=2");
  assert.equal(critic.contexts.length, 2);
  assert.equal(result.answer, "segunda");
  assert.deepEqual(result.reflection, {
    attempts: 2,
    approved: false,
    exhausted: true,
    feedback: "continua sem evidência",
  });
});

test("maxReflections zero returns the base result untouched", async () => {
  const strategy = new ScriptedStrategy("fake", [baseTrace("resposta base")]);
  const critic = new ScriptedCritic([{ approved: false, feedback: "não avaliado" }]);
  const reflected = withReflection(strategy, {
    llm: scriptedLlm(),
    critic,
    maxReflections: 0,
  });

  const input = { objective: "Investigar." };
  const result = await reflected.run(input);

  assert.equal(critic.contexts.length, 0, "o crítico não é chamado");
  assert.equal(strategy.inputs.length, 1);
  assert.equal(result.answer, "resposta base");
  assert.equal(result.reflection, undefined);
  assert.deepEqual(result.trace, baseTrace("resposta base"));
});

test("reflection rejects invalid limits at construction time", () => {
  const strategy = new ScriptedStrategy("fake", [baseTrace("x")]);
  const llm = scriptedLlm();

  assert.throws(
    () => withReflection(strategy, { llm, maxReflections: -1 }),
    InvalidReflectionLimitError,
  );
  assert.throws(
    () => withReflection(strategy, { llm, maxReflections: 1.5 }),
    InvalidReflectionLimitError,
  );
  assert.throws(
    () => withReflection(strategy, { llm, maxReflections: Number.NaN }),
    InvalidReflectionLimitError,
  );
});

test("ModelCritic wraps malformed verdicts in CriticOutputError", async () => {
  const strategy = new ScriptedStrategy("fake", [baseTrace("resposta")]);
  const invalidJson = new ScriptedChatModel([new AIMessage("isto não é json")]);
  const reflected = withReflection(strategy, {
    llm: invalidJson,
    critic: new ModelCritic(invalidJson),
  });

  await assert.rejects(() => reflected.run({ objective: "x" }), CriticOutputError);

  const invalidShape = new ScriptedChatModel([
    new AIMessage(JSON.stringify({ approved: "sim" })),
  ]);
  const reflectedShape = withReflection(strategy, {
    llm: invalidShape,
    critic: new ModelCritic(invalidShape),
  });

  await assert.rejects(() => reflectedShape.run({ objective: "x" }), CriticOutputError);
});

test("ModelCritic evaluates only the observations from the trace", async () => {
  const llm = new ScriptedChatModel([
    new AIMessage(JSON.stringify({ approved: true, feedback: "ok" })),
  ]);
  const critic = new ModelCritic(llm);

  const verdict = await critic.critique({
    objective: "Investigar o plantão.",
    answer: "Há 3 alertas.",
    observations: [{ tool: "list_alerts", content: "3 alertas em disparo" }],
    attempt: 1,
  });

  assert.equal(verdict.approved, true);
  assert.equal(verdict.feedback, "ok");
  assert.equal(verdict.metrics.llmCalls, 1);

  const prompt = llm.received[0]
    ?.map((message) => (typeof message.content === "string" ? message.content : ""))
    .join("\n");

  assert.match(prompt ?? "", /Pedido: Investigar o plantão\./);
  assert.match(prompt ?? "", /Observações: 1\. \[list_alerts\] 3 alertas em disparo/);
  assert.match(prompt ?? "", /Resposta: Há 3 alertas\./);
});

test("react strategy receives the reflection feedback on regeneration", async () => {
  const store = new InMemoryOpsStore();
  const llm = new ScriptedChatModel([
    new AIMessage({
      content: "Vou listar os alertas.",
      tool_calls: [
        { id: "call-1", name: "list_alerts", args: { status: "firing" }, type: "tool_call" },
      ],
    }),
    new AIMessage("Há 3 alertas em disparo."),
    new AIMessage({
      content: "Vou listar os alertas novamente.",
      tool_calls: [
        { id: "call-2", name: "list_alerts", args: { status: "firing" }, type: "tool_call" },
      ],
    }),
    new AIMessage("Corrigido: há 3 alertas em disparo, 1 crítico."),
  ]);
  const critic = new ScriptedCritic([
    { approved: false, feedback: "faltou citar o alerta crítico", metrics: { llmCalls: 1, latencyMs: 0 } },
    { approved: true, feedback: "agora está sustentada", metrics: { llmCalls: 1, latencyMs: 0 } },
  ]);
  const reflected = withReflection(
    createReactStrategy({ llm, tools: createAgentTools(store) }),
    { llm, critic },
  );

  const result = await reflected.run({ objective: "Quantos alertas estão disparando?" });

  assert.equal(result.answer, "Corrigido: há 3 alertas em disparo, 1 crítico.");
  assert.equal(result.metrics.llmCalls, 6, "base + crítico + regeneração + crítico");
  assert.ok(
    llm.received.some((messages) =>
      messages.some(
        (message) =>
          typeof message.content === "string" && message.content.includes("Reflexão anterior"),
      ),
    ),
    "o feedback chega ao modelo da base",
  );
});

test("any strategy keeps its contract when decorated", async () => {
  const strategy = new ScriptedStrategy("fake", [baseTrace("resposta")]);
  const reflected = withReflection(strategy, {
    llm: scriptedLlm(),
    critic: new ScriptedCritic([{ approved: true, feedback: "ok" }]),
  });

  const input = { objective: "Investigar.", context: { origem: "teste" } };
  const options = { maxIterations: 3 };
  await reflected.run(input, options);

  assert.equal(reflected.name, "reflect:fake");
  assert.deepEqual(strategy.inputs[0], input);
  assert.deepEqual(strategy.optionCalls[0], options);
});

test("reflection over plan-and-execute preserves the plan trace", async () => {
  const planner: Planner = {
    async plan() {
      return ["listar alertas em disparo", "resumir o plantão"];
    },
  };
  const executor: StepExecutor = {
    async execute(step) {
      return {
        trace: [
          { type: "action", tool: "list_alerts", args: { status: "firing" }, node: "react" },
          { type: "observation", tool: "list_alerts", content: `observação de ${step}`, node: "react" },
        ],
        observation: `observação de ${step}`,
      };
    },
  };
  const replanner: Replanner = {
    async replan() {
      return {
        decision: "finish",
        remainingSteps: [],
        critique: "plano concluído",
        answer: "Resposta do plano.",
      };
    },
  };
  const base = createPlanAndExecuteStrategy({ planner, executor, replanner });
  const critic = new ScriptedCritic([{ approved: true, feedback: "sustentada" }]);
  const reflected = withReflection(base, { llm: scriptedLlm(), critic });

  const result = await reflected.run({ objective: "Investigar." }, { maxIterations: 4 });

  assert.equal(reflected.name, "reflect:plan-and-execute");
  assert.equal(result.answer, "Resposta do plano.");
  assert.deepEqual(result.reflection, {
    attempts: 1,
    approved: true,
    exhausted: false,
    feedback: "sustentada",
  });

  const types = result.trace.map((event) => event.type);
  assert.ok(types.includes("plan"), "o plano é preservado");
  assert.ok(types.includes("action"), "as ações são preservadas");
  assert.ok(types.includes("observation"), "as observações são preservadas");
  assert.ok(
    result.trace.some(
      (event) =>
        event.type === "observation" && event.content === "observação de listar alertas em disparo",
    ),
  );
  assert.equal(result.trace.at(-1)?.type, "answer");
});

test("reflection sums real usage across base, critic and regeneration", async () => {
  const strategy = new ScriptedStrategy(
    "fake",
    [baseTrace("primeira resposta"), baseTrace("resposta corrigida")],
    BASE_METRICS,
    { promptTokens: 100 },
  );
  const critic = new ScriptedCritic([
    { approved: false, feedback: "faltou citar o alerta crítico", usage: { promptTokens: 10 } },
    { approved: true, feedback: "agora está sustentada", usage: { promptTokens: 20 } },
  ]);
  const reflected = withReflection(strategy, { llm: scriptedLlm(), critic });

  const result = await reflected.run({ objective: "Investigar." });

  assert.deepEqual(result.usage, { promptTokens: 230 });
});

test("reflection sums usage of the first answer and its approval", async () => {
  const strategy = new ScriptedStrategy(
    "fake",
    [baseTrace("resposta base")],
    BASE_METRICS,
    { promptTokens: 50 },
  );
  const critic = new ScriptedCritic([
    { approved: true, feedback: "sustentada", usage: { promptTokens: 10 } },
  ]);
  const reflected = withReflection(strategy, { llm: scriptedLlm(), critic });

  const result = await reflected.run({ objective: "Investigar." });

  assert.equal(strategy.inputs.length, 1);
  assert.deepEqual(result.usage, { promptTokens: 60 });
});

test("reflection reports null usage when no call reports tokens", async () => {
  const strategy = new ScriptedStrategy("fake", [baseTrace("resposta")]);
  const critic = new ScriptedCritic([{ approved: true, feedback: "ok" }]);
  const reflected = withReflection(strategy, { llm: scriptedLlm(), critic });

  const result = await reflected.run({ objective: "Investigar." });

  assert.deepEqual(result.usage, { promptTokens: null });
});

test("ModelCritic reports the real prompt usage of its own call", async () => {
  const llm = new ScriptedChatModel([
    new AIMessage({
      content: JSON.stringify({ approved: true, feedback: "ok" }),
      usage_metadata: { input_tokens: 33, output_tokens: 4, total_tokens: 37 },
    }),
  ]);
  const critic = new ModelCritic(llm);

  const verdict = await critic.critique({
    objective: "Investigar o plantão.",
    answer: "Há 3 alertas.",
    observations: [{ content: "3 alertas em disparo" }],
    attempt: 1,
  });

  assert.deepEqual(verdict.usage, { promptTokens: 33 });
});

test("reflection inherits the main system prompt of the base strategy", () => {
  const strategy = new ScriptedStrategy(
    "fake",
    [baseTrace("resposta")],
    BASE_METRICS,
    undefined,
    "Instrução principal do fake.",
  );
  const reflected = withReflection(strategy, { llm: scriptedLlm() });
  const withoutPrompt = withReflection(
    new ScriptedStrategy("fake", [baseTrace("resposta")]),
    { llm: scriptedLlm() },
  );

  assert.equal(reflected.systemPrompt, "Instrução principal do fake.");
  assert.equal(withoutPrompt.systemPrompt, undefined);
});
