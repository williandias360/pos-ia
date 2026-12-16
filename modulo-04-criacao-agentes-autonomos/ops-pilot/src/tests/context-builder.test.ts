import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildContext,
  parseContextBudget,
  truncateSummary,
  selectMemories,
  selectWindow,
} from "../context/context-builder.js";
import { estimateTokens } from "../context/tokens.js";

test("parseContextBudget applies defaults for missing env", () => {
  assert.deepEqual(parseContextBudget({}), {
    summary: 200,
    window: 1200,
    memories: 300,
  });
});

test("parseContextBudget accepts non-negative integers including zero", () => {
  assert.deepEqual(
    parseContextBudget({
      CONTEXT_BUDGET_SUMMARY: "0",
      CONTEXT_BUDGET_WINDOW: "42",
      CONTEXT_BUDGET_MEMORIES: "7",
    }),
    { summary: 0, window: 42, memories: 7 },
  );
});

test("parseContextBudget falls back per section on invalid values", () => {
  assert.deepEqual(
    parseContextBudget({
      CONTEXT_BUDGET_SUMMARY: "-1",
      CONTEXT_BUDGET_WINDOW: "abc",
      CONTEXT_BUDGET_MEMORIES: "1.5",
    }),
    { summary: 200, window: 1200, memories: 300 },
  );

  assert.deepEqual(
    parseContextBudget({
      CONTEXT_BUDGET_SUMMARY: " 10",
      CONTEXT_BUDGET_WINDOW: "+10",
      CONTEXT_BUDGET_MEMORIES: "999999999999999999999999",
    }),
    { summary: 200, window: 1200, memories: 300 },
  );
});

test("truncateSummary preserves the beginning and caps by estimateTokens", () => {
  const summary = "Decisão: manter checkout em observação até o fim do plantão.";
  const truncated = truncateSummary(summary, 5);

  assert.ok(estimateTokens(truncated) <= 5);
  assert.ok(summary.startsWith(truncated));
  assert.equal(truncated, "Decisão: manter chec");
});

test("truncateSummary is code-point safe and drops blank summaries", () => {
  const summary = "🚨🚨🚨🚨🚨🚨🚨🚨🚨";
  const truncated = truncateSummary(summary, 2);

  assert.equal(Array.from(truncated).length, 8);
  assert.ok(estimateTokens(truncated) <= 2);
  assert.equal(truncateSummary("   ", 10), "");
  assert.equal(truncateSummary("texto", 0), "");
});

test("selectWindow drops the oldest messages first and keeps order", () => {
  const history = [
    { role: "user" as const, content: "m1" },
    { role: "assistant" as const, content: "m2" },
    { role: "user" as const, content: "m3" },
    { role: "assistant" as const, content: "m4" },
    { role: "user" as const, content: "m5" },
    { role: "assistant" as const, content: "m6" },
  ];

  // Each message is 1 estimated token; ceiling 2 keeps the two newest.
  const retained = selectWindow(history, 2);

  assert.deepEqual(
    retained.map((message) => message.content),
    ["m5", "m6"],
  );
  assert.deepEqual(history.map((message) => message.content), [
    "m1",
    "m2",
    "m3",
    "m4",
    "m5",
    "m6",
  ]);
});

test("selectWindow discards a whole oversized message and can empty the window", () => {
  assert.deepEqual(
    selectWindow(
      [
        { role: "user", content: "abcdefgh" },
        { role: "assistant", content: "ab" },
      ],
      2,
    ).map((message) => message.content),
    ["ab"],
  );

  assert.deepEqual(selectWindow([{ role: "user", content: "abcdefgh" }], 1), []);
  assert.deepEqual(selectWindow([{ role: "user", content: "a" }], 0), []);
});

test("selectMemories drops the lowest score first, including oversized leaders", () => {
  const facts = selectMemories(
    [
      { fact: "a", score: 0.9 },
      { fact: "b", score: 0.8 },
      { fact: "c", score: 0.7 },
    ],
    1,
  );

  assert.deepEqual(facts, ["a"]);

  // Highest score alone exceeds the ceiling: it is removed, then the next too.
  assert.deepEqual(
    selectMemories(
      [
        { fact: "aaaaaaaa", score: 0.9 },
        { fact: "bbbb", score: 0.5 },
      ],
      1,
    ),
    [],
  );
});

