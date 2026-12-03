import assert from "node:assert/strict";
import { test } from "node:test";
import { AIMessage } from "@langchain/core/messages";
import {
  createAgentRegistry,
  selectStrategy,
  type StrategyRegistry,
} from "../agents/index.js";
import { UnknownStrategyError } from "../agents/errors.js";
import {
  createFakeStrategy,
  FakeRegistry,
} from "./helpers/http-chat.js";
import { ScriptedChatModel } from "./helpers/scripted-chat-model.js";

function createFakeRegistry(): FakeRegistry {
  return new FakeRegistry({
    react: createFakeStrategy("react"),
    "reflect:react": createFakeStrategy("reflect:react"),
  });
}

test("createAgentRegistry exposes the four HTTP strategy names", () => {
  const llm = new ScriptedChatModel([new AIMessage("ok")]);
  const registry = createAgentRegistry({ llm, tools: [] });

  assert.deepEqual(registry.names, [
    "react",
    "plan-and-execute",
    "reflect:react",
    "reflect:plan-and-execute",
  ]);
  assert.equal(registry.get("react")?.name, "react");
  assert.equal(registry.get("plan-and-execute")?.name, "plan-and-execute");
  assert.equal(registry.get("reflect:react")?.name, "reflect:react");
  assert.equal(
    registry.get("reflect:plan-and-execute")?.name,
    "reflect:plan-and-execute",
  );
  assert.equal(registry.get("bogus"), undefined);
});

test("selectStrategy returns the base strategy when reflection is off", () => {
  const registry = createFakeRegistry();
  const strategy = selectStrategy(registry, "react", false);

  assert.equal(strategy.name, "react");
  assert.equal(registry.reflectCalls, 0);
});

test("selectStrategy applies reflection once to a base name", () => {
  const registry = createFakeRegistry();
  const strategy = selectStrategy(registry, "react", true);

  assert.equal(strategy.name, "reflect:react");
  assert.equal(registry.reflectCalls, 1);
  assert.equal(registry.lastReflected?.name, "react");
});

test("selectStrategy does not double-reflect an explicit reflected name", () => {
  const registry = createFakeRegistry();
  const strategy = selectStrategy(registry, "reflect:react", true);

  assert.equal(strategy.name, "reflect:react");
  assert.equal(registry.reflectCalls, 0);
});

test("selectStrategy rejects unknown names before execution", () => {
  const registry = createFakeRegistry();

  assert.throws(
    () => selectStrategy(registry, "bogus", true),
    (error: unknown) =>
      error instanceof UnknownStrategyError &&
      error.message.includes("bogus") &&
      error.message.includes("react") &&
      error.message.includes("reflect:react"),
  );
  assert.equal(registry.reflectCalls, 0);
});

test("selectStrategy works with any StrategyRegistry implementation", () => {
  const entries: Record<string, ReturnType<typeof createFakeStrategy>> = {
    fake: createFakeStrategy("fake"),
    "reflect:fake": createFakeStrategy("reflect:fake"),
  };
  const registry: StrategyRegistry = new FakeRegistry(entries);

  assert.equal(selectStrategy(registry, "fake", false).name, "fake");
  assert.equal(selectStrategy(registry, "fake", true).name, "reflect:fake");
});
