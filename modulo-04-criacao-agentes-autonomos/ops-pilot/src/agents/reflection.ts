import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { z } from "zod";
import { CriticOutputError, InvalidReflectionLimitError } from "./errors.js";
import { buildMetrics, CountingCallbackHandler } from "./metrics.js";
import { sumUsage, type TokenUsage } from "../context/tokens.js";
import {
  DEFAULT_MAX_REFLECTIONS,
  type ReasoningInput,
  type ReasoningStrategy,
  type ReflectionSummary,
  type RunMetrics,
  type RunOptions,
  type StrategyResult,
  type ToolName,
  type TraceEvent,
} from "./strategy.js";

const CRITIC_PROMPT = [
  "Você é o crítico do OpsPilot.",
  "Avalie a resposta atual APENAS contra as observações do trace e o pedido do usuário.",
  "Não presuma dados que não apareçam nas observações.",
  "Se não houver observações, registre a ausência de evidências no feedback.",
  "Aprove somente se a resposta for sustentada pelas observações.",
  "Se reprovar, o feedback deve ser específico e acionável.",
].join(" ");

export const critiqueSchema = z.object({
  approved: z
    .boolean()
    .describe("true somente se a resposta for sustentada pelas observações do trace"),
  feedback: z
    .string()
    .trim()
    .min(1)
    .describe(
      "Se reprovado: o que corrigir, em específico e acionável. Se aprovado: confirmação curta.",
    ),
});

export interface CritiqueObservation {
  tool?: ToolName;
  content: string;
}

export interface CritiqueContext {
  objective: string;
  answer: string;
  observations: CritiqueObservation[];
  previousFeedback?: string;
  attempt: number;
}

export interface CritiqueResult {
  approved: boolean;
  feedback: string;
  metrics: RunMetrics;
  /** Real prompt usage of the critic call, when the runtime reports it. */
  usage?: TokenUsage;
}

export interface Critic {
  critique(context: CritiqueContext): Promise<CritiqueResult>;
}

export interface ReflectionOptions {
  llm: BaseChatModel;
  critic?: Critic;
  maxReflections?: number;
}

/** Extracts the tool observations a critic is allowed to reason about. */
export function observationsOf(trace: TraceEvent[]): CritiqueObservation[] {
  const observations: CritiqueObservation[] = [];

  for (const event of trace) {
    if (event.type === "observation") {
      observations.push({
        content: event.content,
        ...(event.tool ? { tool: event.tool } : {}),
      });
    }
  }

  return observations;
}

/** Sums metrics without counting anything twice. */
export function sumMetrics(...metrics: RunMetrics[]): RunMetrics {
  return metrics.reduce<RunMetrics>(
    (total, item) => ({
      llmCalls: total.llmCalls + item.llmCalls,
      latencyMs: total.latencyMs + item.latencyMs,
    }),
    { llmCalls: 0, latencyMs: 0 },
  );
}

function buildCritiquePrompt(context: CritiqueContext): string {
  const observations =
    context.observations.length > 0
      ? context.observations
          .map((observation, index) => {
            const tool = observation.tool ? `[${observation.tool}] ` : "";
            return `${index + 1}. ${tool}${observation.content}`;
          })
          .join("\n")
      : "(nenhuma observação de ferramenta registrada)";

  const previous = context.previousFeedback
    ? `\nFeedback anterior: ${context.previousFeedback}`
    : "";

  return [
    `Pedido: ${context.objective}`,
    `Observações: ${observations}`,
    `Resposta: ${context.answer}`,
    `Tentativa: ${context.attempt}${previous}`,
  ].join("\n");
}

export class ModelCritic implements Critic {
  private readonly runnable;

  constructor(private readonly llm: BaseChatModel) {
    this.runnable = llm.withStructuredOutput(critiqueSchema, { name: "critique" });
  }

