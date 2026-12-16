import assert from "node:assert/strict";
import { test } from "node:test";
import { composeHistory, composePrompt, normalizeMemories } from "../agents/history.js";

test("composeHistory returns the objective unchanged without history", () => {
  const objective = "Liste os alertas.";

  assert.equal(composeHistory([], objective), objective);
});

test("composeHistory prepends the history block in the received order", () => {
  const objective = "E quais são do checkout?";
  const messages = [
    { role: "user" as const, content: "Liste os alertas." },
    { role: "assistant" as const, content: "Há 1 alerta crítico." },
    { role: "user" as const, content: "Qual serviço?" },
    { role: "assistant" as const, content: "Checkout." },
  ];

  const result = composeHistory(messages, objective);

  assert.equal(
    result,
    [
      "[Histórico recente da conversa]",
      "Usuário: Liste os alertas.",
      "Assistente: Há 1 alerta crítico.",
      "Usuário: Qual serviço?",
      "Assistente: Checkout.",
      "",
      "[Pedido atual]",
      objective,
    ].join("\n"),
  );
});

test("composeHistory does not mutate messages or objective", () => {
  const objective = "objetivo";
  const messages = Object.freeze([
    Object.freeze({ role: "user" as const, content: "a" }),
    Object.freeze({ role: "assistant" as const, content: "b" }),
  ]);

  composeHistory(messages, objective);

  assert.equal(objective, "objetivo");
  assert.deepEqual(messages, [
    { role: "user", content: "a" },
    { role: "assistant", content: "b" },
  ]);
});

test("normalizeMemories trims facts and drops empty ones in order", () => {
  assert.deepEqual(
    normalizeMemories(["  prefere checkout  ", "", "   ", "usa plantão"]),
    ["prefere checkout", "usa plantão"],
  );
  assert.deepEqual(normalizeMemories([]), []);
});

test("normalizeMemories never mutates the received facts", () => {
  const facts = Object.freeze(["  a  ", "b"]);

  normalizeMemories(facts);

  assert.deepEqual(facts, ["  a  ", "b"]);
});

test("composePrompt injects exactly the normalized facts", () => {
  const prompt = composePrompt({
    history: [],
    memories: ["  prefere checkout  ", "   "],
    objective: "Liste os alertas.",
  });

  assert.equal(
    prompt,
    ["[Memórias relevantes do usuário]", "- prefere checkout", "", "[Pedido atual]", "Liste os alertas."].join(
      "\n",
    ),
  );
});
