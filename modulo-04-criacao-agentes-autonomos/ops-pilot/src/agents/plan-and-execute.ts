import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import type { RunnableConfig } from "@langchain/core/runnables";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { createReactAgent } from "@langchain/langgraph/prebuilt";
import { z } from "zod";
import { InvalidIterationLimitError, InvalidPlanError } from "./errors.js";
import { buildMetrics, CountingCallbackHandler } from "./metrics.js";
import {
  applyReflectionFeedback,
  DEFAULT_MAX_ITERATIONS,
  MAX_PLAN_STEPS,
  type ReasoningStrategy,
  type RunOptions,
  type StrategyResult,
  type TraceEvent,
} from "./strategy.js";
import { messagesToTrace } from "./trace.js";

const PLANNER_PROMPT = [
  "Você é o planejador do OpsPilot.",
  "Produza uma lista curta e ordenada de passos operacionais para atingir o objetivo.",
  "Cada passo deve ser curto, executável e usar as ferramentas disponíveis:",
  "list_alerts, open_incident e resolve_incident.",
  "Não invente dados. Produza no máximo 8 passos.",
].join(" ");

const REPLANNER_PROMPT = [
  "Você é o replanejador do OpsPilot.",
  "Receba o objetivo, o plano, os passos já executados com seus resultados e os passos restantes.",
  "Decida uma ação:",
  '- "continue": seguir com os passos restantes sem mudanças;',
  '- "adjust": trocar os passos restantes por um novo conjunto;',
  '- "finish": encerrar o plano e devolver a resposta final.',
  "Quando decidir finish, preencha answer com uma resposta curta e operacional.",
  "Retorne sempre decision, remainingSteps, critique e answer (use null quando não houver resposta final).",
].join(" ");

const EXECUTOR_PROMPT = [
  "Você é o executor de um passo do plano do OpsPilot.",
  "Execute somente o passo solicitado, usando as ferramentas disponíveis quando necessário.",
  "Não antecipe passos futuros. Responda em português com o resultado operacional do passo.",
].join(" ");

/** Par [passo executado, resultado observado]. */
export type PlanStepResult = [string, string];

export type ReplannerDecision = "continue" | "adjust" | "finish";

export interface Planner {
  plan(input: string, config?: RunnableConfig): Promise<string[]>;
}

export interface StepExecutionContext {
  input: string;
  done: PlanStepResult[];
  iteration: number;
  maxIterations: number;
}

export interface StepExecutionResult {
  trace: TraceEvent[];
  observation: string;
}

export interface StepExecutor {
  execute(
    step: string,
    context: StepExecutionContext,
    config?: RunnableConfig,
  ): Promise<StepExecutionResult>;
}

export interface ReplannerInput {
  input: string;
  plan: string[];
  done: PlanStepResult[];
  remainingSteps: string[];
  iterations: number;
  maxIterations: number;
}

export interface ReplannerResult {
  decision: ReplannerDecision;
  remainingSteps: string[];
  critique: string;
  answer?: string;
}

export interface Replanner {
  replan(state: ReplannerInput, config?: RunnableConfig): Promise<ReplannerResult>;
}

export interface PlanAndExecuteGraphDependencies {
  planner: Planner;
  executor: StepExecutor;
  replanner: Replanner;
  maxSteps?: number;
}

export interface PlanAndExecuteStrategyOptions {
  llm?: BaseChatModel;
  tools?: StructuredToolInterface[];
  planner?: Planner;
  executor?: StepExecutor;
  replanner?: Replanner;
}

const planSchema = z.object({
  steps: z
    .array(z.string().trim().min(1))
    .min(1)
    .max(MAX_PLAN_STEPS)
    .describe("passos curtos, ordenados, executáveis com as ferramentas disponíveis"),
});

const replanSchema = z.object({
  decision: z
    .enum(["continue", "adjust", "finish"])
    .describe("seguir, ajustar o restante ou encerrar o plano"),
  remainingSteps: z.array(z.string().trim().min(1)).max(MAX_PLAN_STEPS),
  critique: z.string().trim().min(1),
  answer: z.string().trim().min(1).nullable(),
});

export function normalizeSteps(
  steps: string[],
  maxSteps: number,
  allowEmpty = false,
): string[] {
  const normalized = steps.map((step) => step.trim()).filter((step) => step.length > 0);

  if (normalized.length === 0 && !allowEmpty) {
    throw new InvalidPlanError("O plano deve ter ao menos um passo.");
  }

  if (new Set(normalized).size !== normalized.length) {
    throw new InvalidPlanError("O plano não pode conter passos duplicados.");
  }

  return normalized.slice(0, Math.max(0, maxSteps));
}

export function validatePlan(steps: string[], maxSteps = MAX_PLAN_STEPS): string[] {
  return normalizeSteps(steps, maxSteps, false);
}

