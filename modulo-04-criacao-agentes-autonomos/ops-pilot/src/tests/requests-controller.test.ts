import assert from "node:assert/strict";
import { test } from "node:test";
import type { StrategyRegistry } from "../agents/index.js";
import { createApp } from "../http/server.js";
import { SqliteTraceStore } from "../store/sqlite-trace-store.js";
import {
  createAgentLikeFakeRegistry,
  startTestServer,
  type TestServer,
} from "./helpers/http-chat.js";
import { FakeConversationStore } from "./helpers/conversation-store.js";
import { FakeMemoryStore } from "./helpers/memory-store.js";

async function withRequestsServer(
  run: (server: TestServer, store: SqliteTraceStore) => Promise<void>,
): Promise<void> {
  const traceStore = new SqliteTraceStore({ path: ":memory:" });
  const registry: StrategyRegistry = createAgentLikeFakeRegistry();

  // Seed two requests with traces.
  traceStore.saveRequest({
    id: "req-a",
    status: "completed",
    metrics: { llmCalls: 1, latencyMs: 10 },
    requestIdHeader: "req-a",
    requestIdBody: null,
  });
  traceStore.saveTraceEvent({
    requestId: "req-a",
    node: "roteador",
    type: "route",
    payload: { route: "react" },
    sequence: 1,
  });
  traceStore.saveTraceEvent({
    requestId: "req-a",
    node: "react",
    type: "answer",
    payload: { content: "resposta a" },
    sequence: 2,
  });

  traceStore.saveRequest({
    id: "req-b",
    status: "completed",
    metrics: { llmCalls: 2, latencyMs: 20 },
    requestIdHeader: null,
    requestIdBody: "req-b",
  });
  traceStore.saveTraceEvent({
    requestId: "req-b",
    node: "react",
    type: "answer",
    payload: { content: "resposta b" },
    sequence: 1,
  });

  const app = createApp({
    registry,
    conversationStore: new FakeConversationStore(),
    memoryStore: new FakeMemoryStore(),
    traceStore,
  });
  const server = await startTestServer(app);
  try {
    await run(server, traceStore);
  } finally {
    await server.close();
  }
}

async function getRequest(baseUrl: string, requestId: string): Promise<{ status: number; body: unknown }> {
  const response = await fetch(`${baseUrl}/requests/${requestId}`);
  return { status: response.status, body: (await response.json()) as unknown };
}

test("GET /requests/:id: retorna registro e trace ordenado para requestId existente", async () => {
  await withRequestsServer(async (server) => {
    const response = await getRequest(server.url, "req-a");

    assert.equal(response.status, 200);
    const body = response.body as {
      requestId: string;
      status: string;
      metrics: unknown;
      trace: Array<{ node: string; type: string; sequence: number }>;
    };
    assert.equal(body.requestId, "req-a");
    assert.equal(body.status, "completed");
    assert.deepEqual(body.metrics, { llmCalls: 1, latencyMs: 10 });
    assert.equal(body.trace.length, 2);
    assert.equal(body.trace[0].sequence, 1);
    assert.equal(body.trace[1].sequence, 2);
    assert.equal(body.trace[0].node, "roteador");
    assert.equal(body.trace[1].node, "react");
  });
});

test("GET /requests/:id: trace ordenado cronologicamente por sequence", async () => {
  await withRequestsServer(async (server) => {
    const response = await getRequest(server.url, "req-a");
    assert.equal(response.status, 200);
    const body = response.body as { trace: Array<{ sequence: number }> };
    const sequences = body.trace.map((e) => e.sequence);
    assert.deepEqual(sequences, sequences.slice().sort((a, b) => a - b));
  });
});

test("GET /requests/:id: requestId inexistente retorna 404 sem vazar outras requisições", async () => {
  await withRequestsServer(async (server) => {
    const response = await getRequest(server.url, "nao-existe");
    assert.equal(response.status, 404);
    assert.equal((response.body as { code: string }).code, "REQUEST_NOT_FOUND");
  });
});

test("GET /requests/:id: requestId com formato inválido retorna 400", async () => {
  await withRequestsServer(async (server) => {
    const response = await getRequest(server.url, "inválido!@#");
    assert.equal(response.status, 400);
    assert.equal((response.body as { code: string }).code, "INVALID_REQUEST_ID");
  });
});

test("GET /requests/:id: não vaza dados de outras requisições", async () => {
  await withRequestsServer(async (server) => {
    const responseA = await getRequest(server.url, "req-a");
    assert.equal(responseA.status, 200);
    const bodyA = responseA.body as { trace: Array<{ node: string }> };
    for (const event of bodyA.trace) {
      assert.notEqual(event.node, "trace-de-b");
    }

    const responseB = await getRequest(server.url, "req-b");
    assert.equal(responseB.status, 200);
    const bodyB = responseB.body as { trace: Array<{ node: string }> };
    assert.equal(bodyB.trace.length, 1);
    assert.equal(bodyB.trace[0].node, "react");
  });
});
