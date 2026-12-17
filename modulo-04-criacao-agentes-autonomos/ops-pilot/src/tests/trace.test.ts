import assert from "node:assert/strict";
import { test } from "node:test";
import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { formatTrace, messagesToTrace, stableStringify } from "../agents/trace.js";

test("formatTrace returns a deterministic empty marker", () => {
  assert.equal(formatTrace([]), "(trace vazio)");
});

test("formatTrace formats every event type with stable arguments and node", () => {
  const formatted = formatTrace([
    { type: "route", route: "react", reason: "pedido direto", source: "router", node: "roteador" },
    { type: "thought", content: "linha 1\nlinha 2", node: "react" },
    {
      type: "action",
      tool: "list_alerts",
      args: { status: "firing", nested: { b: 2, a: 1 } },
      node: "react",
    },
    { type: "observation", tool: "list_alerts", content: '{"ok":true}', node: "react" },
    { type: "plan", steps: ["listar alertas", "abrir incidente"], node: "planExecute" },
    { type: "critique", content: "plano ok", node: "reflect" },
    { type: "fallback", from: "primary", to: "reserve", node: "react" },
    { type: "answer", content: "fim", node: "resposta" },
  ]);

  assert.equal(
    formatted,
    [
      "1. [roteador] route: react (router) — pedido direto",
      "2. [react] thought: linha 1",
      "   linha 2",
      '3. [react] action: list_alerts({"nested":{"a":1,"b":2},"status":"firing"})',
      '4. [react] observation [list_alerts]: {"ok":true}',
      "5. [planExecute] plan: 1) listar alertas; 2) abrir incidente",
      "6. [reflect] critique: plano ok",
      "7. [react] fallback: primary → reserve",
      "8. [resposta] answer: fim",
    ].join("\n"),
  );
});

test("formatTrace is idempotent and normalizes line endings", () => {
  const events = [{ type: "thought" as const, content: "a\r\nb", node: "react" as const }];
  const first = formatTrace(events);
  const second = formatTrace(events);

  assert.equal(first, second);
  assert.equal(first, "1. [react] thought: a\n   b");
});

test("formatTrace indents multiline route reasons deterministically", () => {
  const events = [
    {
      type: "route" as const,
      route: "reflect" as const,
      reason: "pedido crítico\r\nprecisa de verificação",
      source: "fallback" as const,
      node: "roteador" as const,
    },
  ];

  assert.equal(
    formatTrace(events),
    "1. [roteador] route: reflect (fallback) — pedido crítico\n   precisa de verificação",
  );
});

test("stableStringify sorts nested keys", () => {
  assert.equal(stableStringify({ z: 1, a: { d: 4, c: 3 } }), '{"a":{"c":3,"d":4},"z":1}');
});

test("messagesToTrace maps tool calls, observations and final answer with the node", () => {
  const messages = [
    new HumanMessage("Investigue o plantão."),
    new AIMessage({
      content: "Vou listar os alertas em disparo.",
      tool_calls: [
        {
          id: "call-1",
          name: "list_alerts",
          args: { status: "firing" },
          type: "tool_call",
        },
      ],
    }),
    new ToolMessage({
      content: '{"ok":true,"alerts":[]}',
      tool_call_id: "call-1",
      name: "list_alerts",
    }),
    new AIMessage("Há três alertas em disparo."),
  ];

  assert.deepEqual(messagesToTrace(messages, "react"), [
    { type: "thought", content: "Vou listar os alertas em disparo.", node: "react" },
    { type: "action", tool: "list_alerts", args: { status: "firing" }, node: "react" },
    {
      type: "observation",
      tool: "list_alerts",
      content: '{"ok":true,"alerts":[]}',
      node: "react",
    },
    { type: "answer", content: "Há três alertas em disparo.", node: "react" },
  ]);
});
