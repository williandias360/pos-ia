import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  DomainError,
  IncidentAlreadyResolvedError,
  IncidentNotFoundError,
  PersistenceError,
  ServiceNotFoundError,
} from "../agents/errors.js";
import { buildSeedData, type SeedData } from "./fixtures.js";
import type {
  Alert,
  AlertFilter,
  Criticality,
  Incident,
  IncidentFilter,
  OpsStore,
  OpenIncidentInput,
  Runbook,
  Service,
} from "./ops-store.js";

export const DEFAULT_SQLITE_PATH = "./data/opspilot.db";

const SCHEMA_STATEMENTS = `
  CREATE TABLE IF NOT EXISTS services (
    id          TEXT PRIMARY KEY NOT NULL,
    name        TEXT NOT NULL UNIQUE,
    criticality TEXT NOT NULL CHECK (criticality IN ('low','medium','high','critical')),
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS alerts (
    id          TEXT PRIMARY KEY NOT NULL,
    service_id  TEXT NOT NULL REFERENCES services(id),
    title       TEXT NOT NULL,
    severity    TEXT NOT NULL CHECK (severity IN ('low','medium','high','critical')),
    status      TEXT NOT NULL CHECK (status IN ('firing','resolved')),
    created_at  TEXT NOT NULL,
    resolved_at TEXT,
    CHECK (
      (status = 'resolved' AND resolved_at IS NOT NULL) OR
      (status = 'firing'   AND resolved_at IS NULL)
    )
  );

  CREATE TABLE IF NOT EXISTS incidents (
    id          TEXT PRIMARY KEY NOT NULL,
    title       TEXT NOT NULL,
    service_id  TEXT NOT NULL REFERENCES services(id),
    severity    TEXT NOT NULL CHECK (severity IN ('low','medium','high','critical')),
    status      TEXT NOT NULL CHECK (status IN ('open','resolved')),
    opened_at   TEXT NOT NULL,
    resolved_at TEXT,
    summary     TEXT,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL,
    CHECK (
      (status = 'resolved' AND resolved_at IS NOT NULL) OR
      (status = 'open'     AND resolved_at IS NULL)
    )
  );

  CREATE TABLE IF NOT EXISTS runbooks (
    id         TEXT PRIMARY KEY NOT NULL,
    service_id TEXT NOT NULL UNIQUE REFERENCES services(id),
    title      TEXT NOT NULL,
    content    TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_alerts_status       ON alerts(status);
  CREATE INDEX IF NOT EXISTS idx_alerts_service      ON alerts(service_id);
  CREATE INDEX IF NOT EXISTS idx_incidents_status    ON incidents(status);
  CREATE INDEX IF NOT EXISTS idx_incidents_service   ON incidents(service_id);
  CREATE INDEX IF NOT EXISTS idx_incidents_opened_at ON incidents(opened_at);
`;

interface ServiceRow {
  id: string;
  name: string;
  criticality: Criticality;
  created_at: string;
  updated_at: string;
}

interface AlertRow {
  id: string;
  service_id: string;
  title: string;
  severity: Criticality;
  status: Alert["status"];
  created_at: string;
  resolved_at: string | null;
}

interface IncidentRow {
  id: string;
  title: string;
  service_id: string;
  severity: Criticality;
  status: Incident["status"];
  opened_at: string;
  resolved_at: string | null;
  summary: string | null;
  created_at: string;
  updated_at: string;
}

interface RunbookRow {
  id: string;
  service_id: string;
  title: string;
  content: string;
  created_at: string;
  updated_at: string;
}

export interface SqliteOpsStoreOptions {
  path?: string;
  connection?: DatabaseSync;
  seed?: SeedData | false;
  idGenerator?: () => string;
  now?: () => string;
}

export function resolveSqlitePath(path?: string): string {
  const raw = (path ?? process.env.OPSPILOT_DB ?? "").trim();
  const target = raw.length > 0 ? raw : DEFAULT_SQLITE_PATH;

  return target === ":memory:" ? target : resolve(target);
}

