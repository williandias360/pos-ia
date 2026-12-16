import assert from "node:assert/strict";
import { test } from "node:test";
import { composePrompt } from "../agents/history.js";
import { AIMessage } from "@langchain/core/messages";
import { createApp } from "../http/server.js";
import { FakeConversationStore } from "./helpers/conversation-store.js";
import { createFakeStrategy, FakeRegistry, postChat, startTestServer } from "./helpers/http-chat.js";
import { FakeMemoryStore } from "./helpers/memory-store.js";
import { ScriptedChatModel } from "./helpers/scripted-chat-model.js";

test("composePrompt places a previous summary before the active window", () => {
  const prompt = composePrompt({
    summary: "- Decisão: rollback adiado.",
    history: [
      { role: "user", content: "Qual o status?" },
      { role: "assistant", content: "Checkout em observação." },
    ],
    memories: [],
    objective: "E agora?",
  });

  assert.equal(prompt, [
    "[Resumo da conversa anterior]",
    "- Decisão: rollback adiado.",
    "",
    "[Histórico recente da conversa]",
    "Usuário: Qual o status?",
    "Assistente: Checkout em observação.",
    "",
    "[Pedido atual]",
    "E agora?",
  ].join("\n"));
});

test("composePrompt without a summary preserves the existing format", () => {
  assert.equal(composePrompt({ summary: "   ", history: [], memories: [], objective: "olá" }), "olá");
});

test("runChat injects the persisted batch summary before the eight active messages", async () => {
  const store = new FakeConversationStore();
  const conversation = await store.create();
  for (let turn = 1; turn <= 8; turn += 1) {
    await store.append(conversation.id, [
      { role: "user", content: `pergunta ${turn}` },
      { role: "assistant", content: `resposta ${turn}` },
    ]);
  }
  const strategy = createFakeStrategy("react", { answer: "ok" });
  const reflected = createFakeStrategy("reflect:react", {
    answer: "ok",
    metrics: { llmCalls: 2, latencyMs: 1 },
  });
  const registry = new FakeRegistry(
    { react: strategy, "reflect:react": reflected },
    { react: "reflect:react" },
  );
  const summarizationModel = new ScriptedChatModel([
    new AIMessage("- Decisão: manter checkout em observação."),
  ]);
  const app = createApp({
    registry,
    conversationStore: store,
    memoryStore: new FakeMemoryStore(),
    summarizationModel,
    onSummarize: () => {},
    writeSummarizeEvent: () => {},
  });
  const server = await startTestServer(app);

  try {
    const response = await postChat(server.url, {
      message: "Qual o próximo passo?",
      conversationId: conversation.id,
      reflect: true,
    });
    assert.equal(response.status, 200);
    assert.equal(summarizationModel.calls, 1);
    const metrics = response.body.metrics as Record<string, unknown>;
    assert.equal(metrics.llmCalls, 2, "a chamada de resumo não altera métricas da estratégia refletida");
    assert.equal(metrics.promptTokens, null, "usage do sumarizador não é somado ao usage do chat");
    const breakdown = metrics.contextBreakdown as Record<string, number>;
    assert.equal(breakdown.history, 35, "inclui o resumo e as 8 mensagens ativas");
    const objective = reflected.calls[0]?.objective ?? "";
    assert.match(objective, /\[Resumo da conversa anterior\]/);
    assert.match(objective, /Decisão: manter checkout em observação/);
    assert.match(objective, /\[Histórico recente da conversa\]/);
    assert.match(objective, /Usuário: pergunta 8/);
    assert.doesNotMatch(objective, /Usuário: pergunta 1/);
    assert.equal((await store.getSummary(conversation.id))?.throughSequence, 8);
    const summaryResponse = await fetch(
      `${server.url}/conversations/${conversation.id}/summary`,
    );
    assert.equal(summaryResponse.status, 200);
    assert.deepEqual(await summaryResponse.json(), {
      text: "- Decisão: manter checkout em observação.",
      createdAt: (await store.getSummary(conversation.id))?.createdAt,
      tokenEstimate: 11,
    });
  } finally {
    await server.close();
  }
});

test("summarization failure keeps chat successful and injects the prior summary", async () => {
  const store = new FakeConversationStore();
  const conversation = await store.create();
  for (let turn = 1; turn <= 12; turn += 1) {
    await store.append(conversation.id, [
      { role: "user", content: `pergunta ${turn}` },
      { role: "assistant", content: `resposta ${turn}` },
    ]);
  }
  await store.setSummary({
    conversationId: conversation.id,
    text: "- Decisão anterior: rollback adiado.",
    createdAt: "2026-12-14T10:00:00.000Z",
    tokenEstimate: 9,
    throughSequence: 8,
  });
  const strategy = createFakeStrategy("react", { answer: "chat continua" });
  const failingModel = { invoke: async () => { throw new Error("offline"); } } as never;
  const app = createApp({
    registry: new FakeRegistry({ react: strategy }),
    conversationStore: store,
    memoryStore: new FakeMemoryStore(),
    summarizationModel: failingModel,
    writeSummarizeEvent: () => {},
  });
  const server = await startTestServer(app);

  try {
    const response = await postChat(server.url, {
      message: "Qual o próximo passo?",
      conversationId: conversation.id,
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.answer, "chat continua");
    assert.match(strategy.calls[0]?.objective ?? "", /rollback adiado/);
    assert.equal((await store.getSummary(conversation.id))?.throughSequence, 8);
  } finally {
    await server.close();
  }
});
