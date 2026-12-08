# Data Model: Servidor MCP do OpsPilot

**Feature**: `006-mcp-ops-server` | **Date**: 2026-12-07

## Overview

This feature adds no persisted entities and no database schema. It projects three existing operational capabilities over the MCP protocol, reusing the existing `OpsStore` port, the existing SQLite implementation and the existing zod input contracts. The "data model" is therefore split into:

1. **Tool contract entities** — descriptors exposed through `tools/list`.
2. **Input entities** — validated arguments accepted by each tool.
3. **Result entities** — the `{ok:true,...}` / `{ok:false,error}` envelope returned as text.
4. **Reused domain entities** — `Alert`, `Incident` and `Service`, already defined in `src/store/ops-store.ts`.

## Tool Contract Entities

### `OpsToolDescriptor`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | `"list_alerts" \| "open_incident" \| "resolve_incident"` | yes | Stable MCP tool name. |
| `description` | `string` | yes | Portuguese guidance copied from the existing agent tool: purpose, when to use, when not to use, return shape and expected errors. |
| `inputSchema` | `z.ZodObject<z.ZodRawShape>` | yes | Single source of truth for validation and for the JSON Schema shown by `tools/list`. |
| `inputShape` | `z.ZodRawShape` | derived | `inputSchema.shape`; passed to `registerTool` so field descriptions and constraints survive. |

**Identity / uniqueness**: `name` is unique across the server. The server exposes exactly three descriptors. `list_incidents`, `consultar_runbook` and `check_provider_status` MUST NOT be registered.

**Source**: `src/services/ops-tool-contracts.ts` (new module), consumed by `src/agents/tools.ts` and `src/mcp/ops-mcp-server.ts`.

## Input Entities

### `ListAlertsInput`

| Field | Type | Required | Validation |
|-------|------|----------|------------|
| `status` | `"firing" \| "resolved" \| "all"` | yes | Enum. No default; omission is rejected. |

### `OpenIncidentToolInput`

| Field | Type | Required | Validation |
|-------|------|----------|------------|
| `title` | `string` | yes | Trimmed; 1 to 200 characters. |
| `service` | `string` | yes | Trimmed; 1 to 120 characters; must resolve to an existing service by exact ID or exact name. |
| `severity` | `"low" \| "medium" \| "high" \| "critical"` | yes | Enum. |

### `ResolveIncidentToolInput`

| Field | Type | Required | Validation |
|-------|------|----------|------------|
| `id` | `string` | yes | Trimmed; at least 1 character; must identify an existing incident. |

**Boundary rule**: Validation happens before any `OpsStore` access. The MCP SDK validates the arguments against the shared zod object and returns an error tool result when they are invalid.

## Result Entities

### `OpsToolResult<T>`

```text
{ ok: true } & T
| { ok: false; error: { code: string; message: string } }
```

| Tool | Success payload |
|------|-----------------|
| `list_alerts` | `{ ok: true, alerts: Alert[] }` |
| `open_incident` | `{ ok: true, incident: Incident }` |
| `resolve_incident` | `{ ok: true, incident: Incident }` |

**Serialization**: `JSON.stringify(result)` is placed in `content[0].text`. `isError` is `true` exactly when `result.ok` is `false`. This preserves the same text envelope used by the existing agent tools.

**Error codes**:

| Code | Cause |
|------|-------|
| `SERVICE_NOT_FOUND` | `open_incident` received a service ID/name with no match. |
| `INCIDENT_NOT_FOUND` | `resolve_incident` received an unknown incident ID. |
| `INCIDENT_ALREADY_RESOLVED` | `resolve_incident` targeted an incident already in `resolved` state. |
| `PERSISTENCE_ERROR` | SQLite/storage failure. |
| `TOOL_EXECUTION_ERROR` | Unexpected error translated by `toErrorPayload`. |

## Reused Domain Entities

These are existing types from `src/store/ops-store.ts`; the feature must not redefine or alter them.

### `Service`

