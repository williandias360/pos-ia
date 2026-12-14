import assert from "node:assert/strict";
import { AIMessage } from "@langchain/core/messages";
import { test } from "node:test";
import {
  FORGET_PREFERENCE_TOOL_DESCRIPTION,
  FORGET_PREFERENCE_TOOL_NAME,
  createMemoryTools,
  forgetPreferenceInputSchema,
  type ForgetPreferenceResult,
} from "../agents/memory-tools.js";
import { createAgentTools } from "../agents/tools.js";
import { createRuntimeRegistry } from "../http/server.js";
import {
  createLearningTurn,
  runWithChatTurn,
} from "../learning/turn-context.js";
import type { OpsStore } from "../store/ops-store.js";
import { FakeMemoryStore } from "./helpers/memory-store.js";
import { ScriptedChatModel } from "./helpers/scripted-chat-model.js";

// Contract: data-model.md -> ForgetPreferenceInput.fact,
// ForgetPreferenceResult.removed, ForgetPreferenceResult.removedCount,
// LearningTurn.forgetUsed, ChatTurnContext.userId

function parseResult(raw: unknown): ForgetPreferenceResult {
  return JSON.parse(String(raw)) as ForgetPreferenceResult;
}

function firstTool(store: FakeMemoryStore) {
  const [tool] = createMemoryTools(store);
  assert.ok(tool);
  return tool;
}

test("forget_preference exposes its name, description and input schema", () => {
  const [tool] = createMemoryTools(new FakeMemoryStore());

  assert.equal(tool?.name, FORGET_PREFERENCE_TOOL_NAME);
  assert.equal(tool?.name, "forget_preference");
  assert.equal(tool?.description, FORGET_PREFERENCE_TOOL_DESCRIPTION);
  assert.match(String(tool?.description), /Use somente/);
  assert.match(String(tool?.description), /Não use/);
  assert.match(String(tool?.description), /Copie o texto exato/);
  assert.match(String(tool?.description), /removed/);
  assert.match(String(tool?.description), /removedCount/);
});

test("forget_preference input schema accepts valid facts and rejects invalid input", () => {
  assert.equal(forgetPreferenceInputSchema.safeParse({ fact: "x" }).success, true);
  assert.equal(
    forgetPreferenceInputSchema.safeParse({ fact: "a".repeat(500) }).success,
    true,
  );
  assert.equal(forgetPreferenceInputSchema.safeParse({ fact: "" }).success, false);
  assert.equal(forgetPreferenceInputSchema.safeParse({ fact: "   " }).success, false);
  assert.equal(
    forgetPreferenceInputSchema.safeParse({ fact: "a".repeat(501) }).success,
    false,
  );
  assert.equal(forgetPreferenceInputSchema.safeParse({ fact: 123 }).success, false);
  assert.equal(forgetPreferenceInputSchema.safeParse({}).success, false);
});

test("forget_preference removes an exact normalized match for the current turn user", async () => {
  const store = new FakeMemoryStore({
    facts: { "user-a": ["Prefiro alertas por serviço."] },
  });
  const turn = createLearningTurn();
  const tool = firstTool(store);

  const raw = await runWithChatTurn({ userId: "user-a", turn }, () =>
    tool.invoke({ fact: "- PREFIRO   ALERTAS POR SERVIÇO." }),
  );

  assert.deepEqual(parseResult(raw), { removed: true, removedCount: 1 });
  assert.deepEqual(store.memories, []);
  assert.deepEqual(store.forgetByFactCalls, [
    { userId: "user-a", fact: "- PREFIRO   ALERTAS POR SERVIÇO." },
  ]);
  assert.equal(turn.forgetUsed, true);
});

test("forget_preference never removes another user's memory", async () => {
  const store = new FakeMemoryStore({
    facts: {
      "user-a": ["Prefiro alertas por serviço."],
      "user-b": ["Prefiro alertas por serviço."],
    },
  });
  const tool = firstTool(store);

  const raw = await runWithChatTurn(
    { userId: "user-a", turn: createLearningTurn() },
    () => tool.invoke({ fact: "Prefiro alertas por serviço." }),
  );

  assert.deepEqual(parseResult(raw), { removed: true, removedCount: 1 });
  assert.deepEqual(
    store.memories.map((memory) => memory.userId),
    ["user-b"],
  );
});

