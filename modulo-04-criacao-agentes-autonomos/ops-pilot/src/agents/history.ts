import type { MessageRole } from "../store/conversation-store.js";
import { formatPrompt, type PromptCompositionInput } from "../context/context-builder.js";

export interface HistoryMessage {
  role: MessageRole;
  content: string;
}

export type { PromptCompositionInput };

/**
 * Trims facts and drops empty ones. Pure: the input array is never mutated, so
 * the prompt and its measurement see exactly the same facts.
 */
export function normalizeMemories(
  memories: ReadonlyArray<string>,
): string[] {
  return memories
    .map((fact) => fact.trim())
    .filter((fact) => fact.length > 0);
}

/**
 * Composes history, relevant memories and the current request into one prompt.
 * Pure: inputs are never mutated and empty blocks are omitted.
 */
export function composePrompt({
  history,
  memories,
  objective,
  summary,
}: PromptCompositionInput): string {
  return formatPrompt({
    summary,
    history,
    memories: normalizeMemories(memories),
    objective,
  });
}

/**
 * Composes the recent conversation history into the current objective. Pure:
 * inputs are never mutated and an empty history returns the objective as-is.
 */
export function composeHistory(
  messages: ReadonlyArray<HistoryMessage>,
  objective: string,
): string {
  return composePrompt({ history: messages, memories: [], objective });
}
