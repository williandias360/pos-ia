import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { PersistenceError } from "../agents/errors.js";

export type RequestStatus = "completed" | "failed" | "in_progress";

export type TraceEventType =
  | "route"
  | "answer"
  | "thought"
  | "action"
  | "observation"
  | "plan"
  | "critique"
  | "fallback";

export interface TraceRequestRecord {
  id: string;
  createdAt: string;
  status: RequestStatus;
  metrics: unknown;
  requestIdHeader: string | null;
  requestIdBody: string | null;
}

export interface TraceEventRow {
  id: number;
  requestId: string;
  node: string;
  type: TraceEventType;
  payload: unknown | null;
  createdAt: string;
  sequence: number;
}

export interface TraceStatsRequestRow {
  id: string;
  createdAt: string;
  status: RequestStatus;
  metrics: unknown;
  route: string | null;
}

export interface SaveTraceRequestInput {
  id: string;
  status: RequestStatus;
  metrics: unknown;
  requestIdHeader: string | null;
  requestIdBody: string | null;
}

export interface SaveTraceEventInput {
  requestId: string;
  node: string;
  type: TraceEventType;
  payload: unknown | null;
  sequence: number;
}

const SCHEMA_STATEMENTS = `
  CREATE TABLE IF NOT EXISTS requests (
    id             TEXT PRIMARY KEY NOT NULL,
    created_at     TEXT NOT NULL,
    status         TEXT NOT NULL CHECK (status IN ('completed','failed','in_progress')),
    metrics        TEXT NOT NULL,
    request_id_header TEXT,
    request_id_body  TEXT
  );

  CREATE TABLE IF NOT EXISTS trace_events (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    request_id  TEXT NOT NULL REFERENCES requests(id),
    node        TEXT NOT NULL,
    type        TEXT NOT NULL CHECK (type IN ('route','answer','thought','action','observation','plan','critique','fallback')),
    payload     TEXT,
    created_at  TEXT NOT NULL,
    sequence    INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_trace_events_request_id ON trace_events(request_id);
  CREATE INDEX IF NOT EXISTS idx_trace_events_request_seq ON trace_events(request_id, sequence);
`;

interface RequestRow {
  id: string;
  created_at: string;
  status: RequestStatus;
  metrics: string;
  request_id_header: string | null;
  request_id_body: string | null;
}

interface TraceEventDbRow {
  id: number;
  request_id: string;
  node: string;
  type: TraceEventType;
  payload: string | null;
  created_at: string;
  sequence: number;
}

interface StatsRequestDbRow extends RequestRow {
  route_payload: string | null;
}

export interface SqliteTraceStoreOptions {
  path?: string;
  connection?: DatabaseSync;
  idGenerator?: () => string;
  now?: () => string;
}

export function resolveSqliteTracePath(path?: string): string {
  const raw = (path ?? process.env.OPSPILOT_DB ?? "").trim();
  const target = raw.length > 0 ? raw : "./data/opspilot.db";

  return target === ":memory:" ? target : resolve(target);
}

function toRequestRecord(row: RequestRow): TraceRequestRecord {
  return {
    id: row.id,
    createdAt: row.created_at,
    status: row.status,
    metrics: JSON.parse(row.metrics),
    requestIdHeader: row.request_id_header,
    requestIdBody: row.request_id_body,
  };
}

function toTraceEventRow(row: TraceEventDbRow): TraceEventRow {
  return {
    id: row.id,
    requestId: row.request_id,
    node: row.node,
    type: row.type,
    payload: row.payload ? JSON.parse(row.payload) : null,
    createdAt: row.created_at,
    sequence: row.sequence,
  };
}

function readRoute(payload: string | null): string | null {
  if (!payload) {
    return null;
  }

  try {
    const parsed = JSON.parse(payload) as unknown;

    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return null;
    }

    const route = (parsed as { route?: unknown }).route;

    return typeof route === "string" && route.trim().length > 0
      ? route.trim()
      : null;
  } catch {
    return null;
  }
}

function toStatsRequestRow(row: StatsRequestDbRow): TraceStatsRequestRow {
  return {
    id: row.id,
    createdAt: row.created_at,
    status: row.status,
    metrics: JSON.parse(row.metrics),
    route: readRoute(row.route_payload),
  };
}

