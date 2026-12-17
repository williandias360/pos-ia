import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../http/server.js";
import {
  createAgentLikeFakeRegistry,
  postChat,
  startTestServer,
  type TestServer,
} from "./helpers/http-chat.js";
import { FakeConversationStore } from "./helpers/conversation-store.js";
import { FakeMemoryStore } from "./helpers/memory-store.js";

async function withServer<T>(
  run: (context: {
    server: TestServer;
    registry: ReturnType<typeof createAgentLikeFakeRegistry>;
    conversationStore: FakeConversationStore;
    memoryStore: FakeMemoryStore;
  }) => Promise<T>,
  options: {
    registry?: ReturnType<typeof createAgentLikeFakeRegistry>;
    conversationStore?: FakeConversationStore;
    memoryStore?: FakeMemoryStore;
  } = {},
): Promise<T> {
  const registry = options.registry ?? createAgentLikeFakeRegistry();
  const conversationStore = options.conversationStore ?? new FakeConversationStore();
  const memoryStore = options.memoryStore ?? new FakeMemoryStore();
  const app = createApp({ registry, conversationStore, memoryStore });
  const server = await startTestServer(app);

  try {
    return await run({ server, registry, conversationStore, memoryStore });
  } finally {
    await server.close();
  }
}

function blockCount(prompt: string, header: string): number {
  return prompt.split(header).length - 1;
}

test("POST /chat injects recalled memories into the prompt for a userId", async () => {
  const memoryStore = new FakeMemoryStore({
    facts: {
      "user-a": [
        "Trabalho no checkout da empresa.",
        "Prefiro alertas agrupados por serviço.",
      ],
    },
  });

  await withServer(
    async ({ server, registry, memoryStore: usedStore }) => {
      const response = await postChat(server.url, {
        message: "Qual equipe cuida dos pagamentos?",
        userId: "user-a",
      });

      assert.equal(response.status, 200);
      assert.deepEqual(Object.keys(response.body).sort(), [
        "answer",
        "conversationId",
        "metrics",
        "requestId",
        "trace",
      ]);

      const prompt = registry.react.calls[0]!.objective;

      assert.match(prompt, /\[Memórias relevantes do usuário\]/);
      assert.match(prompt, /- Trabalho no checkout da empresa\./);
      assert.match(prompt, /- Prefiro alertas agrupados por serviço\./);
      assert.match(prompt, /\[Pedido atual\]\nQual equipe cuida dos pagamentos\?$/);
      assert.deepEqual(usedStore.recallCalls, [
        { userId: "user-a", query: "Qual equipe cuida dos pagamentos?" },
      ]);
    },
    { memoryStore },
  );
});

test("POST /chat without userId never consults memory and keeps the prompt unchanged", async () => {
  const memoryStore = new FakeMemoryStore({
    facts: { "user-a": ["fato que não deve ser usado"] },
  });

  await withServer(
    async ({ server, registry, memoryStore: usedStore }) => {
      const response = await postChat(server.url, { message: "olá" });

      assert.equal(response.status, 200);
      assert.equal(registry.react.calls[0]!.objective, "olá");
      assert.equal(usedStore.recallCalls.length, 0);
    },
    { memoryStore },
  );
});

test("POST /chat with a user without memories keeps the prompt unchanged", async () => {
  await withServer(async ({ server, registry }) => {
    const response = await postChat(server.url, {
      message: "olá",
      userId: "usuario-novo",
    });

    assert.equal(response.status, 200);
    assert.equal(registry.react.calls[0]!.objective, "olá");
  });
});

test("POST /chat orders history, memories and the current request", async () => {
  const conversationStore = new FakeConversationStore();
  const conversation = await conversationStore.create();

  await conversationStore.append(conversation.id, [
    { role: "user", content: "Liste os alertas." },
    { role: "assistant", content: "Há 1 alerta crítico." },
  ]);

  const memoryStore = new FakeMemoryStore({
    facts: { "user-a": ["Trabalho no checkout da empresa."] },
  });

  await withServer(
    async ({ server, registry }) => {
      const response = await postChat(server.url, {
        message: "Quais devo priorizar hoje?",
        userId: "user-a",
        conversationId: conversation.id,
      });

      assert.equal(response.status, 200);

      const prompt = registry.react.calls[0]!.objective;
      const historyIndex = prompt.indexOf("[Histórico recente da conversa]");
      const memoryIndex = prompt.indexOf("[Memórias relevantes do usuário]");
      const requestIndex = prompt.indexOf("[Pedido atual]");

      assert.ok(historyIndex >= 0);
      assert.ok(memoryIndex > historyIndex);
      assert.ok(requestIndex > memoryIndex);
      assert.match(prompt, /Usuário: Liste os alertas\./);
      assert.match(prompt, /Assistente: Há 1 alerta crítico\./);
      assert.match(prompt, /- Trabalho no checkout da empresa\./);
    },
    { conversationStore, memoryStore },
  );
});

test("POST /chat recalls and injects memories only once when reflecting", async () => {
  const memoryStore = new FakeMemoryStore({
    facts: { "user-a": ["Prefiro alertas agrupados por serviço."] },
  });

  await withServer(
    async ({ server, registry, memoryStore: usedStore }) => {
      const response = await postChat(server.url, {
        message: "priorize",
        userId: "user-a",
        reflect: true,
      });

      assert.equal(response.status, 200);
      assert.equal(usedStore.recallCalls.length, 1);
      assert.equal(registry.reflectedReact.calls.length, 1);

      const prompt = registry.reflectedReact.calls[0]!.objective;

      assert.equal(blockCount(prompt, "[Memórias relevantes do usuário]"), 1);
      assert.equal(blockCount(prompt, "- Prefiro alertas agrupados por serviço."), 1);
    },
    { memoryStore },
  );
});

test("POST /chat trims userId before recalling", async () => {
  const memoryStore = new FakeMemoryStore({
    facts: { "user-a": ["fato relevante"] },
  });

  await withServer(
    async ({ server, memoryStore: usedStore }) => {
      const response = await postChat(server.url, {
        message: "x",
        userId: "  user-a  ",
      });

      assert.equal(response.status, 200);
      assert.deepEqual(usedStore.recallCalls, [{ userId: "user-a", query: "x" }]);
    },
    { memoryStore },
  );
});

test("POST /chat rejects empty, oversized and non-text userId with 400 before recall", async () => {
  const memoryStore = new FakeMemoryStore();
  const cases: unknown[] = ["   ", "a".repeat(201), 123];

  await withServer(
    async ({ server, memoryStore: usedStore }) => {
      for (const userId of cases) {
        const response = await postChat(server.url, { message: "x", userId });
        const issues = response.body.issues as Array<{ path: string }>;

        assert.equal(response.status, 400);
        assert.equal(response.body.code, "INVALID_BODY");
        assert.ok(issues.some((issue) => issue.path === "userId"));
      }

      assert.equal(usedStore.recallCalls.length, 0);
    },
    { memoryStore },
  );
});
