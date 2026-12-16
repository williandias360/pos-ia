import assert from "node:assert/strict";
import { test } from "node:test";
import { AIMessage } from "@langchain/core/messages";
import { withReflection } from "../agents/reflection.js";
import type { ReasoningStrategy } from "../agents/strategy.js";
import { estimateTokens } from "../context/tokens.js";
import { createApp } from "../http/server.js";
import { FakeConversationStore } from "./helpers/conversation-store.js";
import {
  createFakeStrategy,
  createAgentLikeFakeRegistry,
  FakeRegistry,
  postChat,
  startTestServer,
} from "./helpers/http-chat.js";
import { FakeMemoryStore } from "./helpers/memory-store.js";
import { ScriptedChatModel } from "./helpers/scripted-chat-model.js";

const SYSTEM_PROMPT =
  "Você é o OpsPilot e responde de forma curta e operacional sem inventar dados.";
const BUDGET_ENV = {
  CONTEXT_BUDGET_SUMMARY: "4",
  CONTEXT_BUDGET_WINDOW: "5",
  CONTEXT_BUDGET_MEMORIES: "3",
};

async function seededStore(): Promise<{ store: FakeConversationStore; id: string }> {
  const store = new FakeConversationStore();
  const conversation = await store.create();
  await store.append(conversation.id, [
    { role: "user", content: "mensagem antiga um" },
    { role: "assistant", content: "resposta antiga um" },
    { role: "user", content: "mensagem antiga dois" },
    { role: "assistant", content: "resposta antiga dois" },
    { role: "user", content: "mensagem recente tri" },
    { role: "assistant", content: "resposta recente qua" },
  ]);
  await store.setSummary({
    conversationId: conversation.id,
    text: "- Decisão: manter checkout em observação até o fim do plantão.",
    createdAt: "2026-12-15T10:00:00.000Z",
    tokenEstimate: 15,
    throughSequence: 0,
  });
  return { store, id: conversation.id };
}

function scoredMemoryStore(): FakeMemoryStore {
  return new FakeMemoryStore({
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
        score: 0.2,
      },
    ],
  });
}

test("every strategy receives the same budgeted prompt with intact system and request", async () => {
  const names = [
    { strategy: "react", reflect: false, target: "react" },
    { strategy: "plan-and-execute", reflect: false, target: "plan-and-execute" },
    { strategy: "react", reflect: true, target: "reflect:react" },
    {
      strategy: "plan-and-execute",
      reflect: true,
      target: "reflect:plan-and-execute",
    },
  ];
  const objectives: string[] = [];
  const request = "pedido atual que é maior que todos os tetos configurados";

  for (const entry of names) {
    const strategy = createFakeStrategy(entry.target, {
      answer: "ok",
      systemPrompt: SYSTEM_PROMPT,
    });
    const reflected = createFakeStrategy(entry.target, {
      answer: "ok",
      systemPrompt: SYSTEM_PROMPT,
    });
    const registry = new FakeRegistry(
      {
        react: entry.strategy === "react" ? strategy : createFakeStrategy("react"),
        "plan-and-execute":
          entry.strategy === "plan-and-execute"
            ? strategy
            : createFakeStrategy("plan-and-execute"),
        [entry.target.startsWith("reflect:") ? entry.target : "unused-reflect"]:
          entry.target.startsWith("reflect:") ? strategy : reflected,
      },
      entry.reflect
        ? {
            [entry.strategy]: entry.target,
          }
        : {},
    );
    const { store, id } = await seededStore();
    const app = createApp({
      registry,
      conversationStore: store,
      memoryStore: scoredMemoryStore(),
      env: BUDGET_ENV,
    });
    const server = await startTestServer(app);

    try {
      const response = await postChat(server.url, {
        message: request,
        conversationId: id,
        userId: "user-a",
        strategy: entry.strategy,
        reflect: entry.reflect,
      });

      assert.equal(response.status, 200);
      const objective = strategy.calls[0]?.objective ?? "";
      objectives.push(objective);

      assert.ok(objective.endsWith(`[Pedido atual]\n${request}`));
      assert.match(objective, /\[Histórico recente da conversa\]/);
      assert.match(objective, /\[Resumo da conversa anterior\]/);
      assert.doesNotMatch(objective, /mensagem antiga um/);
      assert.match(objective, /fato maior/);
      assert.doesNotMatch(objective, /fato menor/);

      const metrics = response.body.metrics as Record<string, unknown>;
      const breakdown = metrics.contextBreakdown as Record<string, number>;
      assert.equal(breakdown.system, estimateTokens(SYSTEM_PROMPT));
      assert.equal(breakdown.request, estimateTokens(request));
      assert.ok(breakdown.history <= 4 + 5);
      assert.ok(breakdown.memories <= 3);
      assert.equal(metrics.historyMessages, 6);
      assert.equal(
        breakdown.total,
        breakdown.system +
          breakdown.history +
          breakdown.memories +
          breakdown.request,
      );
    } finally {
      await server.close();
    }
  }

  assert.equal(new Set(objectives).size, 1);
});

test("reflection retries reuse the same budgeted objective", async () => {
  const base = createFakeStrategy("react", {
    answer: "resposta inicial",
    systemPrompt: SYSTEM_PROMPT,
  });
  const critic = {
    critiqueCalls: 0,
    async critique() {
      this.critiqueCalls += 1;
      return this.critiqueCalls === 1
        ? {
            approved: false,
            feedback: "ajuste a resposta",
            metrics: { llmCalls: 1, latencyMs: 0 },
          }
        : {
            approved: true,
            feedback: "aprovado",
            metrics: { llmCalls: 1, latencyMs: 0 },
          };
    },
  };
  const llm = new ScriptedChatModel([new AIMessage("x")]);
  const reflected = withReflection(base, { llm, critic });
  const registry = {
    names: ["react", "reflect:react"],
    get(name: string): ReasoningStrategy | undefined {
      return name === "react" || name === "reflect:react" ? reflected : undefined;
    },
    reflect() {
      return reflected;
    },
  };
  const { store, id } = await seededStore();
  const app = createApp({
    registry,
    conversationStore: store,
    memoryStore: scoredMemoryStore(),
    env: BUDGET_ENV,
  });
  const server = await startTestServer(app);

  try {
    const response = await postChat(server.url, {
      message: "pedido atual",
      conversationId: id,
      userId: "user-a",
      reflect: true,
    });

    assert.equal(response.status, 200);
    assert.equal(base.calls.length, 2);
    assert.equal(base.calls[0]?.objective, base.calls[1]?.objective);
  } finally {
    await server.close();
  }
});

test("default budgets preserve small prompts and all strategy variants", async () => {
  const registry = createAgentLikeFakeRegistry();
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
  });
  const server = await startTestServer(app);

  try {
    const response = await postChat(server.url, {
      message: "status?",
      conversationId: conversation.id,
      reflect: true,
    });

    assert.equal(response.status, 200);
    const objective = registry.reflectedReact.calls[0]?.objective ?? "";
    assert.match(objective, /Usuário: oi/);
    assert.match(objective, /Assistente: olá/);
    assert.ok(objective.endsWith("[Pedido atual]\nstatus?"));
  } finally {
    await server.close();
  }
});