  async critique(context: CritiqueContext): Promise<CritiqueResult> {
    const counter = new CountingCallbackHandler();
    const startedAt = Date.now();
    let verdict: unknown;

    try {
      verdict = await this.runnable.invoke(
        [new SystemMessage(CRITIC_PROMPT), new HumanMessage(buildCritiquePrompt(context))],
        { callbacks: [counter] },
      );
    } catch (error) {
      throw new CriticOutputError(
        "O crítico não produziu um veredito válido.",
        { cause: error },
      );
    }

    const parsed = critiqueSchema.safeParse(verdict);

    if (!parsed.success) {
      const details = parsed.error.issues
        .map((issue) => `${issue.path.join(".") || "veredito"}: ${issue.message}`)
        .join("; ");
      throw new CriticOutputError(`O crítico retornou um veredito inválido. ${details}`);
    }

    return {
      approved: parsed.data.approved,
      feedback: parsed.data.feedback,
      metrics: buildMetrics(counter, startedAt),
      usage: counter.usage(),
    };
  }
}

function finalizeTrace(trace: TraceEvent[], answer: string): TraceEvent[] {
  const last = trace.at(-1);

  if (last?.type === "answer" && last.content === answer) {
    return trace;
  }

  return [...trace, { type: "answer", content: answer, node: "reflect" }];
}

function buildReflectionInput(
  input: ReasoningInput,
  feedback: string,
  attempt: number,
): ReasoningInput {
  return {
    ...input,
    context: {
      ...(input.context ?? {}),
      reflectionFeedback: feedback,
      reflectionAttempt: attempt,
    },
  };
}

/**
 * Decorates any reasoning strategy with a critic loop. The critic runs at most
 * `maxReflections` times; a rejection regenerates the base with the feedback
 * while budget remains. `maxReflections = 0` disables reflection entirely.
 */
export function withReflection(
  strategy: ReasoningStrategy,
  options: ReflectionOptions,
): ReasoningStrategy {
  const maxReflections = options.maxReflections ?? DEFAULT_MAX_REFLECTIONS;

  if (!Number.isInteger(maxReflections) || maxReflections < 0) {
    throw new InvalidReflectionLimitError(
      "O número máximo de reflexões deve ser um inteiro maior ou igual a 0.",
    );
  }

  const critic = options.critic ?? new ModelCritic(options.llm);

  return {
    name: `reflect:${strategy.name}`,
    ...(strategy.systemPrompt ? { systemPrompt: strategy.systemPrompt } : {}),

    async run(input, runOptions: RunOptions = {}): Promise<StrategyResult> {
      if (maxReflections === 0) {
        return strategy.run(input, runOptions);
      }

      let result = await strategy.run(input, runOptions);
      const trace: TraceEvent[] = [...result.trace];
      let metrics = result.metrics;
      let usage = result.usage;
      let attempts = 0;
      let approved = false;
      let exhausted = false;
      let lastFeedback: string | undefined;

      while (!approved && attempts < maxReflections) {
        attempts += 1;

        const verdict = await critic.critique({
          objective: input.objective,
          answer: result.answer,
          observations: observationsOf(result.trace),
          ...(lastFeedback ? { previousFeedback: lastFeedback } : {}),
          attempt: attempts,
        });

        metrics = sumMetrics(metrics, verdict.metrics);
        usage = sumUsage(usage, verdict.usage);
        lastFeedback = verdict.feedback;
        trace.push({ type: "critique", content: verdict.feedback, node: "reflect" });

        if (verdict.approved) {
          approved = true;
          break;
        }

        if (attempts >= maxReflections) {
          exhausted = true;
          break;
        }

        result = await strategy.run(
          buildReflectionInput(input, verdict.feedback, attempts),
          runOptions,
        );
        metrics = sumMetrics(metrics, result.metrics);
        usage = sumUsage(usage, result.usage);
        trace.push(...result.trace);
      }

      const reflection: ReflectionSummary = {
        attempts,
        approved,
        exhausted,
        ...(lastFeedback ? { feedback: lastFeedback } : {}),
      };

      return {
        answer: result.answer,
        trace: finalizeTrace(trace, result.answer),
        metrics,
        reflection,
        ...(usage ? { usage } : {}),
      };
    },
  };
}
