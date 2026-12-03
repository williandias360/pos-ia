import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { DatabaseConfigError, SeedGuardError } from "../agents/errors.js";
import {
  assertSeedAllowed,
  runSeed,
  seedJsonFile,
  summarizeSeedData,
} from "../services/seed-service.js";
import { buildSeedData } from "../store/fixtures.js";
import { InMemoryOpsStore } from "../store/in-memory.js";
import { loadSeedFile } from "../store/seed-file.js";

function withTempDir(run: (filePath: string) => void | Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "ops-pilot-seed-"));
  const filePath = join(dir, "ops-store.json");

  return Promise.resolve(run(filePath)).finally(() => {
    rmSync(dir, { recursive: true, force: true });
  });
}

test("summarizeSeedData reports the mandated seed counts", () => {
  const summary = summarizeSeedData(buildSeedData());

  assert.deepEqual(summary, {
    services: 5,
    alerts: 6,
    firing: 3,
    resolved: 3,
    incidents: 1,
    openIncidents: 1,
    resolvedIncidents: 0,
  });
});

test("seed fixtures keep consistent statuses and service references", () => {
  const data = buildSeedData();
  const serviceIds = new Set(data.services.map((service) => service.id));

  for (const alert of data.alerts) {
    assert.ok(serviceIds.has(alert.serviceId), `alerta ${alert.id} referencia serviço existente`);
    if (alert.status === "resolved") {
      assert.notEqual(alert.resolvedAt, null, `alerta ${alert.id} resolved tem resolvedAt`);
    } else {
      assert.equal(alert.resolvedAt, null, `alerta ${alert.id} firing não tem resolvedAt`);
    }
  }

  for (const incident of data.incidents) {
    assert.ok(serviceIds.has(incident.serviceId), `incidente ${incident.id} referencia serviço`);
    if (incident.status === "open") {
      assert.equal(incident.resolvedAt, null, `incidente ${incident.id} aberto não tem resolvedAt`);
    }
  }

  assert.ok(data.incidents.some((incident) => incident.id === "inc-001"));
});

test("seedJsonFile writes the deterministic seed database", async () => {
  await withTempDir((filePath) => {
    const summary = seedJsonFile({ filePath });

    assert.deepEqual(summary, summarizeSeedData(buildSeedData()));
    assert.deepEqual(loadSeedFile(filePath), buildSeedData());
  });
});

test("file-backed in-memory store persists new and resolved incidents", async () => {
  await withTempDir(async (filePath) => {
    seedJsonFile({ filePath });

    const store = new InMemoryOpsStore({
      filePath,
      idGenerator: () => "inc-002",
      now: () => "2026-11-30T12:00:00.000Z",
    });

    await store.openIncident({
      title: "Novo incidente",
      service: "Checkout",
      severity: "high",
    });
    await store.resolveIncident("inc-001");

    const reloaded = new InMemoryOpsStore({ filePath });
    const incidents = await reloaded.listIncidents();

    assert.ok(incidents.some((incident) => incident.id === "inc-002" && incident.status === "open"));
    assert.equal(incidents.find((incident) => incident.id === "inc-001")?.status, "resolved");
  });
});

test("assertSeedAllowed requires DATABASE_URL for the Postgres path", () => {
  assert.throws(() => assertSeedAllowed({ env: {}, databaseUrl: "" }), DatabaseConfigError);
  assert.throws(() => assertSeedAllowed({ env: {}, databaseUrl: "   " }), DatabaseConfigError);
});

test("assertSeedAllowed refuses production unless forced", () => {
  const env = { NODE_ENV: "production" };
  const databaseUrl = "postgres://user:pass@localhost:5432/ops_pilot";

  assert.throws(() => assertSeedAllowed({ env, databaseUrl }), SeedGuardError);
  assert.doesNotThrow(() => assertSeedAllowed({ env, databaseUrl, force: true }));
});

test("runSeed validates configuration before touching the database", async () => {
  await assert.rejects(() => runSeed({ env: {}, databaseUrl: "" }), DatabaseConfigError);
  await assert.rejects(
    () =>
      runSeed({
        env: { NODE_ENV: "production" },
        databaseUrl: "postgres://user:pass@localhost:5432/ops_pilot",
        force: false,
      }),
    SeedGuardError,
  );
});
