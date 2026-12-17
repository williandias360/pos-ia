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

const NOW = new Date("2026-12-17T12:00:00.000Z");
const HOUR = 60 * 60 * 1000;

interface SeedRequest {
  id: string;
  status: "completed" | "failed" | "in_progress";
  metrics: unknown;
  route: string | null;
  at: Date;
}

async function withStatsServer(
  run: (server: TestServer) => Promise<void>,
): Promise<void> {
  let clock = NOW.getTime();
  const traceStore = new SqliteTraceStore({
    path: ":memory:",
    now: () => new Date(clock).toISOString(),
  });
  const registry: StrategyRegistry = createAgentLikeFakeRegistry();

  const seeds: SeedRequest[] = [
    {
      id: "req-free",
      status: "completed",
      metrics: { latencyMs: 100, promptTokens: 1000, modelUsed: "free/model:free" },
      route: "react",
      at: new Date(NOW.getTime() - 1 * HOUR),
    },
    {
      id: "req-failed",
      status: "failed",
      metrics: { latencyMs: 300, promptTokens: 2000, modelUsed: "paid/model" },
      route: "reflect",
      at: new Date(NOW.getTime() - 2 * HOUR),
    },
    {
      id: "req-unknown-route",
      status: "completed",
      metrics: { latencyMs: 200, promptTokens: 500, modelUsed: "paid/model" },
      route: null,
      at: new Date(NOW.getTime() - 3 * HOUR),
    },
    {
      id: "req-old",
      status: "completed",
      metrics: { latencyMs: 50, promptTokens: 500, modelUsed: "paid/model" },
      route: "react",
      at: new Date(NOW.getTime() - 48 * HOUR),
    },
  ];

  for (const seed of seeds) {
    clock = seed.at.getTime();
    traceStore.saveRequest({
      id: seed.id,
      status: seed.status,
      metrics: seed.metrics,
      requestIdHeader: seed.id,
      requestIdBody: null,
    });

    if (seed.route) {
      traceStore.saveTraceEvent({
        requestId: seed.id,
        node: "roteador",
        type: "route",
        payload: { route: seed.route, reason: "teste", node: "roteador" },
        sequence: 1,
      });
    }
  }

  const app = createApp({
    registry,
    conversationStore: new FakeConversationStore(),
    memoryStore: new FakeMemoryStore(),
    traceStore,
    now: () => NOW,
    env: { OPSPILOT_PRICE_PER_1M_TOKENS: "1" },
  });
  const server = await startTestServer(app);
  try {
    await run(server);
  } finally {
    await server.close();
    traceStore.close();
  }
}

interface StatsResponse {
  status: number;
  body: Record<string, unknown>;
}

async function getStats(
  baseUrl: string,
  query = "",
): Promise<StatsResponse> {
  const response = await fetch(`${baseUrl}/stats${query}`);
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
  };
}

test("GET /stats?since=24: agrega a janela, exclui antigas e quebra por rota/modelo", async () => {
  await withStatsServer(async (server) => {
    const response = await getStats(server.url, "?since=24");

    assert.equal(response.status, 200);
    assert.equal(response.body.since, "2026-12-16T12:00:00.000Z");
    assert.equal(response.body.windowHours, 24);
    assert.equal(response.body.total, 3);
    assert.equal(response.body.errors, 1);
    assert.equal(response.body.tokens, 3500);
    assert.equal(response.body.cost, 0.0025);
    assert.deepEqual(response.body.latencyMs, { p50: 200, p95: 300 });

    assert.deepEqual(response.body.byRoute, [
      {
        route: "react",
        total: 1,
        errors: 0,
        tokens: 1000,
        cost: 0,
        latencyMs: { p50: 100, p95: 100 },
      },
      {
        route: "reflect",
        total: 1,
        errors: 1,
        tokens: 2000,
        cost: 0.002,
        latencyMs: { p50: 300, p95: 300 },
      },
      {
        route: "unknown",
        total: 1,
        errors: 0,
        tokens: 500,
        cost: 0.0005,
        latencyMs: { p50: 200, p95: 200 },
      },
    ]);

    assert.deepEqual(response.body.byModel, [
      {
        model: "paid/model",
        total: 2,
        errors: 1,
        tokens: 2500,
        cost: 0.0025,
        latencyMs: { p50: 200, p95: 300 },
      },
      {
        model: "free/model:free",
        total: 1,
        errors: 0,
        tokens: 1000,
        cost: 0,
        latencyMs: { p50: 100, p95: 100 },
      },
    ]);
  });
});

test("GET /stats: since ausente usa a janela padrão de 24 horas", async () => {
  await withStatsServer(async (server) => {
    const response = await getStats(server.url);

    assert.equal(response.status, 200);
    assert.equal(response.body.windowHours, 24);
    assert.equal(response.body.total, 3);
  });
});

test("GET /stats?since=72: inclui requisições mais antigas dentro da janela", async () => {
  await withStatsServer(async (server) => {
    const response = await getStats(server.url, "?since=72");

    assert.equal(response.status, 200);
    assert.equal(response.body.windowHours, 72);
    assert.equal(response.body.total, 4);
    assert.equal(response.body.errors, 1);
    assert.equal(response.body.tokens, 4000);
    assert.equal(response.body.cost, 0.003);
    assert.deepEqual(response.body.latencyMs, { p50: 100, p95: 300 });

    const react = (response.body.byRoute as Array<Record<string, unknown>>).find(
      (bucket) => bucket.route === "react",
    );
    assert.equal(react?.total, 2);
    assert.equal(react?.tokens, 1500);
    assert.equal(react?.cost, 0.0005);
  });
});

test("GET /stats: since inválido retorna 400 INVALID_QUERY", async () => {
  await withStatsServer(async (server) => {
    for (const since of ["0", "-1", "abc", "1.5", "99999"]) {
      const response = await getStats(server.url, `?since=${since}`);

      assert.equal(response.status, 400, `since=${since} deveria ser inválido`);
      assert.equal(response.body.code, "INVALID_QUERY");
      const issues = response.body.issues as Array<{ path: string }>;
      assert.equal(issues[0]?.path, "since");
    }
  });
});
