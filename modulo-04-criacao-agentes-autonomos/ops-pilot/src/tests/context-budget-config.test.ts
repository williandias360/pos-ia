import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../http/server.js";
import { FakeConversationStore } from "./helpers/conversation-store.js";
import {
  createFakeStrategy,
  FakeRegistry,
  postChat,
  startTestServer,
} from "./helpers/http-chat.js";
import { FakeMemoryStore } from "./helpers/memory-store.js";

test("CONTEXT_BUDGET_* changes the prompt and breakdown of a chat turn", async () => {
  const strategy = createFakeStrategy("react", {
    answer: "ok",
    systemPrompt: "Instrução de sistema preservada integralmente.",
  });
  const registry = new FakeRegistry({ react: strategy });
  const store = new FakeConversationStore();
  const conversation = await store.create();
  await store.append(conversation.id, [
    { role: "user", content: "pergunta antiga 1" },
    { role: "assistant", content: "resposta antiga 1" },
    { role: "user", content: "pergunta recente" },
  ]);
  await store.setSummary({
    conversationId: conversation.id,
    text: "- Decisão: manter checkout em observação até o fim do plantão.",
    createdAt: "2026-12-15T10:00:00.000Z",
    tokenEstimate: 15,
    throughSequence: 0,
  });
  const memoryStore = new FakeMemoryStore({
    recallHandler: () => [
      {
        memory: {
          id: "m1",
          userId: "user-a",
          fact: "fato maior",
          createdAt: "2026-12-15T10:00:00.000Z",
        },
        score: 0.9,
      },
      {
        memory: {
          id: "m2",
          userId: "user-a",
          fact: "fato menor",
          createdAt: "2026-12-15T10:00:00.000Z",
        },
        score: 0.1,
      },
    ],
  });
  const app = createApp({
    registry,
    conversationStore: store,
    memoryStore,
    env: {
      CONTEXT_BUDGET_SUMMARY: "3",
      CONTEXT_BUDGET_WINDOW: "4",
      CONTEXT_BUDGET_MEMORIES: "4",
    },
  });
  const server = await startTestServer(app);

  try {
    const response = await postChat(server.url, {
      message: "pedido atual",
      conversationId: conversation.id,
      userId: "user-a",
    });

    assert.equal(response.status, 200);
    const objective = strategy.calls[0]?.objective ?? "";
    assert.ok(objective.includes("Instrução de sistema") === false);
    assert.match(objective, /\[Resumo da conversa anterior\]\n- Decisão: m\n/);
    assert.doesNotMatch(objective, /fim do plantão/);
    assert.doesNotMatch(objective, /pergunta antiga 1/);
    assert.match(objective, /pergunta recente/);
    assert.match(objective, /fato maior/);
    assert.doesNotMatch(objective, /fato menor/);
    assert.ok(objective.endsWith("[Pedido atual]\npedido atual"));

    const metrics = response.body.metrics as Record<string, unknown>;
    const breakdown = metrics.contextBreakdown as Record<string, number>;
    assert.equal(breakdown.system, Math.ceil("Instrução de sistema preservada integralmente.".length / 4));
    assert.ok(breakdown.history <= 3 + 4);
    assert.ok(breakdown.memories <= 4);
    assert.equal(
      breakdown.total,
      breakdown.system + breakdown.history + breakdown.memories + breakdown.request,
    );
  } finally {
    await server.close();
  }
});

test("invalid CONTEXT_BUDGET_* keeps defaults and does not fail the turn", async () => {
  const strategy = createFakeStrategy("react", { answer: "ok" });
  const registry = new FakeRegistry({ react: strategy });
  const store = new FakeConversationStore();
  const conversation = await store.create();
  const messages = Array.from({ length: 8 }, (_, index) => ({
    role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
    content: `mensagem ${index + 1}`,
  }));
  await store.append(conversation.id, messages);
  const app = createApp({
    registry,
    conversationStore: store,
    memoryStore: new FakeMemoryStore(),
    env: {
      CONTEXT_BUDGET_SUMMARY: "abc",
      CONTEXT_BUDGET_WINDOW: "-5",
      CONTEXT_BUDGET_MEMORIES: "1.5",
    },
  });
  const server = await startTestServer(app);

  try {
    const response = await postChat(server.url, {
      message: "atual",
      conversationId: conversation.id,
    });

    assert.equal(response.status, 200);
    const objective = strategy.calls[0]?.objective ?? "";
    assert.match(objective, /mensagem 1/);
    assert.match(objective, /mensagem 8/);
  } finally {
    await server.close();
  }
});

test("CONTEXT_BUDGET_* = 0 omits the section without empty headers", async () => {
  const strategy = createFakeStrategy("react", { answer: "ok" });
  const registry = new FakeRegistry({ react: strategy });
  const store = new FakeConversationStore();
  const conversation = await store.create();
  await store.append(conversation.id, [
    { role: "user", content: "oi" },
    { role: "assistant", content: "olá" },
  ]);
  const app = createApp({
    registry,
    conversationStore: store,
    memoryStore: new FakeMemoryStore(),
    env: {
      CONTEXT_BUDGET_SUMMARY: "0",
      CONTEXT_BUDGET_WINDOW: "0",
      CONTEXT_BUDGET_MEMORIES: "0",
    },
  });
  const server = await startTestServer(app);

  try {
    const response = await postChat(server.url, {
      message: "pedido",
      conversationId: conversation.id,
    });

    assert.equal(response.status, 200);
    assert.equal(strategy.calls[0]?.objective, "pedido");
  } finally {
    await server.close();
  }
});
