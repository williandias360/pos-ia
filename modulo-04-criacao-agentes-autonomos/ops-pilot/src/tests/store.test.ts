import assert from "node:assert/strict";
import { test } from "node:test";
import type { StructuredToolInterface } from "@langchain/core/tools";
import {
  IncidentAlreadyResolvedError,
  IncidentNotFoundError,
  ServiceNotFoundError,
} from "../agents/errors.js";
import { createAgentTools } from "../agents/tools.js";
import { buildSeedData } from "../store/fixtures.js";
import { InMemoryOpsStore } from "../store/in-memory.js";

function createStore(): InMemoryOpsStore {
  return new InMemoryOpsStore({
    idGenerator: () => "inc-002",
    now: () => "2026-11-30T12:00:00.000Z",
  });
}

function findTool(tools: StructuredToolInterface[], name: string): StructuredToolInterface {
  const found = tools.find((candidate) => candidate.name === name);
  assert.ok(found, `tool ${name} should exist`);
  return found;
}

test("buildSeedData returns the required 5 services and 6 alerts", () => {
  const data = buildSeedData();

  assert.equal(data.services.length, 5);
  assert.equal(data.alerts.length, 6);
  assert.equal(data.alerts.filter((alert) => alert.status === "firing").length, 3);
  assert.equal(data.alerts.filter((alert) => alert.status === "resolved").length, 3);
  assert.equal(data.incidents.length, 1);
  assert.equal(data.incidents[0]?.status, "open");
});

test("in-memory store filters alerts by status and supports all", async () => {
  const store = createStore();

  assert.equal((await store.listAlerts("firing")).length, 3);
  assert.equal((await store.listAlerts("resolved")).length, 3);
  assert.equal((await store.listAlerts("all")).length, 6);
});

test("in-memory store resolves services by id and exact name", async () => {
  const store = createStore();

  assert.equal((await store.getService("svc-checkout"))?.name, "Checkout");
  assert.equal((await store.getService("Checkout"))?.id, "svc-checkout");
  assert.equal(await store.getService("svc-unknown"), undefined);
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
});

test("agent tools list, open and resolve incidents", async () => {
  const store = createStore();
  const tools = createAgentTools(store);

  const listAlerts = findTool(tools, "list_alerts");
  const openIncident = findTool(tools, "open_incident");
  const resolveIncident = findTool(tools, "resolve_incident");

  const listed = JSON.parse((await listAlerts.invoke({ status: "firing" })) as string);
  assert.equal(listed.ok, true);
  assert.equal(listed.alerts.length, 3);

  const opened = JSON.parse(
    (await openIncident.invoke({
      title: "Incidente de teste",
      service: "Pagamentos",
      severity: "high",
    })) as string,
  );
  assert.equal(opened.ok, true);
  assert.equal(opened.incident.serviceId, "svc-payments");

  const resolved = JSON.parse(
    (await resolveIncident.invoke({ id: "inc-001" })) as string,
  );
  assert.equal(resolved.ok, true);
  assert.equal(resolved.incident.status, "resolved");
});

test("list_alerts rejects statuses outside the schema", async () => {
  const tools = createAgentTools(createStore());
  const listAlerts = findTool(tools, "list_alerts");

  await assert.rejects(() => listAlerts.invoke({ status: "bogus" }));
});
