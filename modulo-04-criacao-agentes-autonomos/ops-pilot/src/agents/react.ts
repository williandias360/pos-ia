import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { HumanMessage, type BaseMessage } from "@langchain/core/messages";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { GraphRecursionError } from "@langchain/langgraph";
import { createReactAgent } from "@langchain/langgraph/prebuilt";
import {
  InvalidIterationLimitError,
  IterationLimitError,
} from "./errors.js";
import { buildMetrics, CountingCallbackHandler } from "./metrics.js";
import {
  applyReflectionFeedback,
  DEFAULT_MAX_ITERATIONS,
  type ReasoningStrategy,
  type RunOptions,
  type StrategyResult,
  type TraceEvent,
} from "./strategy.js";
import { messagesToTrace } from "./trace.js";

const SYSTEM_PROMPT = [
  "Você é o OpsPilot, um copiloto de plantão que gerencia alertas e incidentes de produção.",
  "Use as ferramentas disponíveis para consultar alertas, abrir incidentes e resolver incidentes.",
  "Antes de agir, pense no estado atual do plantão. Não invente alertas nem incidentes.",
  "Responda em português, de forma curta e operacional, explicando as ações tomadas.",
].join(" ");

export interface ReactStrategyOptions {
  llm: BaseChatModel;
  tools: StructuredToolInterface[];
  prompt?: string;
}

function isIterationLimitError(error: unknown): boolean {
  if (error instanceof IterationLimitError || error instanceof GraphRecursionError) {
    return true;
  }

  if (
    error instanceof Error &&
    (error.cause instanceof IterationLimitError || error.cause instanceof GraphRecursionError)
  ) {
    return true;
  }

  return false;
}

function finalAnswer(trace: TraceEvent[]): string | undefined {
  for (let index = trace.length - 1; index >= 0; index -= 1) {
    const event = trace[index];
    if (event?.type === "answer") {
      return event.content;
    }
  }

  return undefined;
}

export function createReactStrategy(options: ReactStrategyOptions): ReasoningStrategy {
  const agent = createReactAgent({
    llm: options.llm,
    tools: options.tools,
    prompt: options.prompt ?? SYSTEM_PROMPT,
  });

  return {
    name: "react",
    systemPrompt: options.prompt ?? SYSTEM_PROMPT,
    async run(input, runOptions: RunOptions = {}): Promise<StrategyResult> {
      const maxIterations = runOptions.maxIterations ?? DEFAULT_MAX_ITERATIONS;

      if (!Number.isInteger(maxIterations) || maxIterations < 1) {
        throw new InvalidIterationLimitError(
          "O limite de iterações deve ser um inteiro maior ou igual a 1.",
        );
      }

      const startedAt = Date.now();
      const counter = new CountingCallbackHandler();
      let messages: BaseMessage[] = [];
      let limitReached = false;

      try {
        const stream = await agent.stream(
          { messages: [new HumanMessage(applyReflectionFeedback(input))] },
          {
            streamMode: "values",
            callbacks: [counter],
            recursionLimit: maxIterations * 2 + 1,
          },
        );

        for await (const snapshot of stream) {
          const candidate = (snapshot as { messages?: BaseMessage[] }).messages;
          if (candidate) {
            messages = candidate;
          }
        }
      } catch (error) {
        if (!isIterationLimitError(error)) {
          throw error;
        }

        limitReached = true;
      }

      const converted = messagesToTrace(messages, "react");
      const trace: TraceEvent[] = converted.filter(
        (event) => event.type !== "answer",
      );
      const answer = limitReached
        ? `Limite de iterações (${maxIterations}) atingido antes de uma resposta final.`
        : finalAnswer(converted) ?? "Sem resposta final do modelo.";

      trace.push({ type: "answer", content: answer, node: "react" });

      return {
        answer,
        trace,
        metrics: buildMetrics(counter, startedAt),
        usage: counter.usage(),
      };
    },
  };
}