function toService(row: ServiceRow): Service {
  return {
    id: row.id,
    name: row.name,
    criticality: row.criticality,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toAlert(row: AlertRow): Alert {
  return {
    id: row.id,
    serviceId: row.service_id,
    title: row.title,
    severity: row.severity,
    status: row.status,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
  };
}

function toIncident(row: IncidentRow): Incident {
  return {
    id: row.id,
    title: row.title,
    serviceId: row.service_id,
    severity: row.severity,
    status: row.status,
    openedAt: row.opened_at,
    resolvedAt: row.resolved_at,
    summary: row.summary,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toRunbook(row: RunbookRow): Runbook {
  return {
    id: row.id,
    serviceId: row.service_id,
    title: row.title,
    content: row.content,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class SqliteOpsStore implements OpsStore {
  private readonly db: DatabaseSync;
  private readonly idGenerator: () => string;
  private readonly now: () => string;
  private readonly seedData: SeedData | false;

  constructor(options: SqliteOpsStoreOptions = {}) {
    const path = resolveSqlitePath(options.path);

    if (path !== ":memory:") {
      mkdirSync(dirname(path), { recursive: true });
    }

    this.db = options.connection ?? new DatabaseSync(path);
    this.idGenerator = options.idGenerator ?? (() => randomUUID());
    this.now = options.now ?? (() => new Date().toISOString());
    this.seedData = options.seed ?? buildSeedData();

    try {
      this.db.exec("PRAGMA foreign_keys = ON;");
      this.db.exec(SCHEMA_STATEMENTS);
      this.seedIfEmpty();
    } catch (error) {
      throw this.persistenceError(error);
    }
  }

  close(): void {
    this.db.close();
  }

  async listAlerts(filter: AlertFilter = "all"): Promise<Alert[]> {
    return this.guard(() => {
      const statement =
        filter === "all"
          ? this.db.prepare(
              "SELECT id, service_id, title, severity, status, created_at, resolved_at FROM alerts ORDER BY created_at ASC",
            )
          : this.db.prepare(
              "SELECT id, service_id, title, severity, status, created_at, resolved_at FROM alerts WHERE status = ? ORDER BY created_at ASC",
            );
      const rows =
        filter === "all"
          ? (statement.all() as unknown as AlertRow[])
          : (statement.all(filter) as unknown as AlertRow[]);

      return rows.map(toAlert);
    });
  }

  async getService(idOrName: string): Promise<Service | undefined> {
    return this.guard(() => {
      const row = this.db
        .prepare(
          "SELECT id, name, criticality, created_at, updated_at FROM services WHERE id = ? OR name = ? LIMIT 1",
        )
        .get(idOrName, idOrName) as ServiceRow | undefined;

      return row ? toService(row) : undefined;
    });
  }

  async openIncident(input: OpenIncidentInput): Promise<Incident> {
    return this.guard(() => {
      const service = this.getServiceSync(input.service);

      if (!service) {
        throw new ServiceNotFoundError(input.service);
      }

      const timestamp = this.now();
      const incident: Incident = {
        id: this.idGenerator(),
        title: input.title,
        serviceId: service.id,
        severity: input.severity,
        status: "open",
        openedAt: timestamp,
        resolvedAt: null,
        summary: null,
        createdAt: timestamp,
        updatedAt: timestamp,
      };

      this.db
        .prepare(
          `INSERT INTO incidents
            (id, title, service_id, severity, status, opened_at, resolved_at, summary, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          incident.id,
          incident.title,
          incident.serviceId,
          incident.severity,
          incident.status,
          incident.openedAt,
          incident.resolvedAt,
          incident.summary,
          incident.createdAt,
          incident.updatedAt,
        );

      return incident;
    });
  }

  async resolveIncident(id: string): Promise<Incident> {
    return this.guard(() => {
      const row = this.db
        .prepare(
          "SELECT id, title, service_id, severity, status, opened_at, resolved_at, summary, created_at, updated_at FROM incidents WHERE id = ?",
        )
        .get(id) as IncidentRow | undefined;

      if (!row) {
        throw new IncidentNotFoundError(id);
      }

      if (row.status === "resolved") {
        throw new IncidentAlreadyResolvedError(id);
      }

      const timestamp = this.now();
      this.db
        .prepare(
          "UPDATE incidents SET status = 'resolved', resolved_at = ?, updated_at = ? WHERE id = ?",
        )
        .run(timestamp, timestamp, id);

      return toIncident({
        ...row,
        status: "resolved",
        resolved_at: timestamp,
        updated_at: timestamp,
      });
    });
  }

  async listIncidents(filter: IncidentFilter = "all"): Promise<Incident[]> {
    return this.guard(() => {
      const statement =
        filter === "all"
          ? this.db.prepare(
              "SELECT id, title, service_id, severity, status, opened_at, resolved_at, summary, created_at, updated_at FROM incidents ORDER BY opened_at ASC",
            )
          : this.db.prepare(
              "SELECT id, title, service_id, severity, status, opened_at, resolved_at, summary, created_at, updated_at FROM incidents WHERE status = ? ORDER BY opened_at ASC",
            );
      const rows =
        filter === "all"
          ? (statement.all() as unknown as IncidentRow[])
          : (statement.all(filter) as unknown as IncidentRow[]);

      return rows.map(toIncident);
    });
  }

  async getRunbook(service: string): Promise<Runbook | undefined> {
    return this.guard(() => {
      const row = this.db
        .prepare(
          `SELECT r.id, r.service_id, r.title, r.content, r.created_at, r.updated_at
           FROM runbooks r
           JOIN services s ON s.id = r.service_id
           WHERE s.id = ? OR s.name = ?
           LIMIT 1`,
        )
        .get(service, service) as RunbookRow | undefined;

      return row ? toRunbook(row) : undefined;
    });
  }

  private getServiceSync(idOrName: string): Service | undefined {
    const row = this.db
      .prepare(
        "SELECT id, name, criticality, created_at, updated_at FROM services WHERE id = ? OR name = ? LIMIT 1",
      )
      .get(idOrName, idOrName) as ServiceRow | undefined;

    return row ? toService(row) : undefined;
  }

  private seedIfEmpty(): void {
    if (this.seedData === false) {
      return;
    }

    const row = this.db
      .prepare("SELECT COUNT(*) AS count FROM services")
      .get() as { count?: number } | undefined;

    if (Number(row?.count ?? 0) > 0) {
      return;
    }

    const data = this.seedData;
    this.db.exec("BEGIN IMMEDIATE");

    try {
      const insertService = this.db.prepare(
        "INSERT INTO services (id, name, criticality, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
      );
      const insertAlert = this.db.prepare(
        "INSERT INTO alerts (id, service_id, title, severity, status, created_at, resolved_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      );
      const insertIncident = this.db.prepare(
        "INSERT INTO incidents (id, title, service_id, severity, status, opened_at, resolved_at, summary, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      );
      const insertRunbook = this.db.prepare(
        "INSERT INTO runbooks (id, service_id, title, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      );

      for (const service of data.services) {
        insertService.run(
          service.id,
          service.name,
          service.criticality,
          service.createdAt,
          service.updatedAt,
        );
      }

      for (const alert of data.alerts) {
        insertAlert.run(
          alert.id,
          alert.serviceId,
          alert.title,
          alert.severity,
          alert.status,
          alert.createdAt,
          alert.resolvedAt,
        );
      }

      for (const incident of data.incidents) {
        insertIncident.run(
          incident.id,
          incident.title,
          incident.serviceId,
          incident.severity,
          incident.status,
          incident.openedAt,
          incident.resolvedAt,
          incident.summary,
          incident.createdAt,
          incident.updatedAt,
        );
      }

      for (const runbook of data.runbooks) {
        insertRunbook.run(
          runbook.id,
          runbook.serviceId,
          runbook.title,
          runbook.content,
          runbook.createdAt,
          runbook.updatedAt,
        );
      }

      this.db.exec("COMMIT");
    } catch (error) {
      try {
        this.db.exec("ROLLBACK");
      } catch {
        // Preserve the original failure.
      }
      throw error;
    }
  }

  private guard<T>(operation: () => T): T {
    try {
      return operation();
    } catch (error) {
      if (error instanceof DomainError) {
        throw error;
      }

      throw this.persistenceError(error);
    }
  }

  private persistenceError(error: unknown): PersistenceError {
    if (error instanceof PersistenceError) {
      return error;
    }

    return new PersistenceError("Falha ao acessar o banco de dados.", {
      cause: error,
    });
  }
}
