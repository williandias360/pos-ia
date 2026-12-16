import assert from "node:assert/strict";
import { test } from "node:test";
import { emitSummarize, type SummarizeEvent } from "../types/summarize-events.js";

const event: SummarizeEvent = {
  type: "summarize",
  conversationId: "conv-1",
  messageCount: 8,
  tokenEstimate: 142,
  createdAt: "2026-12-14T10:22:00.000Z",
};

test("emitSummarize writes one JSONL metadata record and invokes the fake callback", () => {
  const chunks: string[] = [];
  const received: SummarizeEvent[] = [];

  emitSummarize(event, (value) => received.push(value), (chunk) => chunks.push(chunk));

  assert.equal(chunks.length, 1);
  assert.equal(chunks[0]?.endsWith("\n"), true);
  assert.deepEqual(JSON.parse(chunks[0]!), event);
  assert.deepEqual(received, [event]);
  assert.equal(Object.isFrozen(received[0]), true);
});

test("event serialization contains no summary or message content", () => {
  const chunks: string[] = [];
  emitSummarize(event, undefined, (chunk) => chunks.push(chunk));
  const serialized = chunks[0] ?? "";

  assert.doesNotMatch(serialized, /summary_text|mensagem secreta|tokenUsed|modelName/);
  assert.deepEqual(Object.keys(JSON.parse(serialized)).sort(), [
    "conversationId",
    "createdAt",
    "messageCount",
    "tokenEstimate",
    "type",
  ]);
});
