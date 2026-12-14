import type { MessageRole } from "../store/conversation-store.js";

export interface HistoryMessage {
  role: MessageRole;
  content: string;
}

export interface PromptCompositionInput {
  history: ReadonlyArray<HistoryMessage>;
  memories: ReadonlyArray<string>;
  objective: string;
}

const ROLE_LABELS: Record<MessageRole, string> = {
  user: "Usuário",
  assistant: "Assistente",
};

/**
 * Composes history, relevant memories and the current request into one prompt.
 * Pure: inputs are never mutated and empty blocks are omitted.
 */
export function composePrompt({
  history,
  memories,
  objective,
}: PromptCompositionInput): string {
  const blocks: string[] = [];

  if (history.length > 0) {
    const lines = ["[Histórico recente da conversa]"];

    for (const message of history) {
      lines.push(`${ROLE_LABELS[message.role]}: ${message.content}`);
    }

    blocks.push(lines.join("\n"));
  }

  const facts = memories.map((fact) => fact.trim()).filter((fact) => fact.length > 0);

  if (facts.length > 0) {
    blocks.push(["[Memórias relevantes do usuário]", ...facts.map((fact) => `- ${fact}`)].join("\n"));
  }

  if (blocks.length === 0) {
    return objective;
  }

  return `${blocks.join("\n\n")}\n\n[Pedido atual]\n${objective}`;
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
