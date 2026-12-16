import assert from "node:assert/strict";
import { test } from "node:test";
import type { LLMResult } from "@langchain/core/outputs";
import { buildMetrics, CountingCallbackHandler } from "../agents/metrics.js";
import { extractPromptTokens, sumUsage } from "../context/tokens.js";

/** Builds a LangChain-shaped result without relying on a real provider. */
function result(options: {
  llmPromptTokens?: unknown;
  inputTokens?: unknown;
}): LLMResult {
  const message: Record<string, unknown> = { content: "ok" };

  if (options.inputTokens !== undefined) {
    message.usage_metadata = { input_tokens: options.inputTokens };
  }

  const raw: Record<string, unknown> = {
    generations: [[{ text: "ok", message }]],
  };

  if (options.llmPromptTokens !== undefined) {
    raw.llmOutput = { tokenUsage: { promptTokens: options.llmPromptTokens } };
  }

  return raw as unknown as LLMResult;
}

test("extractPromptTokens prefers llmOutput usage over message metadata", () => {
  assert.equal(
    extractPromptTokens(result({ llmPromptTokens: 42, inputTokens: 43 })),
    42,
  );
});

test("extractPromptTokens falls back to the first generation usage_metadata", () => {
  assert.equal(extractPromptTokens(result({ inputTokens: 43 })), 43);
});

test("extractPromptTokens keeps an explicit zero and never mistakes it for absence", () => {
  assert.equal(extractPromptTokens(result({ llmPromptTokens: 0 })), 0);
  assert.equal(extractPromptTokens(result({ inputTokens: 0 })), 0);
});

test("extractPromptTokens ignores invalid values and never throws", () => {
  assert.equal(extractPromptTokens(result({ llmPromptTokens: -1 })), null);
  assert.equal(extractPromptTokens(result({ llmPromptTokens: 1.5 })), null);
  assert.equal(extractPromptTokens(result({ llmPromptTokens: "42" })), null);
  assert.equal(extractPromptTokens(result({ inputTokens: -3 })), null);
  assert.equal(extractPromptTokens(result({ inputTokens: Number.NaN })), null);
  assert.equal(
    extractPromptTokens({ generations: [] } as unknown as LLMResult),
    null,
  );
  assert.equal(extractPromptTokens({} as unknown as LLMResult), null);
});

test("extractPromptTokens uses the metadata when llmOutput is invalid", () => {
  assert.equal(
    extractPromptTokens(result({ llmPromptTokens: -1, inputTokens: 21 })),
    21,
  );
});

test("CountingCallbackHandler starts without usage and keeps counting calls", () => {
  const counter = new CountingCallbackHandler();

  assert.deepEqual(counter.usage(), { promptTokens: null });

  const initial = buildMetrics(counter, Date.now());
  assert.equal(initial.llmCalls, 0);
  assert.ok(initial.latencyMs >= 0);

  counter.handleChatModelStart();
  const afterCall = buildMetrics(counter, Date.now());
  assert.equal(afterCall.llmCalls, 1);
  assert.deepEqual(Object.keys(afterCall).sort(), ["latencyMs", "llmCalls"]);
});

test("CountingCallbackHandler accumulates real prompt tokens across calls", () => {
  const counter = new CountingCallbackHandler();

  counter.handleLLMEnd(result({ llmPromptTokens: 30 }));
  counter.handleLLMEnd(result({ inputTokens: 12 }));

  assert.deepEqual(counter.usage(), { promptTokens: 42 });
});

test("CountingCallbackHandler preserves zero and ignores invalid usage", () => {
  const counter = new CountingCallbackHandler();

  counter.handleLLMEnd(result({ llmPromptTokens: -1 }));
  assert.deepEqual(counter.usage(), { promptTokens: null });

  counter.handleLLMEnd(result({ llmPromptTokens: 0 }));
  assert.deepEqual(counter.usage(), { promptTokens: 0 });

  counter.handleLLMEnd(result({ llmPromptTokens: 1.5 }));
  counter.handleLLMEnd(result({ llmPromptTokens: "7" }));

  assert.deepEqual(counter.usage(), { promptTokens: 0 });
});

test("sumUsage combines reported values without inventing coverage", () => {
  assert.deepEqual(sumUsage(), { promptTokens: null });
  assert.deepEqual(sumUsage(undefined, undefined), { promptTokens: null });
  assert.deepEqual(
    sumUsage({ promptTokens: null }, undefined),
    { promptTokens: null },
  );
  assert.deepEqual(
    sumUsage({ promptTokens: 40 }, { promptTokens: null }),
    { promptTokens: 40 },
  );
  assert.deepEqual(
    sumUsage({ promptTokens: 40 }, { promptTokens: 60 }),
    { promptTokens: 100 },
  );
  assert.deepEqual(sumUsage({ promptTokens: 0 }, undefined), {
    promptTokens: 0,
  });
});

test("sumUsage does not mutate its inputs", () => {
  const base = { promptTokens: 40 };
  const critic = { promptTokens: 2 };

  sumUsage(base, critic);

  assert.deepEqual(base, { promptTokens: 40 });
  assert.deepEqual(critic, { promptTokens: 2 });
});
