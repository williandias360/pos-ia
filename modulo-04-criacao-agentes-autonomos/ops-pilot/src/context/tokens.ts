import type { LLMResult } from "@langchain/core/outputs";

/** Estimated prompt cost of one context source, in tokens. */
export interface ContextBreakdown {
  system: number;
  history: number;
  memories: number;
  request: number;
  total: number;
}

/** Raw texts of each context source, already normalized by the caller. */
export interface ContextBreakdownInput {
  system?: string;
  history?: ReadonlyArray<string>;
  memories?: ReadonlyArray<string>;
  request: string;
}

/** Real prompt usage reported by the model runtime. */
export interface TokenUsage {
  promptTokens: number | null;
}

const CHARS_PER_TOKEN = 4;

interface UsageMetadataLike {
  input_tokens?: unknown;
}

interface ChatGenerationLike {
  message?: {
    usage_metadata?: UsageMetadataLike;
  };
}

/** Reads a non-negative integer token count, or `null` when absent/invalid. */
function readTokenCount(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0
    ? value
    : null;
}

/**
 * Approximates the token cost of a text as `ceil(code points / 4)`. Pure:
 * empty text is `0` and accented or emoji characters count once.
 */
export function estimateTokens(text: string): number {
  return Math.ceil(Array.from(text).length / CHARS_PER_TOKEN);
}

/** Sums the estimate of every raw item of a source. */
function estimateItems(items: ReadonlyArray<string> | undefined): number {
  if (!items) {
    return 0;
  }

  return items.reduce((total, item) => total + estimateTokens(item), 0);
}

/**
 * Estimates tokens per context source. Labels, separators and tool schemas are
 * intentionally excluded, and `total` is the exact sum of the four sources.
 */
export function estimateContextBreakdown(
  input: ContextBreakdownInput,
): ContextBreakdown {
  const system = estimateTokens(input.system ?? "");
  const history = estimateItems(input.history);
  const memories = estimateItems(input.memories);
  const request = estimateTokens(input.request);

  return {
    system,
    history,
    memories,
    request,
    total: system + history + memories + request,
  };
}

/**
 * Extracts the real prompt tokens from a LangChain result. Prefers
 * `llmOutput.tokenUsage.promptTokens` and falls back to the first generation's
 * `usage_metadata.input_tokens`; never counts the same call twice.
 */
export function extractPromptTokens(output: LLMResult): number | null {
  const reported = readTokenCount(output.llmOutput?.tokenUsage?.promptTokens);

  if (reported !== null) {
    return reported;
  }

  const generation = output.generations?.[0]?.[0] as unknown as
    | ChatGenerationLike
    | undefined;

  return readTokenCount(generation?.message?.usage_metadata?.input_tokens);
}

/**
 * Combines usages without inventing coverage: any reported value keeps the
 * result non-null, while `null`/`undefined` only add zero.
 */
export function sumUsage(
  ...usages: ReadonlyArray<TokenUsage | undefined>
): TokenUsage {
  let promptTokens: number | null = null;

  for (const usage of usages) {
    const value = readTokenCount(usage?.promptTokens);

    if (value !== null) {
      promptTokens = (promptTokens ?? 0) + value;
    }
  }

  return { promptTokens };
}
