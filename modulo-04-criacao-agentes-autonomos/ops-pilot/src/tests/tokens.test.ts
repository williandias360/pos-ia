import assert from "node:assert/strict";
import { test } from "node:test";
import { estimateContextBreakdown, estimateTokens } from "../context/tokens.js";

test("estimateTokens returns zero for empty text", () => {
  assert.equal(estimateTokens(""), 0);
});

test("estimateTokens rounds up every four characters", () => {
  assert.equal(estimateTokens("a"), 1);
  assert.equal(estimateTokens("abcd"), 1);
  assert.equal(estimateTokens("abcde"), 2);
  assert.equal(estimateTokens("abcdefgh"), 2);
  assert.equal(estimateTokens("abcdefghi"), 3);
});

test("estimateTokens counts characters, not UTF-16 units", () => {
  assert.equal(estimateTokens("olá\nmundo"), 3);
  assert.equal(estimateTokens("🚀🚀🚀🚀"), 1);
  assert.equal(estimateTokens("🚀🚀🚀🚀🚀"), 2);
});

test("estimateTokens is deterministic and never negative", () => {
  const text = "Um texto com acentuação e quebras\nde linha.";

  assert.equal(estimateTokens(text), estimateTokens(text));
  assert.ok(estimateTokens(text) >= 0);
  assert.ok(Number.isInteger(estimateTokens(text)));
});

test("estimateContextBreakdown keeps every source at zero when absent", () => {
  assert.deepEqual(
    estimateContextBreakdown({ request: "" }),
    { system: 0, history: 0, memories: 0, request: 0, total: 0 },
  );
  assert.deepEqual(
    estimateContextBreakdown({ request: "", history: [], memories: [] }),
    { system: 0, history: 0, memories: 0, request: 0, total: 0 },
  );
});

test("estimateContextBreakdown estimates each source in isolation", () => {
  assert.deepEqual(estimateContextBreakdown({ request: "abcd" }), {
    system: 0,
    history: 0,
    memories: 0,
    request: 1,
    total: 1,
  });

  assert.deepEqual(estimateContextBreakdown({ system: "abcd", request: "" }), {
    system: 1,
    history: 0,
    memories: 0,
    request: 0,
    total: 1,
  });

  assert.deepEqual(
    estimateContextBreakdown({ history: ["abcd", "efghij"], request: "" }),
    { system: 0, history: 3, memories: 0, request: 0, total: 3 },
  );

  assert.deepEqual(
    estimateContextBreakdown({ memories: ["abcd"], request: "" }),
    { system: 0, history: 0, memories: 1, request: 0, total: 1 },
  );
});

test("estimateContextBreakdown sums every source exactly", () => {
  const breakdown = estimateContextBreakdown({
    system: "Você é o OpsPilot.",
    history: ["Liste os alertas.", "Há 3 alertas."],
    memories: ["Prefere alertas por serviço."],
    request: "E os incidentes?",
  });

  assert.deepEqual(breakdown, {
    system: 5,
    history: 9,
    memories: 7,
    request: 4,
    total: 25,
  });
  assert.equal(
    breakdown.total,
    breakdown.system + breakdown.history + breakdown.memories + breakdown.request,
  );
});

test("estimateContextBreakdown does not count labels or separators", () => {
  const history = ["olá"];
  const memories = ["prefere checkout"];
  const breakdown = estimateContextBreakdown({
    history,
    memories,
    request: "oi",
  });

  assert.equal(breakdown.history, estimateTokens("olá"));
  assert.equal(breakdown.memories, estimateTokens("prefere checkout"));
  assert.equal(breakdown.request, estimateTokens("oi"));
  assert.equal(breakdown.total, 1 + 4 + 1);
});

test("estimateContextBreakdown never mutates its input", () => {
  const history = Object.freeze(["a", "b"]);
  const memories = Object.freeze(["c"]);
  const input = Object.freeze({
    system: "s",
    history,
    memories,
    request: "r",
  });

  const first = estimateContextBreakdown(input);
  const second = estimateContextBreakdown(input);

  assert.deepEqual(first, second);
  assert.deepEqual([...history], ["a", "b"]);
  assert.deepEqual([...memories], ["c"]);
  assert.equal(input.system, "s");
});
