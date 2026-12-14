/**
 * Normalization used only for exact forget matching.
 *
 * Trim, remove one leading bullet, collapse whitespace and lowercase. The
 * stored fact itself is never modified.
 */
export function normalizeFactForComparison(fact: string): string {
  return fact
    .trim()
    .replace(/^[-*•]\s+/, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Exact comparison after normalization; empty values never match. */
export function factsMatch(a: string, b: string): boolean {
  const left = normalizeFactForComparison(a);
  const right = normalizeFactForComparison(b);

  if (left.length === 0 || right.length === 0) {
    return false;
  }

  return left === right;
}