| Field | Type | Notes |
|-------|------|-------|
| `id` | `string` | Primary key (for example `svc-checkout`). |
| `name` | `string` | Unique display name (for example `Checkout`). |
| `criticality` | `"low" \| "medium" \| "high" \| "critical"` | Closed domain. |
| `createdAt` | ISO string | Persisted timestamp. |
| `updatedAt` | ISO string | Persisted timestamp. |

### `Alert`

| Field | Type | Notes |
|-------|------|-------|
| `id` | `string` | Primary key (for example `alert-001`). |
| `serviceId` | `string` | References `Service.id`. |
| `title` | `string` | Alert description. |
| `severity` | `"low" \| "medium" \| "high" \| "critical"` | Closed domain. |
| `status` | `"firing" \| "resolved"` | Closed domain. |
| `createdAt` | ISO string | Persisted timestamp. |
| `resolvedAt` | ISO string \| `null` | Non-null only when `status = resolved`. |

### `Incident`

| Field | Type | Notes |
|-------|------|-------|
| `id` | `string` | Primary key (for example `inc-001`). |
| `title` | `string` | Incident title. |
| `serviceId` | `string` | References `Service.id`. |
| `severity` | `"low" \| "medium" \| "high" \| "critical"` | Closed domain. |
| `status` | `"open" \| "resolved"` | Closed domain. |
| `openedAt` | ISO string | Opening timestamp. |
| `resolvedAt` | ISO string \| `null` | Non-null only when `status = resolved`. |
| `summary` | `string \| null` | Optional summary; `null` on creation in the current implementation. |
| `createdAt` | ISO string | Persisted timestamp. |
| `updatedAt` | ISO string | Persisted timestamp. |

## State Transitions

```text
Incident: [new] --open_incident--> open --resolve_incident--> resolved
                                   |
                                   +--resolve_incident--> INCIDENT_ALREADY_RESOLVED
```

| Transition | Trigger | Preconditions | Effects |
|------------|---------|---------------|---------|
| Create incident | `open_incident` | `title`, `service` and `severity` valid; service exists. | Inserts one incident with `status = open`, `resolvedAt = null`, `summary = null`. |
| Resolve incident | `resolve_incident` | Incident exists and is `open`. | Sets `status = resolved`, `resolvedAt` and `updatedAt` to the current timestamp. |

**Invalid transitions**:

- Unknown incident ID → `INCIDENT_NOT_FOUND`; no write.
- Already resolved incident → `INCIDENT_ALREADY_RESOLVED`; no write.
- Unknown service in `open_incident` → `SERVICE_NOT_FOUND`; no insert.

## Persistence and Concurrency

- **Storage**: same SQLite database as the HTTP/CLI runtime, resolved by `createSqliteOpsStore()` from `OPSPILOT_DB` (default `./data/opspilot.db`).
- **Schema changes**: none.
- **Queries**: none new; all access goes through the existing `OpsStore` methods.
- **Isolation**: each MCP process owns one `SqliteOpsStore`; `DatabaseSync` serializes access inside the process.
- **Concurrency**: multiple tool calls in flight share the same store. Responses are independent JSON-RPC messages; no mutable per-call state is stored at module scope.
- **Test isolation**: `SqliteOpsStore({ path: ":memory:" })` with deterministic `idGenerator`/`now` when assertions depend on IDs or timestamps.

## MCP Projection

| MCP surface | Source |
|-------------|--------|
| `serverInfo.name` | `"opspilot"` |
| `serverInfo.version` | package version (`0.1.0`) |
| `capabilities.tools` | enabled by `registerTool` |
| `tools/list[].name` | `OpsToolDescriptor.name` |
| `tools/list[].description` | `OpsToolDescriptor.description` |
| `tools/list[].inputSchema` | JSON Schema generated by the SDK from `OpsToolDescriptor.inputSchema` |
| `tools/call` result | `content: [{type:"text", text: JSON.stringify(OpsToolResult)}]` plus `isError` |