function createModelPlanner(llm: BaseChatModel): Planner {
  const runnable = llm.withStructuredOutput(planSchema, { name: "plan" });

  return {
    async plan(input, config) {
      const result = await runnable.invoke(
        [new SystemMessage(PLANNER_PROMPT), new HumanMessage(input)],
        config,
      );

      return validatePlan(result.steps);
    },
  };
}

function createModelReplanner(llm: BaseChatModel): Replanner {
  const runnable = llm.withStructuredOutput(replanSchema, { name: "replan" });

  return {
    async replan(state, config) {
      const result = await runnable.invoke(
        [
          new SystemMessage(REPLANNER_PROMPT),
          new HumanMessage(JSON.stringify(state, null, 2)),
        ],
        config,
      );

      return {
        decision: result.decision,
        remainingSteps: result.remainingSteps,
        critique: result.critique,
        ...(result.answer ? { answer: result.answer } : {}),
      };
    },
  };
}

const STEP_EXECUTOR_RECURSION_LIMIT = 16;

function createReactStepExecutor(
  llm: BaseChatModel,
  tools: StructuredToolInterface[],
): StepExecutor {
  const agent = createReactAgent({
    llm,
    tools,
    prompt: EXECUTOR_PROMPT,
  });

  return {
    async execute(step, context, config) {
      const prompt = [
        `Objetivo geral: ${context.input}`,
        `Passos concluídos: ${
          context.done.length > 0
            ? context.done.map(([completed, result]) => `${completed} => ${result}`).join(" | ")
            : "nenhum"
        }`,
        `Passo atual (${context.iteration}/${context.maxIterations}): ${step}`,
        "Execute apenas o passo atual e informe o resultado.",
      ].join("\n");

      const result = await agent.invoke(
        { messages: [new HumanMessage(prompt)] },
        { ...config, recursionLimit: STEP_EXECUTOR_RECURSION_LIMIT },
      );
      const stepTrace = messagesToTrace(result.messages, "planExecute");
      const observation =
        [...stepTrace].reverse().find((event) => event.type === "answer")?.content ??
        "Passo concluído sem resposta textual.";
      const trace: TraceEvent[] = stepTrace.filter((event) => event.type !== "answer");
      trace.push({ type: "observation", content: observation, node: "planExecute" });

      return { trace, observation };
    },
  };
}

interface DoneState {
  done: PlanStepResult[];
  maxIterations: number;
}

function buildCompletionAnswer(state: DoneState): string {
  const last = state.done.at(-1);
  return last
    ? `Plano concluído. Último passo "${last[0]}": ${last[1]}`
    : "Plano concluído sem passos executados.";
}

function buildLimitAnswer(state: DoneState, remaining: string[]): string {
  const pending = remaining.length > 0 ? remaining.join("; ") : "nenhum";
  return `Limite de ${state.maxIterations} passos atingido. Passos restantes: ${pending}.`;
}

const PEState = Annotation.Root({
  input: Annotation<string>(),
  plan: Annotation<string[]>({
    reducer: (_current, update) => update,
    default: () => [],
  }),
  remainingSteps: Annotation<string[]>({
    reducer: (_current, update) => update,
    default: () => [],
  }),
  done: Annotation<PlanStepResult[]>({
    reducer: (current, update) => current.concat(update),
    default: () => [],
  }),
  iterations: Annotation<number>({
    reducer: (_current, update) => update,
    default: () => 0,
  }),
  maxIterations: Annotation<number>({
    reducer: (_current, update) => update,
    default: () => MAX_PLAN_STEPS,
  }),
  finished: Annotation<boolean>({
    reducer: (_current, update) => update,
    default: () => false,
  }),
  answer: Annotation<string>({
    reducer: (_current, update) => update,
    default: () => "",
  }),
  trace: Annotation<TraceEvent[]>({
    reducer: (current, update) => current.concat(update),
    default: () => [],
  }),
});

type PEStateType = typeof PEState.State;