test("selectMemories breaks score ties by dropping the later item", () => {
  assert.deepEqual(
    selectMemories(
      [
        { fact: "aaaa", score: 0.7 },
        { fact: "bbbb", score: 0.7 },
        { fact: "cccc", score: 0.9 },
      ],
      2,
    ),
    ["aaaa", "cccc"],
  );
});

test("selectMemories trims facts, drops blanks and preserves order", () => {
  assert.deepEqual(
    selectMemories(
      [
        { fact: "  primeiro  ", score: 0.9 },
        { fact: "   ", score: 0.8 },
        { fact: "segundo", score: 0.7 },
      ],
      10,
    ),
    ["primeiro", "segundo"],
  );
});

test("buildContext keeps system and objective intact and omits empty sections", () => {
  const system = "Instrução de sistema muito maior que qualquer teto configurado.";
  const objective = "Pedido atual que também excede qualquer teto configurado.";
  const built = buildContext(
    {
      system,
      summary: "- decisão anterior",
      history: [
        { role: "user", content: "old" },
        { role: "assistant", content: "new" },
      ],
      memories: [
        { fact: "bom", score: 0.9 },
        { fact: "mal", score: 0.1 },
      ],
      objective,
    },
    { summary: 0, window: 1, memories: 1 },
  );

  assert.equal(built.sections.summary, "");
  assert.deepEqual(
    built.sections.history.map((message) => message.content),
    ["new"],
  );
  assert.deepEqual(built.sections.memories, ["bom"]);
  assert.ok(built.prompt.endsWith(`[Pedido atual]\n${objective}`));
  assert.doesNotMatch(built.prompt, /Resumo da conversa/);
  assert.equal(built.breakdown.system, estimateTokens(system));
  assert.equal(built.breakdown.request, estimateTokens(objective));
  assert.equal(built.breakdown.memories, estimateTokens("bom"));
  assert.equal(built.breakdown.history, estimateTokens("new"));
  assert.equal(
    built.breakdown.total,
    built.breakdown.system +
      built.breakdown.history +
      built.breakdown.memories +
      built.breakdown.request,
  );
});

test("buildContext with zero ceilings returns only the objective", () => {
  const built = buildContext(
    {
      summary: "resumo",
      history: [{ role: "user", content: "oi" }],
      memories: [{ fact: "fato", score: 1 }],
      objective: "pedido",
    },
    { summary: 0, window: 0, memories: 0 },
  );

  assert.equal(built.prompt, "pedido");
  assert.equal(built.breakdown.history, 0);
  assert.equal(built.breakdown.memories, 0);
});

test("buildContext preserves canonical order and history aggregates summary + window", () => {
  const built = buildContext(
    {
      summary: "resumo",
      history: [
        { role: "user", content: "pergunta" },
        { role: "assistant", content: "resposta" },
      ],
      memories: [{ fact: "fato", score: 1 }],
      objective: "agora",
    },
    { summary: 200, window: 1200, memories: 300 },
  );

  assert.equal(
    built.prompt,
    [
      "[Resumo da conversa anterior]",
      "resumo",
      "",
      "[Histórico recente da conversa]",
      "Usuário: pergunta",
      "Assistente: resposta",
      "",
      "[Memórias relevantes do usuário]",
      "- fato",
      "",
      "[Pedido atual]",
      "agora",
    ].join("\n"),
  );
  assert.equal(
    built.breakdown.history,
    estimateTokens("resumo") + estimateTokens("pergunta") + estimateTokens("resposta"),
  );
});

test("buildContext is deterministic and never mutates frozen inputs", () => {
  const history = Object.freeze([
    Object.freeze({ role: "user" as const, content: "a" }),
    Object.freeze({ role: "assistant" as const, content: "b" }),
  ]);
  const memories = Object.freeze([
    Object.freeze({ fact: "fato 1", score: 0.9 }),
    Object.freeze({ fact: "fato 2", score: 0.5 }),
  ]);
  const input = Object.freeze({
    summary: "- resumo",
    history,
    memories,
    objective: "pedido",
  });
  const budget = Object.freeze({ summary: 2, window: 1, memories: 1 });

  const first = buildContext(input, budget);
  const second = buildContext(input, budget);

  assert.deepEqual(first, second);
  assert.deepEqual(
    history.map((message) => message.content),
    ["a", "b"],
  );
  assert.deepEqual(
    memories.map((item) => item.score),
    [0.9, 0.5],
  );
  assert.equal(input.summary, "- resumo");
  assert.equal(input.objective, "pedido");
  assert.deepEqual(budget, { summary: 2, window: 1, memories: 1 });
});
