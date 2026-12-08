import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { SqliteOpsStore } from "../store/sqlite-ops-store.js";

const NOW = "2026-11-30T12:00:00.000Z";

function createStore(): SqliteOpsStore {
  return new SqliteOpsStore({
    path: ":memory:",
    idGenerator: () => "inc-002",
    now: () => NOW,
  });
}

test("sqlite store seeds the deterministic operational dataset", async () => {
  const db = new DatabaseSync(":memory:");
  const store = new SqliteOpsStore({ connection: db, idGenerator: () => "inc-002" });

  const tables = (
    db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all() as Array<{ name: string }>
  ).map((row) => row.name);

  assert.deepEqual(tables, ["alerts", "incidents", "runbooks", "services"]);
  assert.equal((await store.listAlerts("all")).length, 6);
  assert.equal((await store.listIncidents("all")).length, 1);
  assert.equal((await store.getService("svc-checkout"))?.name, "Checkout");
  assert.equal((await store.getService("Checkout"))?.id, "svc-checkout");
  assert.equal(await store.getService("svc-unknown"), undefined);
  assert.equal((await store.getRunbook("svc-checkout"))?.id, "rb-checkout");
  assert.equal((await store.getRunbook("Checkout"))?.id, "rb-checkout");
  assert.equal((await store.getRunbook("Pagamentos"))?.id, "rb-payments");
  assert.equal((await store.getRunbook("Autenticação"))?.id, "rb-auth");
  assert.equal(await store.getRunbook("svc-search"), undefined);
  assert.equal(await store.getRunbook("svc-unknown"), undefined);

  store.close();
});

test("sqlite store DDL is idempotent and does not reseed", async () => {
  const db = new DatabaseSync(":memory:");
  const first = new SqliteOpsStore({ connection: db, idGenerator: () => "inc-002" });
  await first.openIncident({
    title: "Incidente persistido",
    service: "Checkout",
    severity: "high",
  });

  const second = new SqliteOpsStore({ connection: db, idGenerator: () => "inc-003" });

  assert.equal((await second.listIncidents("all")).length, 2);
  assert.equal((await second.getService("svc-checkout"))?.name, "Checkout");
  assert.equal(
    (db.prepare("SELECT COUNT(*) AS count FROM services").get() as { count: number }).count,
    5,
  );

  first.close();
});

test("sqlite store opens, lists and resolves incidents", async () => {
  const store = createStore();
  const opened = await store.openIncident({
    title: "Pagamentos degradado",
    service: "Pagamentos",
    severity: "high",
  });

  assert.equal(opened.id, "inc-002");
  assert.equal(opened.serviceId, "svc-payments");
  assert.equal(opened.status, "open");
  assert.equal(opened.resolvedAt, null);
  assert.equal(opened.summary, null);
  assert.equal(opened.openedAt, NOW);
  assert.equal(opened.createdAt, NOW);
  assert.equal(opened.updatedAt, NOW);

  const resolved = await store.resolveIncident("inc-002");
  assert.equal(resolved.status, "resolved");
  assert.equal(resolved.resolvedAt, NOW);
  assert.equal(resolved.updatedAt, NOW);

  await assert.rejects(() => store.resolveIncident("inc-002"), {
    code: "INCIDENT_ALREADY_RESOLVED",
  });

  store.close();
});

test("sqlite store filters incidents and keeps all as the store default", async () => {
  const store = createStore();

  assert.equal((await store.listIncidents("open")).length, 1);
  assert.equal((await store.listIncidents("resolved")).length, 0);
  assert.equal((await store.listIncidents("all")).length, 1);
  assert.equal((await store.listIncidents()).length, 1);

  await store.openIncident({
    title: "Novo incidente",
    service: "Checkout",
    severity: "critical",
  });
  await store.resolveIncident("inc-001");

  assert.equal((await store.listIncidents("open")).length, 1);
  assert.equal((await store.listIncidents("resolved")).length, 1);
  assert.equal((await store.listIncidents("all")).length, 2);
  assert.equal((await store.listIncidents()).length, 2);

  store.close();
});

test("sqlite store rejects unknown services and incidents", async () => {
  const store = createStore();

  await assert.rejects(
    () =>
      store.openIncident({
        title: "Sem serviço",
        service: "svc-unknown",
        severity: "high",
      }),
    { code: "SERVICE_NOT_FOUND" },
  );
  await assert.rejects(() => store.resolveIncident("inc-404"), {
    code: "INCIDENT_NOT_FOUND",
  });

  store.close();
});

test("sqlite store returns independent objects", async () => {
  const store = createStore();
  const alerts = await store.listAlerts("firing");
  alerts[0]!.title = "alterado";

  const fresh = await store.listAlerts("firing");
  assert.notEqual(fresh[0]!.title, "alterado");

  store.close();
});

test("sqlite store persists incidents across file-backed instances", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ops-pilot-sqlite-"));
  const path = join(dir, "opspilot.db");

  try {
    const first = new SqliteOpsStore({
      path,
      idGenerator: () => "inc-002",
      now: () => NOW,
    });
    await first.openIncident({
      title: "Incidente persistido",
      service: "Checkout",
      severity: "high",
    });
    await first.resolveIncident("inc-001");
    first.close();

    const second = new SqliteOpsStore({ path, now: () => "2026-12-01T00:00:00.000Z" });
    const incidents = await second.listIncidents("all");

    assert.equal(incidents.length, 2);
    assert.equal(incidents.find((incident) => incident.id === "inc-001")?.status, "resolved");
    assert.equal(incidents.find((incident) => incident.id === "inc-002")?.status, "open");
    assert.equal(
      incidents.find((incident) => incident.id === "inc-001")?.resolvedAt,
      NOW,
    );
    second.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("sqlite memory stores are isolated from each other", async () => {
  const first = createStore();
  const second = new SqliteOpsStore({
    path: ":memory:",
    idGenerator: () => "inc-010",
  });

  await first.openIncident({
    title: "Somente no primeiro",
    service: "Checkout",
    severity: "high",
  });

  assert.equal((await first.listIncidents("all")).length, 2);
  assert.equal((await second.listIncidents("all")).length, 1);

  first.close();
  second.close();
});
