import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { SqliteOpsStore } from "../store/sqlite-ops-store.js";

const TS = "2026-11-30T12:00:00.000Z";

function createDatabase(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  new SqliteOpsStore({ connection: db, seed: false });

  db.prepare(
    "INSERT INTO services (id, name, criticality, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
  ).run("svc-x", "Serviço X", "high", TS, TS);

  return db;
}

test("sqlite CHECK rejects invalid service criticality", () => {
  const db = createDatabase();

  assert.throws(
    () =>
      db
        .prepare(
          "INSERT INTO services (id, name, criticality, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
        )
        .run("svc-bad", "Serviço ruim", "urgent", TS, TS),
    /CHECK constraint failed/,
  );

  db.close();
});

test("sqlite CHECK rejects invalid incident severity and status", () => {
  const db = createDatabase();
  const insert =
    "INSERT INTO incidents (id, title, service_id, severity, status, opened_at, resolved_at, summary, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)";

  assert.throws(
    () =>
      db
        .prepare(insert)
        .run("inc-bad-sev", "x", "svc-x", "sev2", "open", TS, null, null, TS, TS),
    /CHECK constraint failed/,
  );

  assert.throws(
    () =>
      db
        .prepare(insert)
        .run("inc-bad-status", "x", "svc-x", "high", "mitigated", TS, null, null, TS, TS),
    /CHECK constraint failed/,
  );

  db.close();
});

test("sqlite CHECK enforces status and resolved_at consistency", () => {
  const db = createDatabase();
  const insert =
    "INSERT INTO incidents (id, title, service_id, severity, status, opened_at, resolved_at, summary, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)";

  assert.throws(
    () =>
      db
        .prepare(insert)
        .run("inc-resolved-without-date", "x", "svc-x", "high", "resolved", TS, null, null, TS, TS),
    /CHECK constraint failed/,
  );

  assert.throws(
    () =>
      db
        .prepare(insert)
        .run("inc-open-with-date", "x", "svc-x", "high", "open", TS, TS, null, TS, TS),
    /CHECK constraint failed/,
  );

  db.close();
});

test("sqlite CHECK enforces alert status and resolved_at consistency", () => {
  const db = createDatabase();
  const insert =
    "INSERT INTO alerts (id, service_id, title, severity, status, created_at, resolved_at) VALUES (?, ?, ?, ?, ?, ?, ?)";

  assert.throws(
    () =>
      db
        .prepare(insert)
        .run("alert-bad-sev", "svc-x", "x", "urgent", "firing", TS, null),
    /CHECK constraint failed/,
  );

  assert.throws(
    () =>
      db.prepare(insert).run("alert-firing-date", "svc-x", "x", "high", "firing", TS, TS),
    /CHECK constraint failed/,
  );

  assert.throws(
    () =>
      db.prepare(insert).run("alert-resolved-null", "svc-x", "x", "high", "resolved", TS, null),
    /CHECK constraint failed/,
  );

  db.close();
});

test("sqlite foreign keys reject orphan alerts, incidents and runbooks", () => {
  const db = createDatabase();

  assert.throws(
    () =>
      db
        .prepare(
          "INSERT INTO alerts (id, service_id, title, severity, status, created_at, resolved_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .run("alert-orphan", "svc-missing", "x", "high", "firing", TS, null),
    /FOREIGN KEY constraint failed/,
  );

  assert.throws(
    () =>
      db
        .prepare(
          "INSERT INTO incidents (id, title, service_id, severity, status, opened_at, resolved_at, summary, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .run("inc-orphan", "x", "svc-missing", "high", "open", TS, null, null, TS, TS),
    /FOREIGN KEY constraint failed/,
  );

  assert.throws(
    () =>
      db
        .prepare(
          "INSERT INTO runbooks (id, service_id, title, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .run("rb-orphan", "svc-missing", "x", "y", TS, TS),
    /FOREIGN KEY constraint failed/,
  );

  db.close();
});

test("sqlite accepts valid rows with nullable summary", () => {
  const db = createDatabase();
  const insert =
    "INSERT INTO incidents (id, title, service_id, severity, status, opened_at, resolved_at, summary, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)";

  db.prepare(insert).run("inc-valid", "x", "svc-x", "high", "open", TS, null, null, TS, TS);
  db.prepare(insert).run(
    "inc-valid-resolved",
    "x",
    "svc-x",
    "high",
    "resolved",
    TS,
    TS,
    "Resumo pós-incidente",
    TS,
    TS,
  );

  const rows = db.prepare("SELECT summary FROM incidents ORDER BY id").all() as Array<{
    summary: string | null;
  }>;

  assert.equal(rows[0]?.summary, null);
  assert.equal(rows[1]?.summary, "Resumo pós-incidente");

  db.close();
});
