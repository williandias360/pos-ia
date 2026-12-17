import assert from "node:assert/strict";
import { test } from "node:test";
import { SqliteTraceStore } from "../store/sqlite-trace-store.js";

async function withStore<T>(run: (store: SqliteTraceStore) => Promise<T>): Promise<T> {
  const store = new SqliteTraceStore({ path: ":memory:" });
  try {
    return await run(store);
  } finally {
    store.close();
  }
}

test("sqlite-trace-store: DDL is idempotent and creates requests/trace_events tables", async () => {
  await withStore(async (store) => {
    // Re-initializing must not throw (idempotent DDL via new instance).
    new SqliteTraceStore({ path: ":memory:" }).close();

    assert.equal(store.getRequest("req-1"), undefined);
    assert.deepEqual(store.getTraceEvents("req-1"), []);
  });
});

test("sqlite-trace-store: save and get request record", async () => {
  await withStore(async (store) => {
    store.saveRequest({
      id: "req-1",
      status: "completed",
      metrics: { llmCalls: 1, latencyMs: 10 },
      requestIdHeader: "req-1",
      requestIdBody: null,
    });

    const record = store.getRequest("req-1");
    assert.ok(record);
    assert.equal(record!.id, "req-1");
    assert.equal(record!.status, "completed");
    assert.deepEqual(record!.metrics, { llmCalls: 1, latencyMs: 10 });
    assert.equal(record!.requestIdHeader, "req-1");
    assert.equal(record!.requestIdBody, null);
    assert.ok(record!.createdAt);
  });
});

test("sqlite-trace-store: getRequest returns undefined for unknown id", async () => {
  await withStore(async (store) => {
    assert.equal(store.getRequest("nao-existe"), undefined);
  });
});

test("sqlite-trace-store: save and get trace events ordered by sequence", async () => {
  await withStore(async (store) => {
    store.saveRequest({
      id: "req-1",
      status: "completed",
      metrics: {},
      requestIdHeader: null,
      requestIdBody: "req-1",
    });

    store.saveTraceEvent({
      requestId: "req-1",
      node: "roteador",
      type: "route",
      payload: { route: "react" },
      sequence: 1,
    });
    store.saveTraceEvent({
      requestId: "req-1",
      node: "react",
      type: "answer",
      payload: { content: "olá" },
      sequence: 2,
    });
    store.saveTraceEvent({
      requestId: "req-1",
      node: "roteador",
      type: "route",
      payload: { route: "react" },
      sequence: 0,
    });

    const events = store.getTraceEvents("req-1");
    assert.equal(events.length, 3);
    assert.equal(events[0].sequence, 0);
    assert.equal(events[1].sequence, 1);
    assert.equal(events[2].sequence, 2);
    assert.equal(events[0].node, "roteador");
    assert.equal(events[1].node, "roteador");
    assert.equal(events[2].node, "react");
    assert.deepEqual(events[0].payload, { route: "react" });
    assert.deepEqual(events[1].payload, { route: "react" });
    assert.deepEqual(events[2].payload, { content: "olá" });
    assert.equal(events[0].type, "route");
    assert.equal(events[1].type, "route");
    assert.equal(events[2].type, "answer");
  });
});

test("sqlite-trace-store: trace event payload can be a structured object", async () => {
  await withStore(async (store) => {
    store.saveRequest({
      id: "req-1",
      status: "completed",
      metrics: {},
      requestIdHeader: null,
      requestIdBody: null,
    });

    store.saveTraceEvent({
      requestId: "req-1",
      node: "react",
      type: "action",
      payload: { tool: "open_incident", args: { title: "x" } },
      sequence: 1,
    });

    const events = store.getTraceEvents("req-1");
    assert.equal(events.length, 1);
    assert.deepEqual(events[0].payload, {
      tool: "open_incident",
      args: { title: "x" },
    });
  });
});

test("sqlite-trace-store: listRequestStatsSince filtra pela janela e resolve a rota", async () => {
  let clock = Date.parse("2026-12-17T12:00:00.000Z");
  const store = new SqliteTraceStore({
    path: ":memory:",
    now: () => new Date(clock).toISOString(),
  });

  try {
    clock = Date.parse("2026-12-17T11:00:00.000Z");
    store.saveRequest({
      id: "recent",
      status: "completed",
      metrics: { latencyMs: 10 },
      requestIdHeader: "recent",
      requestIdBody: null,
    });
    store.saveTraceEvent({
      requestId: "recent",
      node: "roteador",
      type: "route",
      payload: { route: "react" },
      sequence: 1,
    });

    clock = Date.parse("2026-12-17T10:00:00.000Z");
    store.saveRequest({
      id: "no-route",
      status: "failed",
      metrics: {},
      requestIdHeader: null,
      requestIdBody: "no-route",
    });

    clock = Date.parse("2026-12-15T12:00:00.000Z");
    store.saveRequest({
      id: "old",
      status: "completed",
      metrics: {},
      requestIdHeader: null,
      requestIdBody: null,
    });

    const rows = store.listRequestStatsSince("2026-12-16T12:00:00.000Z");

    assert.deepEqual(
      rows.map((row) => row.id),
      ["no-route", "recent"],
    );

    const recent = rows.find((row) => row.id === "recent");
    assert.equal(recent?.route, "react");
    assert.deepEqual(recent?.metrics, { latencyMs: 10 });

    const noRoute = rows.find((row) => row.id === "no-route");
    assert.equal(noRoute?.route, null);
  } finally {
    store.close();
  }
});

test("sqlite-trace-store: listRequestStatsSince tolera payload de rota inválido", async () => {
  const store = new SqliteTraceStore({ path: ":memory:" });

  try {
    store.saveRequest({
      id: "req-1",
      status: "completed",
      metrics: {},
      requestIdHeader: null,
      requestIdBody: null,
    });
    store.saveTraceEvent({
      requestId: "req-1",
      node: "roteador",
      type: "route",
      payload: { reason: "sem rota" },
      sequence: 1,
    });

    const [row] = store.listRequestStatsSince("1970-01-01T00:00:00.000Z");

    assert.equal(row?.route, null);
  } finally {
    store.close();
  }
});

test("sqlite-trace-store: trace events are isolated by requestId", async () => {
  await withStore(async (store) => {
    store.saveRequest({
      id: "req-a",
      status: "completed",
      metrics: {},
      requestIdHeader: null,
      requestIdBody: null,
    });
    store.saveRequest({
      id: "req-b",
      status: "completed",
      metrics: {},
      requestIdHeader: null,
      requestIdBody: null,
    });

    store.saveTraceEvent({
      requestId: "req-a",
      node: "react",
      type: "answer",
      payload: { content: "a" },
      sequence: 1,
    });
    store.saveTraceEvent({
      requestId: "req-b",
      node: "react",
      type: "answer",
      payload: { content: "b" },
      sequence: 1,
    });

    const eventsA = store.getTraceEvents("req-a");
    const eventsB = store.getTraceEvents("req-b");

    assert.equal(eventsA.length, 1);
    assert.equal(eventsB.length, 1);
    assert.deepEqual(eventsA[0].payload, { content: "a" });
    assert.deepEqual(eventsB[0].payload, { content: "b" });
    assert.equal(store.getRequest("req-a")!.id, "req-a");
    assert.equal(store.getRequest("req-b")!.id, "req-b");
  });
});
