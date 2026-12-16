import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { BaseMessage } from "@langchain/core/messages";
import { estimateTokens } from "../context/tokens.js";
import { SummarizationFailedError } from "../agents/errors.js";
import { containsSecret } from "../learning/secrets.js";
import {
  HISTORY_WINDOW,
  type ConversationStore,
  type ConversationSummary,
  type Message,
} from "../store/conversation-store.js";
import {
  emitSummarize,
  type EventWriter,
  type SummarizeEventCallback,
} from "../types/summarize-events.js";

export const SUMMARY_BATCH_SIZE = 8;
export const MAX_SUMMARY_TOKENS = 150;
export const DEFAULT_SUMMARIZATION_TIMEOUT_MS = 15_000;

/** User-requested summary instructions, with obvious spelling errors corrected. */
export const SUMMARIZER_PROMPT =
  "Comprima o trecho de conversa a seguir em no máximo 150 tokens, preservando obrigatoriamente: decisões tomadas, fatos estabelecidos (nomes, datas, prazos, preferências), incidentes abertos/resolvidos e pendências abertas. Descarte cumprimentos e conversa social. Se houver resumo anterior, incorpore-o ao resumo atual. Não reproduza credenciais, segredos ou dados pessoais sensíveis. Responda só com o resumo em tópicos telegráficos.";

export interface SummarizationOptions {
  store: ConversationStore;
  conversationId: string;
  llm: BaseChatModel;
  onEmit?: SummarizeEventCallback;
  writeEvent?: EventWriter;
  now?: () => string;
  timeoutMs?: number;
}

const conversationLocks = new Map<string, Promise<void>>();
const failedAttemptThrough = new Map<string, number>();

async function withConversationLock<T>(
  conversationId: string,
  operation: () => Promise<T>,
): Promise<T> {
  const previous = conversationLocks.get(conversationId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  conversationLocks.set(conversationId, current);
  await previous;
  try {
    return await operation();
  } finally {
    release();
    if (conversationLocks.get(conversationId) === current) {
      conversationLocks.delete(conversationId);
    }
  }
}

function messageLabel(message: Message): string {
  return message.role === "user" ? "Usuário" : "Assistente";
}

function safeMessageContent(content: string): string {
  if (containsSecret(content)) return "[conteúdo sensível omitido]";
  return content.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email omitido]");
}

function sanitizeSummary(text: string): string {
  return text
    .split("\n")
    .filter((line) => !containsSecret(line))
    .map((line) => line.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email omitido]"))
    .join("\n");
}

/** Pure prompt builder; the batch and previous summary are kept distinguishable. */
export function buildSummarizerPrompt(
  messages: ReadonlyArray<Message>,
  previousSummary?: string,
): string {
  const sections = [SUMMARIZER_PROMPT];
  if (previousSummary?.trim()) {
    sections.push(`Resumo anterior:\n${previousSummary.trim()}`);
  }
  sections.push(
    `Trecho de conversa:\n${messages
      .map((message) => `${messageLabel(message)}: ${safeMessageContent(message.content)}`)
      .join("\n")}`,
  );
  return sections.join("\n\n");
}

function messageContent(message: BaseMessage): string {
  if (typeof message.content === "string") return message.content.trim();
  return message.content
    .map((part) => (typeof part === "string" ? part : "text" in part ? String(part.text) : ""))
    .join("\n")
    .trim();
}

/** Applies the approximate chars/4 cap even if the model ignores its instruction. */
export function capSummary(text: string): string {
  const normalized = text.trim();
  const chars = Array.from(normalized);
  if (chars.length <= MAX_SUMMARY_TOKENS * 4) return normalized;
  const capped = chars.slice(0, MAX_SUMMARY_TOKENS * 4).join("");
  const lastBreak = Math.max(capped.lastIndexOf("\n"), capped.lastIndexOf(" "));
  return (lastBreak > 0 ? capped.slice(0, lastBreak) : capped).trim();
}

async function invokeWithTimeout(
  llm: BaseChatModel,
  prompt: string,
  timeoutMs: number,
): Promise<BaseMessage> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      llm.invoke(prompt),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Summarization timed out")), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Summarizes all messages displaced since the last successful summary once at
 * least 8 new messages have left the window. The persisted
 * sequence watermark prevents repeated generation on requests with no new
 * batch. A successful write and its metadata event happen exactly once.
 */
export async function summarizeDisplacedMessages(
  options: SummarizationOptions,
): Promise<ConversationSummary | null> {
  return withConversationLock(options.conversationId, () => summarizeUnlocked(options));
}

async function summarizeUnlocked(
  options: SummarizationOptions,
): Promise<ConversationSummary | null> {
  const {
    store,
    conversationId,
    llm,
    onEmit,
    writeEvent,
    now = () => new Date().toISOString(),
    timeoutMs = DEFAULT_SUMMARIZATION_TIMEOUT_MS,
  } = options;
  const total = await store.countMessages(conversationId);
  const displacedThrough = Math.max(0, total - HISTORY_WINDOW);
  const previous = await store.getSummary(conversationId);
  const summarizedThrough = previous?.throughSequence ?? 0;
  const retryAfter = Math.max(
    summarizedThrough,
    failedAttemptThrough.get(conversationId) ?? summarizedThrough,
  );
  const pendingCount = displacedThrough - retryAfter;

  if (pendingCount < SUMMARY_BATCH_SIZE) return previous;

  const batch = await store.messagesThrough(
    conversationId,
    displacedThrough,
    summarizedThrough,
  );
  if (batch.length < SUMMARY_BATCH_SIZE) return previous;

  try {
    const response = await invokeWithTimeout(
      llm,
      buildSummarizerPrompt(batch, previous?.text),
      timeoutMs,
    );
    const text = capSummary(sanitizeSummary(messageContent(response)));
    if (!text) throw new Error("Empty summary response");

    const createdAt = now();
    const summary: ConversationSummary = {
      conversationId,
      text,
      createdAt,
      tokenEstimate: estimateTokens(text),
      throughSequence: batch.at(-1)!.sequence,
    };
    await store.setSummary(summary);
    if ((failedAttemptThrough.get(conversationId) ?? 0) <= summary.throughSequence) {
      failedAttemptThrough.delete(conversationId);
    }

    try {
      emitSummarize(
        {
          type: "summarize",
          conversationId,
          messageCount: batch.length,
          tokenEstimate: summary.tokenEstimate,
          createdAt,
        },
        onEmit,
        writeEvent,
      );
    } catch {
      // Event transport is best-effort and must not undo a persisted summary.
    }
    return summary;
  } catch (error) {
    failedAttemptThrough.set(conversationId, displacedThrough);
    if (failedAttemptThrough.size > 5000) {
      const oldestConversationId = failedAttemptThrough.keys().next().value;
      if (oldestConversationId) failedAttemptThrough.delete(oldestConversationId);
    }
    if (error instanceof SummarizationFailedError) throw error;
    throw new SummarizationFailedError({ cause: error });
  }
}
