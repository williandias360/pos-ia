import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { UnknownStrategyError } from "./errors.js";
import { createPlanAndExecuteStrategy } from "./plan-and-execute.js";
import { createReactStrategy } from "./react.js";
import { withReflection } from "./reflection.js";
import type { ReasoningStrategy } from "./strategy.js";

export interface StrategyRegistry {
  readonly names: readonly string[];
  get(name: string): ReasoningStrategy | undefined;
  reflect(strategy: ReasoningStrategy): ReasoningStrategy;
}

export interface AgentRegistryOptions {
  llm: BaseChatModel;
  tools: StructuredToolInterface[];
}

/**
 * Builds the HTTP-facing registry. The arena keeps its own registry to avoid
 * coupling the CLI to the HTTP layer.
 */
export function createAgentRegistry(options: AgentRegistryOptions): StrategyRegistry {
  const react = createReactStrategy({ llm: options.llm, tools: options.tools });
  const planAndExecute = createPlanAndExecuteStrategy({
    llm: options.llm,
    tools: options.tools,
  });

  const strategies: Record<string, ReasoningStrategy> = {
    react,
    "plan-and-execute": planAndExecute,
    "reflect:react": withReflection(react, { llm: options.llm }),
    "reflect:plan-and-execute": withReflection(planAndExecute, { llm: options.llm }),
  };

  return {
    names: Object.keys(strategies),
    get(name) {
      return strategies[name];
    },
    reflect(strategy) {
      return withReflection(strategy, { llm: options.llm });
    },
  };
}

/**
 * Resolves a strategy name and applies reflection at most once. Pure: no
 * strategy is executed here.
 */
export function selectStrategy(
  registry: StrategyRegistry,
  name: string,
  reflect: boolean,
): ReasoningStrategy {
  const strategy = registry.get(name);

  if (!strategy) {
    throw new UnknownStrategyError(name, [...registry.names]);
  }

  if (!reflect || name.startsWith("reflect:")) {
    return strategy;
  }

  return registry.reflect(strategy);
}
