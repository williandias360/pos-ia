import assert from "node:assert/strict";
import { test } from "node:test";
import {
  IncidentAlreadyResolvedError,
  IncidentNotFoundError,
  ServiceNotFoundError,
} from "../agents/errors.js";
import { buildSeedData } from "../store/fixtures.js";
import { InMemoryOpsStore } from "../store/in-memory.js";

function createStore(): InMemoryOpsStore {
  return new InMemoryOpsStore({
    idGenerator: () => "inc-002",
    now: () => "2026-11-30T12:00:00.000Z",
  });
}

test("buildSeedData returns the required 5 services, 6 alerts and runbooks", () => {
  const data = buildSeedData();

  assert.equal(data.services.length, 5);
  assert.equal(data.alerts.length, 6);
  assert.equal(data.alerts.filter((alert) => alert.status === "firing").length, 3);
  assert.equal(data.alerts.filter((alert) => alert.status === "resolved").length, 3);
  assert.equal(data.incidents.length, 1);
  assert.equal(data.incidents[0]?.status, "open");
  assert.equal(data.incidents[0]?.summary, null);
  assert.equal(data.runbooks.length, 3);
  assert.deepEqual(
    data.runbooks.map((runbook) => runbook.serviceId),
    ["svc-checkout", "svc-payments", "svc-auth"],
  );
});

test("in-memory store filters alerts by status and supports all", async () => {
  const store = createStore();

  assert.equal((await store.listAlerts("firing")).length, 3);
  assert.equal((await store.listAlerts("resolved")).length, 3);
  assert.equal((await store.listAlerts("all")).length, 6);
});

test("in-memory store filters incidents and keeps all as default", async () => {
  const store = createStore();

  assert.equal((await store.listIncidents("open")).length, 1);
  assert.equal((await store.listIncidents("resolved")).length, 0);
  assert.equal((await store.listIncidents("all")).length, 1);
  assert.equal((await store.listIncidents()).length, 1);
});

test("in-memory store resolves services by id and exact name", async () => {
  const store = createStore();

  assert.equal((await store.getService("svc-checkout"))?.name, "Checkout");
  assert.equal((await store.getService("Checkout"))?.id, "svc-checkout");
  assert.equal(await store.getService("svc-unknown"), undefined);
});

test("in-memory store resolves runbooks by service id and exact name", async () => {
  const store = createStore();

  assert.equal((await store.getRunbook("svc-checkout"))?.id, "rb-checkout");
  assert.equal((await store.getRunbook("Pagamentos"))?.id, "rb-payments");
  assert.equal(await store.getRunbook("svc-search"), undefined);
  assert.equal(await store.getRunbook("svc-unknown"), undefined);
});

test("in-memory store opens an incident and resolves it once", async () => {
  const store = createStore();
  const incident = await store.openIncident({
    title: "Checkout degradado",
    service: "Checkout",
    severity: "critical",
  });

  assert.equal(incident.id, "inc-002");
  assert.equal(incident.serviceId, "svc-checkout");
  assert.equal(incident.status, "open");
  assert.equal(incident.resolvedAt, null);
  assert.equal(incident.summary, null);

  const resolved = await store.resolveIncident("inc-002");
  assert.equal(resolved.status, "resolved");
  assert.equal(resolved.resolvedAt, "2026-11-30T12:00:00.000Z");

  await assert.rejects(() => store.resolveIncident("inc-002"), IncidentAlreadyResolvedError);
});

test("in-memory store rejects unknown services and incidents", async () => {
  const store = createStore();

  await assert.rejects(
    () => store.openIncident({ title: "x", service: "svc-unknown", severity: "high" }),
    ServiceNotFoundError,
  );
  await assert.rejects(() => store.resolveIncident("inc-404"), IncidentNotFoundError);
});

test("in-memory store returns defensive copies", async () => {
  const store = createStore();
  const alerts = await store.listAlerts("firing");
  alerts[0]!.title = "alterado";

  const fresh = await store.listAlerts("firing");
  assert.notEqual(fresh[0]!.title, "alterado");

  const runbook = await store.getRunbook("svc-checkout");
  if (runbook) {
    runbook.content = "alterado";
  }
  const freshRunbook = await store.getRunbook("svc-checkout");
  assert.notEqual(freshRunbook?.content, "alterado");
});
