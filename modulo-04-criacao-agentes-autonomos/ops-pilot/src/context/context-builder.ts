import { z } from "zod";
import type { MessageRole } from "../store/conversation-store.js";
import { estimateTokens, type ContextBreakdown } from "./tokens.js";

/** Estimated token ceilings for the optional prompt sections. */
export interface ContextBudget {
  summary: number;
  window: number;
  memories: number;
}

export const DEFAULT_CONTEXT_BUDGET: Readonly<ContextBudget> = Object.freeze({
  summary: 200,
  window: 1200,
  memories: 300,
});

export interface ContextMessage {
  role: MessageRole;
  content: string;
}

/** A recalled memory fact with its relevance score. */
export interface ScoredMemory {
  fact: string;
  score: number;
}

export interface BuildContextInput {
  system?: string;
  summary?: string;
  history: ReadonlyArray<ContextMessage>;
  memories: ReadonlyArray<ScoredMemory>;
  objective: string;
}

export interface ContextSections {
  summary: string;
  history: ContextMessage[];
  memories: string[];
}

export interface BuiltContext {
  prompt: string;
  sections: ContextSections;
  breakdown: ContextBreakdown;
}

export interface PromptCompositionInput {
  summary?: string;
  history: ReadonlyArray<ContextMessage>;
  memories: ReadonlyArray<string>;
  objective: string;
}

const ROLE_LABELS: Record<MessageRole, string> = {
  user: "Usuário",
  assistant: "Assistente",
};

const CHARS_PER_TOKEN = 4;

const budgetValueSchema = z
  .string()
  .regex(/^\d+$/)
  .transform((raw) => Number(raw))
  .refine((value) => Number.isSafeInteger(value) && value >= 0);

/**
 * Parses a single non-negative integer ceiling from the environment, falling
 * back to the default when the value is missing or invalid. Never throws.
 */
function readBudget(raw: string | undefined, fallback: number): number {
  const parsed = budgetValueSchema.safeParse(raw);

  return parsed.success ? parsed.data : fallback;
}

/** Reads the per-section ceilings from `CONTEXT_BUDGET_*`. Pure and total. */
export function parseContextBudget(
  env: NodeJS.ProcessEnv = process.env,
): ContextBudget {
  return {
    summary: readBudget(
      env.CONTEXT_BUDGET_SUMMARY,
      DEFAULT_CONTEXT_BUDGET.summary,
    ),
    window: readBudget(env.CONTEXT_BUDGET_WINDOW, DEFAULT_CONTEXT_BUDGET.window),
    memories: readBudget(
      env.CONTEXT_BUDGET_MEMORIES,
      DEFAULT_CONTEXT_BUDGET.memories,
    ),
  };
}

/**
 * Trims the summary and caps it to the token ceiling, preserving its beginning.
 * Uses code points so `estimateTokens(result) <= budget`.
 */
export function truncateSummary(
  summary: string | undefined,
  budget: number,
): string {
  const normalized = summary?.trim() ?? "";

  if (normalized.length === 0 || budget <= 0) {
    return "";
  }

  if (estimateTokens(normalized) <= budget) {
    return normalized;
  }

  return Array.from(normalized)
    .slice(0, budget * CHARS_PER_TOKEN)
    .join("");
}

/**
 * Drops the oldest messages first, one whole message at a time, until the
 * retained window fits the ceiling. Never mutates the input array.
 */
export function selectWindow(
  history: ReadonlyArray<ContextMessage>,
  budget: number,
): ContextMessage[] {
  const retained = [...history];

  if (budget <= 0) {
    return [];
  }

  let total = retained.reduce(
    (sum, message) => sum + estimateTokens(message.content),
    0,
  );

  while (retained.length > 0 && total > budget) {
    const removed = retained.shift();
    total -= estimateTokens(removed?.content ?? "");
  }

  return retained;
}

/**
 * Normalizes memories and drops the lowest-score items first until the facts
 * fit the ceiling. Equal scores drop the later item in the received order.
 * Retained items keep their relative order. Never mutates the input array.
 */
export function selectMemories(
  memories: ReadonlyArray<ScoredMemory>,
  budget: number,
): string[] {
  if (budget <= 0) {
    return [];
  }

  const retained = memories
    .map((item) => ({ fact: item.fact.trim(), score: item.score }))
    .filter((item) => item.fact.length > 0);

  let total = retained.reduce((sum, item) => sum + estimateTokens(item.fact), 0);

  while (retained.length > 0 && total > budget) {
    let worstIndex = 0;

    for (let index = 1; index < retained.length; index += 1) {
      // Ties remove the later item first.
      if (retained[index]!.score <= retained[worstIndex]!.score) {
        worstIndex = index;
      }
    }

    const [removed] = retained.splice(worstIndex, 1);
    total -= estimateTokens(removed?.fact ?? "");
  }

  return retained.map((item) => item.fact);
}

/**
 * Formats the prompt blocks in canonical order. Empty blocks are omitted and
 * no labels or separators are added. Pure.
 */
export function formatPrompt({
  summary,
  history,
  memories,
  objective,
}: PromptCompositionInput): string {
  const blocks: string[] = [];

  const normalizedSummary = summary?.trim();
  if (normalizedSummary) {
    blocks.push(`[Resumo da conversa anterior]\n${normalizedSummary}`);
  }

  if (history.length > 0) {
    const lines = ["[Histórico recente da conversa]"];

    for (const message of history) {
      lines.push(`${ROLE_LABELS[message.role]}: ${message.content}`);
    }

    blocks.push(lines.join("\n"));
  }

  if (memories.length > 0) {
    blocks.push(
      [
        "[Memórias relevantes do usuário]",
        ...memories.map((fact) => `- ${fact}`),
      ].join("\n"),
    );
  }

  if (blocks.length === 0) {
    return objective;
  }

  return `${blocks.join("\n\n")}\n\n[Pedido atual]\n${objective}`;
}

/**
 * Builds the budgeted context prompt. System instructions and the current
 * request are never cut; optional sections are fitted independently. Pure.
 */
export function buildContext(
  input: BuildContextInput,
  budget: ContextBudget = DEFAULT_CONTEXT_BUDGET,
): BuiltContext {
  const summary = truncateSummary(input.summary, budget.summary);
  const history = selectWindow(input.history, budget.window);
  const memories = selectMemories(input.memories, budget.memories);
  const system = input.system ?? "";

  const prompt = formatPrompt({
    summary,
    history,
    memories,
    objective: input.objective,
  });

  const breakdown: ContextBreakdown = {
    system: estimateTokens(system),
    history:
      estimateTokens(summary) +
      history.reduce(
        (sum, message) => sum + estimateTokens(message.content),
        0,
      ),
    memories: memories.reduce(
      (sum, fact) => sum + estimateTokens(fact),
      0,
    ),
    request: estimateTokens(input.objective),
    total: 0,
  };

  breakdown.total =
    breakdown.system +
    breakdown.history +
    breakdown.memories +
    breakdown.request;

  return {
    prompt,
    sections: { summary, history, memories },
    breakdown,
  };
}
