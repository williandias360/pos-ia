import assert from "node:assert/strict";
import { test } from "node:test";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { createAgentTools } from "../agents/tools.js";
import { SqliteOpsStore } from "../store/sqlite-ops-store.js";

function findTool(
  tools: StructuredToolInterface[],
  name: string,
): StructuredToolInterface {
  const found = tools.find((candidate) => candidate.name === name);
  assert.ok(found, `tool ${name} should exist`);
  return found;
}

function createTools(): {
  store: SqliteOpsStore;
  listIncidents: StructuredToolInterface;
} {
  const store = new SqliteOpsStore({
    path: ":memory:",
    idGenerator: () => "inc-002",
    now: () => "2026-11-30T12:00:00.000Z",
  });
  const tools = createAgentTools(store);

  return { store, listIncidents: findTool(tools, "list_incidents") };
}

test("list_incidents defaults to open incidents", async () => {
  const { store, listIncidents } = createTools();

  const result = JSON.parse((await listIncidents.invoke({})) as string);

  assert.equal(result.ok, true);
  assert.equal(result.incidents.length, 1);
  assert.equal(result.incidents[0].id, "inc-001");
  assert.equal(result.incidents[0].status, "open");
  assert.equal(result.incidents[0].summary, null);

  store.close();
});

test("list_incidents filters open, resolved and all", async () => {
  const { store, listIncidents } = createTools();

  await store.openIncident({
    title: "Novo incidente",
    service: "Checkout",
    severity: "high",
  });
  await store.resolveIncident("inc-001");

  const open = JSON.parse((await listIncidents.invoke({ status: "open" })) as string);
  const resolved = JSON.parse(
    (await listIncidents.invoke({ status: "resolved" })) as string,
  );
  const all = JSON.parse((await listIncidents.invoke({ status: "all" })) as string);

  assert.equal(open.incidents.length, 1);
  assert.equal(open.incidents[0].id, "inc-002");
  assert.equal(resolved.incidents.length, 1);
  assert.equal(resolved.incidents[0].id, "inc-001");
  assert.equal(all.incidents.length, 2);

  store.close();
});

test("list_incidents returns an empty list when the filter has no matches", async () => {
  const { store, listIncidents } = createTools();

  const result = JSON.parse(
    (await listIncidents.invoke({ status: "resolved" })) as string,
  );

  assert.equal(result.ok, true);
  assert.deepEqual(result.incidents, []);

  store.close();
});

test("list_incidents rejects statuses outside the schema", async () => {
  const { store, listIncidents } = createTools();

  await assert.rejects(() => listIncidents.invoke({ status: "bogus" }));
  await assert.rejects(() => listIncidents.invoke({ status: "mitigated" }));

  store.close();
});
