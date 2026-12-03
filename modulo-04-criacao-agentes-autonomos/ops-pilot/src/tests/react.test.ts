import assert from "node:assert/strict";
import { test } from "node:test";
import { AIMessage } from "@langchain/core/messages";
import { InvalidIterationLimitError } from "../agents/errors.js";
import { createReactStrategy } from "../agents/react.js";
import { createAgentTools } from "../agents/tools.js";
import { InMemoryOpsStore } from "../store/in-memory.js";
import { ScriptedChatModel } from "./helpers/scripted-chat-model.js";

function toolCallResponse(): AIMessage {
  return new AIMessage({
    content: "Vou consultar os alertas em disparo.",
    tool_calls: [
      {
        id: "call-1",
        name: "list_alerts",
        args: { status: "firing" },
        type: "tool_call",
      },
    ],
  });
}

test("react strategy captures thought, action, observation and answer", async () => {
  const store = new InMemoryOpsStore();
  const llm = new ScriptedChatModel([
    toolCallResponse(),
    new AIMessage("Há três alertas em disparo; priorize o checkout."),
  ]);
  const strategy = createReactStrategy({ llm, tools: createAgentTools(store) });

  const result = await strategy.run(
    { objective: "Priorize os alertas em disparo." },
    { maxIterations: 4 },
  );

  assert.match(result.answer, /três alertas/i);
  assert.ok(result.trace.some((event) => event.type === "thought"));
  assert.ok(
    result.trace.some(
      (event) => event.type === "action" && event.tool === "list_alerts",
    ),
  );
  assert.ok(result.trace.some((event) => event.type === "observation"));
  assert.equal(result.trace.at(-1)?.type, "answer");
  assert.ok(result.metrics.llmCalls >= 2);
  assert.ok(result.metrics.latencyMs >= 0);
});

test("react strategy stops at the iteration limit and preserves partial trace", async () => {
  const store = new InMemoryOpsStore();
  const llm = new ScriptedChatModel([
    toolCallResponse(),
    toolCallResponse(),
    toolCallResponse(),
  ]);
  const strategy = createReactStrategy({ llm, tools: createAgentTools(store) });

  const result = await strategy.run(
    { objective: "Investigue o plantão." },
    { maxIterations: 1 },
  );

  assert.match(result.answer, /limite de iterações/i);
  assert.ok(result.trace.some((event) => event.type === "action"));
  assert.ok(result.metrics.llmCalls >= 2);
  assert.equal(result.trace.at(-1)?.type, "answer");
});

test("react strategy validates the iteration limit", async () => {
  const strategy = createReactStrategy({
    llm: new ScriptedChatModel([new AIMessage("ok")]),
    tools: createAgentTools(new InMemoryOpsStore()),
  });

  await assert.rejects(
    () => strategy.run({ objective: "x" }, { maxIterations: 0 }),
    InvalidIterationLimitError,
  );
});