test("forget_preference without a turn context removes nothing", async () => {
  const store = new FakeMemoryStore({
    facts: { "user-a": ["Prefiro alertas por serviço."] },
  });
  const tool = firstTool(store);

  const raw = await tool.invoke({ fact: "Prefiro alertas por serviço." });

  assert.deepEqual(parseResult(raw), { removed: false, removedCount: 0 });
  assert.equal(store.forgetByFactCalls.length, 0);
  assert.equal(store.memories.length, 1);
});

test("forget_preference contains memory failures and still marks the turn", async () => {
  const store = new FakeMemoryStore({
    facts: { "user-a": ["Prefiro alertas por serviço."] },
    forgetByFactFailure: new Error("segredo interno da memória"),
  });
  const turn = createLearningTurn();
  const tool = firstTool(store);

  const raw = await runWithChatTurn({ userId: "user-a", turn }, () =>
    tool.invoke({ fact: "Prefiro alertas por serviço." }),
  );

  assert.deepEqual(parseResult(raw), { removed: false, removedCount: 0 });
  assert.doesNotMatch(String(raw), /segredo interno/i);
  assert.equal(turn.forgetUsed, true);
  assert.equal(store.memories.length, 1);
});

test("forget_preference marks the turn even when nothing matches", async () => {
  const store = new FakeMemoryStore();
  const turn = createLearningTurn();
  const tool = firstTool(store);

  const raw = await runWithChatTurn({ userId: "user-a", turn }, () =>
    tool.invoke({ fact: "Fato inexistente." }),
  );

  assert.deepEqual(parseResult(raw), { removed: false, removedCount: 0 });
  assert.equal(turn.forgetUsed, true);
});

test("forget_preference is idempotent for the same fact", async () => {
  const store = new FakeMemoryStore({
    facts: { "user-a": ["Prefiro alertas por serviço."] },
  });
  const turn = createLearningTurn();
  const tool = firstTool(store);

  const first = await runWithChatTurn({ userId: "user-a", turn }, () =>
    tool.invoke({ fact: "Prefiro alertas por serviço." }),
  );
  const second = await runWithChatTurn({ userId: "user-a", turn }, () =>
    tool.invoke({ fact: "Prefiro alertas por serviço." }),
  );

  assert.deepEqual(parseResult(first), { removed: true, removedCount: 1 });
  assert.deepEqual(parseResult(second), { removed: false, removedCount: 0 });
  assert.equal(turn.forgetUsed, true);
});

test("forget_preference removes all exact duplicates and reports the count", async () => {
  const store = new FakeMemoryStore({
    facts: {
      "user-a": [
        "Prefiro alertas por serviço.",
        "Prefiro alertas por serviço.",
      ],
    },
  });
  const tool = firstTool(store);

  const raw = await runWithChatTurn(
    { userId: "user-a", turn: createLearningTurn() },
    () => tool.invoke({ fact: "prefiro alertas por serviço." }),
  );

  assert.deepEqual(parseResult(raw), { removed: true, removedCount: 2 });
  assert.deepEqual(store.memories, []);
});

test("createAgentTools, arena, bench and MCP stay free of forget_preference", () => {
  const opsTools = createAgentTools({} as OpsStore);

  assert.equal(opsTools.length > 0, true);
  assert.equal(
    opsTools.some((tool) => tool.name === "forget_preference"),
    false,
  );
  assert.equal(
    createMemoryTools(new FakeMemoryStore()).some(
      (tool) => tool.name === "forget_preference",
    ),
    true,
  );
});

test("the runtime registry runs forget_preference only when a memory store is provided", async () => {
  const store = new FakeMemoryStore({
    facts: { "user-a": ["Prefiro alertas por serviço."] },
  });
  const llm = new ScriptedChatModel([
    new AIMessage({
      content: "",
      tool_calls: [
        {
          id: "call-1",
          name: "forget_preference",
          args: { fact: "Prefiro alertas por serviço." },
          type: "tool_call",
        },
      ],
    }),
    new AIMessage("Preferência esquecida."),
  ]);
  const registry = createRuntimeRegistry({ llm, memoryStore: store });
  const strategy = registry.get("react");
  const turn = createLearningTurn();

  assert.ok(strategy);
  assert.ok(registry.names.includes("react"));

  await runWithChatTurn({ userId: "user-a", turn }, () =>
    strategy.run({ objective: "esqueça a preferência" }),
  );

  assert.deepEqual(store.forgetByFactCalls, [
    { userId: "user-a", fact: "Prefiro alertas por serviço." },
  ]);
  assert.deepEqual(store.memories, []);
  assert.equal(turn.forgetUsed, true);
});