export class SqliteTraceStore {
  private readonly db: DatabaseSync;
  private readonly idGenerator: () => string;
  private readonly now: () => string;

  constructor(options: SqliteTraceStoreOptions = {}) {
    const path = resolveSqliteTracePath(options.path);

    if (path !== ":memory:") {
      mkdirSync(dirname(path), { recursive: true });
    }

    this.db = options.connection ?? new DatabaseSync(path);
    this.idGenerator = options.idGenerator ?? (() => randomUUID());
    this.now = options.now ?? (() => new Date().toISOString());

    try {
      this.db.exec("PRAGMA foreign_keys = ON;");
      this.db.exec(SCHEMA_STATEMENTS);
    } catch (error) {
      throw this.persistenceError(error);
    }
  }

  close(): void {
    this.db.close();
  }

  saveRequest(input: SaveTraceRequestInput): void {
    return this.guard(() => {
      const timestamp = this.now();
      const statement = this.db.prepare(
        "INSERT INTO requests (id, created_at, status, metrics, request_id_header, request_id_body) VALUES (?, ?, ?, ?, ?, ?)",
      );

      statement.run(
        input.id,
        timestamp,
        input.status,
        JSON.stringify(input.metrics),
        input.requestIdHeader,
        input.requestIdBody,
      );
    });
  }

  saveTraceEvent(input: SaveTraceEventInput): number {
    return this.guard(() => {
      const timestamp = this.now();
      const statement = this.db.prepare(
        "INSERT INTO trace_events (request_id, node, type, payload, created_at, sequence) VALUES (?, ?, ?, ?, ?, ?)",
      );

      const result = statement.run(
        input.requestId,
        input.node,
        input.type,
        input.payload ? JSON.stringify(input.payload) : null,
        timestamp,
        input.sequence,
      );

      return Number(result.lastInsertRowid);
    });
  }

  getRequest(requestId: string): TraceRequestRecord | undefined {
    return this.guard(() => {
      const row = this.db
        .prepare(
          "SELECT id, created_at, status, metrics, request_id_header, request_id_body FROM requests WHERE id = ?",
        )
        .get(requestId) as RequestRow | undefined;

      return row ? toRequestRecord(row) : undefined;
    });
  }

  getTraceEvents(requestId: string): TraceEventRow[] {
    return this.guard(() => {
      const rows = (this.db
        .prepare(
          "SELECT id, request_id, node, type, payload, created_at, sequence FROM trace_events WHERE request_id = ? ORDER BY sequence ASC, id ASC",
        )
        .all(requestId) as unknown as TraceEventDbRow[]);

      return rows.map(toTraceEventRow);
    });
  }

  listRequests(): TraceRequestRecord[] {
    return this.guard(() => {
      const rows = (this.db
        .prepare(
          "SELECT id, created_at, status, metrics, request_id_header, request_id_body FROM requests ORDER BY created_at ASC",
        )
        .all() as unknown as RequestRow[]);

      return rows.map(toRequestRecord);
    });
  }

  listRequestStatsSince(sinceIso: string): TraceStatsRequestRow[] {
    return this.guard(() => {
      const rows = (this.db
        .prepare(
          `SELECT r.id, r.created_at, r.status, r.metrics, r.request_id_header, r.request_id_body,
                  (SELECT t.payload FROM trace_events t
                    WHERE t.request_id = r.id AND t.type = 'route'
                    ORDER BY t.sequence ASC, t.id ASC LIMIT 1) AS route_payload
             FROM requests r
            WHERE r.created_at >= ?
            ORDER BY r.created_at ASC`,
        )
        .all(sinceIso) as unknown as StatsRequestDbRow[]);

      return rows.map(toStatsRequestRow);
    });
  }

  private guard<T>(operation: () => T): T {
    try {
      return operation();
    } catch (error) {
      if (error instanceof PersistenceError) {
        throw error;
      }

      throw new PersistenceError("Falha ao acessar o banco de dados de rastreio.", { cause: error });
    }
  }

  private persistenceError(error: unknown): PersistenceError {
    if (error instanceof PersistenceError) {
      return error;
    }

    return new PersistenceError("Falha ao acessar o banco de dados de rastreio.", { cause: error });
  }
}

export function createSqliteTraceStore(
  env: NodeJS.ProcessEnv = process.env,
): SqliteTraceStore {
  return new SqliteTraceStore({ path: env.OPSPILOT_DB });
}
