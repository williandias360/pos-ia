import assert from "node:assert/strict";
import { test } from "node:test";
import type { StrategyRegistry } from "../agents/index.js";
import { createApp } from "../http/server.js";
import { SqliteTraceStore } from "../store/sqlite-trace-store.js";
import {
  createAgentLikeFakeRegistry,
  postChat,
  startTestServer,
  type TestServer,
} from "./helpers/http-chat.js";
import { FakeConversationStore } from "./helpers/conversation-store.js";
import { FakeMemoryStore } from "./helpers/memory-store.js";

async function withServer(
  registry: StrategyRegistry,
  traceStore: SqliteTraceStore,
  run: (server: TestServer) => Promise<void>,
): Promise<void> {
  const app = createApp({
    registry,
    conversationStore: new FakeConversationStore(),
    memoryStore: new FakeMemoryStore(),
    traceStore,
  });
  const server = await startTestServer(app);
  try {
    await run(server);
  } finally {
    await server.close();
  }
}

test("POST /chat: aceita requestId no corpo e no cabeçalho X-Request-Id e os correlaciona", async () => {
  const registry = createAgentLikeFakeRegistry();
  const traceStore = new SqliteTraceStore({ path: ":memory:" });

  await withServer(registry, traceStore, async (server) => {
    const response = await postChat(
      server.url,
      { message: "oi", requestId: "req-shared" },
      { headers: { "x-request-id": "req-shared" } },
    );

    assert.equal(response.status, 200);
    assert.equal(response.body.requestId, "req-shared");

    const record = traceStore.getRequest("req-shared");
    assert.ok(record, "deve existir registro de métricas para req-shared");
    assert.equal(record!.id, "req-shared");
    assert.equal(record!.requestIdHeader, "req-shared");
    assert.equal(record!.requestIdBody, "req-shared");

    const events = traceStore.getTraceEvents("req-shared");
    assert.ok(events.length > 0, "deve haver eventos de trace para req-shared");
    for (const event of events) {
      assert.equal(event.requestId, "req-shared");
      assert.ok(event.node);
    }
  });
});

test("POST /chat: cabeçalho X-Request-Id é fonte canônica quando difere do corpo", async () => {
  const registry = createAgentLikeFakeRegistry();
  const traceStore = new SqliteTraceStore({ path: ":memory:" });

  await withServer(registry, traceStore, async (server) => {
    const response = await postChat(
      server.url,
      { message: "oi", requestId: "req-body" },
      { headers: { "x-request-id": "req-header" } },
    );

    assert.equal(response.status, 200);

    // O cabeçalho é a fonte canônica: o registro deve usar req-header.
    assert.ok(traceStore.getRequest("req-header"), "registro deve existir para req-header (canônico)");
    assert.equal(
      traceStore.getRequest("req-body"),
      undefined,
      "não deve existir registro separado para req-body",
    );
  });
});

test("POST /chat: aceita requestId apenas no cabeçalho X-Request-Id", async () => {
  const registry = createAgentLikeFakeRegistry();
  const traceStore = new SqliteTraceStore({ path: ":memory:" });

  await withServer(registry, traceStore, async (server) => {
    const response = await postChat(
      server.url,
      { message: "oi" },
      { headers: { "x-request-id": "req-header-only" } },
    );

    assert.equal(response.status, 200);
    assert.ok(traceStore.getRequest("req-header-only"));
  });
});

test("POST /chat: gera requestId automaticamente quando ausente", async () => {
  const registry = createAgentLikeFakeRegistry();
  const traceStore = new SqliteTraceStore({ path: ":memory:" });

  await withServer(registry, traceStore, async (server) => {
    const response = await postChat(server.url, { message: "oi" });

    assert.equal(response.status, 200);

    // O requestId gerado deve ser retornado no corpo para o cliente consultar /requests/:id.
    assert.equal(typeof response.body.requestId, "string");
    assert.ok((response.body.requestId as string).length > 0);

    // Um registro de métricas deve ter sido persistido com o mesmo requestId retornado.
    const requests = traceStore.listRequests();
    assert.equal(requests.length, 1);
    assert.equal(requests[0].id, response.body.requestId);
    assert.equal(requests[0].status, "completed");
  });
});

test("POST /chat: requestId retornado no corpo permite consultar GET /requests/:id", async () => {
  const registry = createAgentLikeFakeRegistry();
  const traceStore = new SqliteTraceStore({ path: ":memory:" });

  await withServer(registry, traceStore, async (server) => {
    const response = await postChat(server.url, { message: "oi" });
    assert.equal(response.status, 200);

    const requestId = response.body.requestId as string;
    assert.ok(requestId);

    const lookup = await fetch(`${server.url}/requests/${requestId}`);
    assert.equal(lookup.status, 200);

    const body = (await lookup.json()) as { requestId: string; trace: unknown[] };
    assert.equal(body.requestId, requestId);
    assert.ok(Array.isArray(body.trace));
  });
});

test("POST /chat: requestId com formato inválido é rejeitado com 400", async () => {
  const registry = createAgentLikeFakeRegistry();
  const traceStore = new SqliteTraceStore({ path: ":memory:" });

  await withServer(registry, traceStore, async (server) => {
    const response = await postChat(
      server.url,
      { message: "oi", requestId: "inválido!@#" },
    );

    assert.equal(response.status, 400);
    assert.equal(response.body.code, "INVALID_BODY");
  });
});
