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
  consultarRunbook: StructuredToolInterface;
} {
  const store = new SqliteOpsStore({ path: ":memory:" });
  const tools = createAgentTools(store);

  return { store, consultarRunbook: findTool(tools, "consultar_runbook") };
}

test("consultar_runbook finds runbooks by service id", async () => {
  const { store, consultarRunbook } = createTools();

  for (const [service, expectedId] of [
    ["svc-checkout", "rb-checkout"],
    ["svc-payments", "rb-payments"],
    ["svc-auth", "rb-auth"],
  ] as const) {
    const result = JSON.parse(
      (await consultarRunbook.invoke({ service })) as string,
    );

    assert.equal(result.ok, true);
    assert.equal(result.runbook.id, expectedId);
    assert.equal(result.runbook.serviceId, service);
    assert.ok(result.runbook.title.length > 0);
    assert.ok(result.runbook.content.length > 0);
  }

  store.close();
});

test("consultar_runbook finds runbooks by exact service name and trims input", async () => {
  const { store, consultarRunbook } = createTools();

  const checkout = JSON.parse(
    (await consultarRunbook.invoke({ service: "  Checkout  " })) as string,
  );
  const payments = JSON.parse(
    (await consultarRunbook.invoke({ service: "Pagamentos" })) as string,
  );
  const auth = JSON.parse(
    (await consultarRunbook.invoke({ service: "Autenticação" })) as string,
  );

  assert.equal(checkout.runbook.id, "rb-checkout");
  assert.equal(payments.runbook.id, "rb-payments");
  assert.equal(auth.runbook.id, "rb-auth");

  store.close();
});

test("consultar_runbook returns RUNBOOK_NOT_FOUND for services without a runbook", async () => {
  const { store, consultarRunbook } = createTools();

  for (const service of ["svc-search", "Busca", "svc-notifications"]) {
    const result = JSON.parse(
      (await consultarRunbook.invoke({ service })) as string,
    );

    assert.equal(result.ok, false);
    assert.equal(result.error.code, "RUNBOOK_NOT_FOUND");
  }

  store.close();
});

test("consultar_runbook returns SERVICE_NOT_FOUND for unknown services", async () => {
  const { store, consultarRunbook } = createTools();

  const result = JSON.parse(
    (await consultarRunbook.invoke({ service: "svc-unknown" })) as string,
  );

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "SERVICE_NOT_FOUND");

  store.close();
});

test("consultar_runbook rejects empty service values", async () => {
  const { store, consultarRunbook } = createTools();

  await assert.rejects(() => consultarRunbook.invoke({ service: "   " }));

  store.close();
});