export function buildPlanAndExecuteGraph(dependencies: PlanAndExecuteGraphDependencies) {
  const maxSteps = dependencies.maxSteps ?? MAX_PLAN_STEPS;

  const plannerNode = async (state: PEStateType, config?: RunnableConfig) => {
    const steps = validatePlan(await dependencies.planner.plan(state.input, config), maxSteps);

    return {
      plan: steps,
      remainingSteps: steps,
      trace: [{ type: "plan" as const, steps, node: "planExecute" as const }],
    };
  };

  const executorNode = async (state: PEStateType, config?: RunnableConfig) => {
    const [step, ...remainingSteps] = state.remainingSteps;

    if (!step) {
      return { finished: true };
    }

    const execution = await dependencies.executor.execute(
      step,
      {
        input: state.input,
        done: state.done,
        iteration: state.iterations + 1,
        maxIterations: state.maxIterations,
      },
      config,
    );

    return {
      remainingSteps,
      done: [[step, execution.observation]] as PlanStepResult[],
      trace: execution.trace,
      iterations: state.iterations + 1,
    };
  };

  const replannerNode = async (state: PEStateType, config?: RunnableConfig) => {
    const result = await dependencies.replanner.replan(
      {
        input: state.input,
        plan: state.plan,
        done: state.done,
        remainingSteps: state.remainingSteps,
        iterations: state.iterations,
        maxIterations: state.maxIterations,
      },
      config,
    );

    const totalCap = Math.min(maxSteps, state.maxIterations);
    const capacity = Math.max(0, totalCap - state.done.length);
    const limitReached =
      state.iterations >= state.maxIterations || state.done.length >= totalCap;

    const reportedRemaining =
      result.decision === "finish"
        ? []
        : result.decision === "adjust"
          ? normalizeSteps(result.remainingSteps, MAX_PLAN_STEPS, true)
          : state.remainingSteps;

    let remainingSteps = state.remainingSteps;
    if (result.decision === "adjust") {
      remainingSteps = normalizeSteps(result.remainingSteps, capacity, true);
    } else if (result.decision === "finish") {
      remainingSteps = [];
    } else {
      remainingSteps = state.remainingSteps;
    }

    const finished =
      result.decision === "finish" || remainingSteps.length === 0 || limitReached;
    const answer = finished
      ? limitReached && result.decision !== "finish"
        ? buildLimitAnswer(state, reportedRemaining)
        : result.answer?.trim() || buildCompletionAnswer(state)
      : "";

    const trace: TraceEvent[] = [
      { type: "critique", content: result.critique, node: "planExecute" },
    ];

    if (
      result.decision === "adjust" &&
      JSON.stringify(remainingSteps) !== JSON.stringify(state.remainingSteps)
    ) {
      trace.push({ type: "plan", steps: remainingSteps, node: "planExecute" });
    }

    if (finished) {
      trace.push({ type: "answer", content: answer, node: "planExecute" });
    }

    return { remainingSteps, finished, answer, trace };
  };

  return new StateGraph(PEState)
    .addNode("planner", plannerNode)
    .addNode("executor", executorNode)
    .addNode("replanner", replannerNode)
    .addEdge(START, "planner")
    .addEdge("planner", "executor")
    .addEdge("executor", "replanner")
    .addConditionalEdges(
      "replanner",
      (state) =>
        state.finished ||
        state.remainingSteps.length === 0 ||
        state.iterations >= state.maxIterations ||
        state.done.length >= Math.min(maxSteps, state.maxIterations)
          ? END
          : "executor",
      {
        executor: "executor",
        [END]: END,
      },
    )
    .compile();
}

export function createPlanAndExecuteStrategy(
  options: PlanAndExecuteStrategyOptions,
): ReasoningStrategy {
  if (!options.planner && !options.llm) {
    throw new Error("Planner ou llm é obrigatório para a estratégia plan-and-execute.");
  }

  if (!options.executor && (!options.llm || !options.tools)) {
    throw new Error("Executor ou llm/tools é obrigatório para a estratégia plan-and-execute.");
  }

  if (!options.replanner && !options.llm) {
    throw new Error("Replanner ou llm é obrigatório para a estratégia plan-and-execute.");
  }

  const planner = options.planner ?? createModelPlanner(options.llm!);
  const executor =
    options.executor ?? createReactStepExecutor(options.llm!, options.tools!);
  const replanner = options.replanner ?? createModelReplanner(options.llm!);
  const graph = buildPlanAndExecuteGraph({ planner, executor, replanner });

  return {
    name: "plan-and-execute",
    systemPrompt: PLANNER_PROMPT,
    async run(input, runOptions: RunOptions = {}): Promise<StrategyResult> {
      const requestedLimit = runOptions.maxIterations ?? DEFAULT_MAX_ITERATIONS;

      if (!Number.isInteger(requestedLimit) || requestedLimit < 1) {
        throw new InvalidIterationLimitError(
          "O limite de iterações deve ser um inteiro maior ou igual a 1.",
        );
      }

      const maxIterations = Math.min(requestedLimit, MAX_PLAN_STEPS);
      const startedAt = Date.now();
      const counter = new CountingCallbackHandler();
      const result = await graph.invoke(
        { input: applyReflectionFeedback(input), maxIterations },
        { callbacks: [counter], recursionLimit: 60 },
      );

      let trace = result.trace;
      const answer = result.answer?.trim() || buildCompletionAnswer(result);
      if (!trace.some((event) => event.type === "answer")) {
        trace = [...trace, { type: "answer", content: answer, node: "planExecute" }];
      }

      return {
        answer,
        trace,
        metrics: buildMetrics(counter, startedAt),
        usage: counter.usage(),
      };
    },
  };
}
