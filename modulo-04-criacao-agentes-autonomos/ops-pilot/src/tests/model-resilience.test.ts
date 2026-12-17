import assert from "node:assert/strict";
import { test } from "node:test";
import { AIMessage } from "@langchain/core/messages";
import { ModelUnavailableError } from "../agents/errors.js";
import {
  createModelResilienceTracker,
  readModelResilienceSnapshot,
  recordModelFallback,
  recordModelUsed,
  runWithModelResilience,
  withModelNode,
} from "../agents/model-resilience.js";
import { createTestResilientModel } from "./helpers/resilient-model.js";
import { ScriptedChatModel } from "./helpers/scripted-chat-model.js";

const ok = (content: string) => new AIMessage(content);
const failure = (message: string) => new Error(message);

test("tracker is isolated and fallback takes precedence for modelUsed", async () => {
  const first = createModelResilienceTracker();
  const second = createModelResilienceTracker();

  await Promise.all([
    runWithModelResilience(first, () =>
      withModelNode("roteador", async () => {
        recordModelUsed("primary");
        recordModelFallback("primary", "reserve");
        recordModelUsed("primary");
      }),
    ),
    runWithModelResilience(second, () =>
      withModelNode("react", async () => {
        recordModelUsed("primary");
      }),
    ),
  ]);

  assert.deepEqual(readModelResilienceSnapshot(first), {
    fallbackEvents: [{ from: "primary", to: "reserve", node: "roteador" }],
    modelUsed: "reserve",
  });
  assert.deepEqual(readModelResilienceSnapshot(second), {
    fallbackEvents: [],
    modelUsed: "primary",
  });
});

test("primary failure resolved by retry does not activate fallback", async () => {
  const primary = new ScriptedChatModel([failure("transient"), ok("primary answer")]);
  const fallback = new ScriptedChatModel([ok("reserve answer")]);
  const model = createTestResilientModel(primary, fallback);
  const tracker = createModelResilienceTracker();

  const result = await runWithModelResilience(tracker, () =>
    withModelNode("react", () => model.invoke([])),
  );

  assert.equal(result.content, "primary answer");
  assert.equal(primary.calls, 2);
  assert.equal(fallback.calls, 0);
  assert.deepEqual(readModelResilienceSnapshot(tracker), {
    fallbackEvents: [],
    modelUsed: "primary-model",
  });
});

test("exhausted primary activates reserve and records the originating node", async () => {
  const primary = new ScriptedChatModel([failure("down")]);
  const fallback = new ScriptedChatModel([ok("reserve answer")]);
  const model = createTestResilientModel(primary, fallback);
  const tracker = createModelResilienceTracker();

  const result = await runWithModelResilience(tracker, () =>
    withModelNode("planExecute", () => model.invoke([])),
  );

  assert.equal(result.content, "reserve answer");
  assert.equal(primary.calls, 2);
  assert.equal(fallback.calls, 1);
  assert.deepEqual(readModelResilienceSnapshot(tracker), {
    fallbackEvents: [
      { from: "primary-model", to: "fallback-model", node: "planExecute" },
    ],
    modelUsed: "fallback-model",
  });
});

test("total model failure becomes ModelUnavailableError", async () => {
  const primary = new ScriptedChatModel([failure("provider secret")]);
  const model = createTestResilientModel(primary);

  await assert.rejects(
    () => model.invoke([]),
    (error: unknown) => {
      assert.ok(error instanceof ModelUnavailableError);
      assert.equal(error.code, "MODEL_UNAVAILABLE");
      assert.doesNotMatch(error.message, /provider secret/);
      return true;
    },
  );
  assert.equal(primary.calls, 2);
});

test("abort errors are propagated instead of translated", async () => {
  const abort = new Error("aborted");
  abort.name = "AbortError";
  const primary = new ScriptedChatModel([abort]);
  const model = createTestResilientModel(primary);

  await assert.rejects(() => model.invoke([]), (error: unknown) => {
    assert.equal(error, abort);
    return true;
  });
});
