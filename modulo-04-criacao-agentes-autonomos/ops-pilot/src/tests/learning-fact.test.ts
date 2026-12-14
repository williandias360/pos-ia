import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MAX_LEARNED_FACT_LENGTH,
  normalizeLearnedFact,
} from "../learning/fact.js";

// Contract: data-model.md -> LearnedFact.fact
test("normalizeLearnedFact trims surrounding whitespace and preserves the inner text", () => {
  assert.equal(
    normalizeLearnedFact("  Prefiro alertas por serviço  "),
    "Prefiro alertas por serviço",
  );
  assert.equal(
    normalizeLearnedFact("Prefiro   alertas  agrupados"),
    "Prefiro   alertas  agrupados",
  );
});

test("normalizeLearnedFact rejects empty and non-string values", () => {
  assert.equal(normalizeLearnedFact(""), undefined);
  assert.equal(normalizeLearnedFact("   "), undefined);
  assert.equal(normalizeLearnedFact(null), undefined);
  assert.equal(normalizeLearnedFact(123), undefined);
  assert.equal(normalizeLearnedFact(undefined), undefined);
  assert.equal(normalizeLearnedFact({ fact: "x" }), undefined);
});

test("normalizeLearnedFact rejects multiline facts", () => {
  assert.equal(normalizeLearnedFact("linha 1\nlinha 2"), undefined);
  assert.equal(normalizeLearnedFact("linha 1\rlinha 2"), undefined);
});

test("normalizeLearnedFact enforces the 500 character limit after trim", () => {
  assert.equal(MAX_LEARNED_FACT_LENGTH, 500);

  const exact = "a".repeat(500);
  const padded = `  ${"a".repeat(500)}  `;
  const tooLong = "a".repeat(501);

  assert.equal(normalizeLearnedFact(exact), exact);
  assert.equal(normalizeLearnedFact(padded), exact);
  assert.equal(normalizeLearnedFact(tooLong), undefined);
});

test("normalizeLearnedFact preserves a leading bullet", () => {
  assert.equal(
    normalizeLearnedFact("- Prefiro alertas por serviço."),
    "- Prefiro alertas por serviço.",
  );
});
