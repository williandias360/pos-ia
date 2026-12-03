import assert from "node:assert/strict";
import { test } from "node:test";
import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { formatTrace, messagesToTrace, stableStringify } from "../agents/trace.js";

test("formatTrace returns a deterministic empty marker", () => {
  assert.equal(formatTrace([]), "(trace vazio)");
});

test("formatTrace formats every event type with stable arguments", () => {
  const formatted = formatTrace([
    { type: "thought", content: "linha 1\nlinha 2" },
    {
      type: "action",
      tool: "list_alerts",
      args: { status: "firing", nested: { b: 2, a: 1 } },
    },
    { type: "observation", tool: "list_alerts", content: '{"ok":true}' },
    { type: "plan", steps: ["listar alertas", "abrir incidente"] },
    { type: "critique", content: "plano ok" },
    { type: "answer", content: "fim" },
  ]);

  assert.equal(
    formatted,
    [
      "1. thought: linha 1",
      "   linha 2",
      '2. action: list_alerts({"nested":{"a":1,"b":2},"status":"firing"})',
      '3. observation [list_alerts]: {"ok":true}',
      "4. plan: 1) listar alertas; 2) abrir incidente",
      "5. critique: plano ok",
      "6. answer: fim",
    ].join("\n"),
  );
});

test("formatTrace is idempotent and normalizes line endings", () => {
  const events = [{ type: "thought" as const, content: "a\r\nb" }];
  const first = formatTrace(events);
  const second = formatTrace(events);

  assert.equal(first, second);
  assert.equal(first, "1. thought: a\n   b");
});

test("stableStringify sorts nested keys", () => {
  assert.equal(stableStringify({ z: 1, a: { d: 4, c: 3 } }), '{"a":{"c":3,"d":4},"z":1}');
});

test("messagesToTrace maps tool calls, observations and final answer", () => {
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

  assert.deepEqual(messagesToTrace(messages), [
    { type: "thought", content: "Vou listar os alertas em disparo." },
    { type: "action", tool: "list_alerts", args: { status: "firing" } },
    {
      type: "observation",
      tool: "list_alerts",
      content: '{"ok":true,"alerts":[]}',
    },
    { type: "answer", content: "Há três alertas em disparo." },
  ]);
});
