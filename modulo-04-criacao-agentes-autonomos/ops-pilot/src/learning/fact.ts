export const MAX_LEARNED_FACT_LENGTH = 500;

/**
 * Normalizes a candidate durable fact.
 *
 * Pure: accepts only strings, trims, rejects empty/multiline/oversized values
 * and preserves the remaining text exactly.
 */
export function normalizeLearnedFact(raw: unknown): string | undefined {
  if (typeof raw !== "string") {
    return undefined;
  }

  const trimmed = raw.trim();

  if (trimmed.length === 0) {
    return undefined;
  }

  if (trimmed.includes("\n") || trimmed.includes("\r")) {
    return undefined;
  }

  if (trimmed.length > MAX_LEARNED_FACT_LENGTH) {
    return undefined;
  }

  return trimmed;
}
