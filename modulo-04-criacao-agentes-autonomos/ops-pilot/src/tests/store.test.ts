import assert from "node:assert/strict";
import { test } from "node:test";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { createAgentTools } from "../agents/tools.js";
import { SqliteOpsStore } from "../store/sqlite-ops-store.js";

function createStore(): SqliteOpsStore {
  return new SqliteOpsStore({
    path: ":memory:",
    idGenerator: () => "inc-002",
    now: () => "2026-11-30T12:00:00.000Z",
  });
}

function findTool(tools: StructuredToolInterface[], name: string): StructuredToolInterface {
  const found = tools.find((candidate) => candidate.name === name);
  assert.ok(found, `tool ${name} should exist`);
  return found;
}

test("agent tools list, open and resolve incidents over sqlite memory", async () => {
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
  assert.equal(opened.incident.summary, null);

  const resolved = JSON.parse(
    (await resolveIncident.invoke({ id: "inc-001" })) as string,
  );
  assert.equal(resolved.ok, true);
  assert.equal(resolved.incident.status, "resolved");

  store.close();
});

test("list_alerts rejects statuses outside the schema", async () => {
  const store = createStore();
  const tools = createAgentTools(store);
  const listAlerts = findTool(tools, "list_alerts");

  await assert.rejects(() => listAlerts.invoke({ status: "bogus" }));

  store.close();
});
