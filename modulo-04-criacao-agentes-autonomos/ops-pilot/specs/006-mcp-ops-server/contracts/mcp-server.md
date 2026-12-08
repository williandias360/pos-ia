# Contract: Servidor MCP `opspilot`

**Feature**: `006-mcp-ops-server` | **Date**: 2026-12-07

## Transport and Identity

| Item | Value |
|------|-------|
| Protocol | Model Context Protocol (MCP), JSON-RPC over stdio |
| Transport | `stdio` (stdin for requests, stdout for protocol messages) |
| Server name | `opspilot` |
| Server version | `0.1.0` (from `package.json`) |
| Process entrypoint | `src/mcp/server.ts` |
| npm command | `npm run mcp` → `node --env-file-if-exists=.env --import tsx src/mcp/server.ts` |
| Authentication | None; local process started by the MCP client |
| Storage | Existing `OpsStore` backed by SQLite (`OPSPILOT_DB`, default `./data/opspilot.db`) |

## Channel Rules

- **stdout**: MCP protocol messages only. No logs, banners, warnings, usage text or `console.log`.
- **stderr**: the only destination for diagnostics, startup failures and operational warnings.
- **Startup failure**: write a single diagnostic line to stderr, set a non-zero exit code and do not write to stdout.
- **Normal shutdown**: close the store when the transport closes and on `SIGINT`/`SIGTERM`.
- **Secrets**: the process never prints environment variable values; `.env` is loaded only by the npm script at runtime.

## Shared Source of Truth

The MCP server and the existing agent tools consume the same definitions:

| Concern | Shared module |
|---------|---------------|
| Tool names, descriptions and zod input schemas | `src/services/ops-tool-contracts.ts` |
| Operations, error translation and result envelope | `src/services/ops-tool-service.ts` |
| Store port and domain entities | `src/store/ops-store.ts` |

No schema, description or operation may be redefined inside `src/mcp/**`.

## `tools/list` Contract

The server exposes **exactly three** tools, in this set (order is not significant):

| Name | Purpose |
|------|---------|
| `list_alerts` | List monitoring alerts filtered by status. |
| `open_incident` | Open a new operational incident for an existing service. |
| `resolve_incident` | Resolve an existing open incident. |

The response MUST NOT contain `list_incidents`, `consultar_runbook` or `check_provider_status`.

### `list_alerts`

**Input schema**

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `status` | string enum | yes | `firing`, `resolved`, `all` |

```json
{
  "name": "list_alerts",
  "description": "Portuguese description shared with the existing agent tool...",
  "inputSchema": {
    "type": "object",
    "properties": {
      "status": {
        "type": "string",
        "enum": ["firing", "resolved", "all"],
        "description": "Filtra alertas por estado: firing, resolved ou all. Obrigatório."
      }
    },
    "required": ["status"]
  }
}
```

**Success result** (`isError: false`):

```json
{
  "content": [
    {
      "type": "text",
      "text": "{\"ok\":true,\"alerts\":[{\"id\":\"alert-001\",\"serviceId\":\"svc-checkout\",\"title\":\"Taxa de erro 5xx acima de 5%\",\"severity\":\"critical\",\"status\":\"firing\",\"createdAt\":\"2026-11-23T09:00:00.000Z\",\"resolvedAt\":null}]}"
    }
  ]
}
```

**Error result** (`isError: true`):

```json
{
  "content": [
    {
      "type": "text",
      "text": "{\"ok\":false,\"error\":{\"code\":\"PERSISTENCE_ERROR\",\"message\":\"...\"}}"
    }
  ],
  "isError": true
}
```

### `open_incident`

**Input schema**

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `title` | string | yes | Trimmed, 1–200 characters |
| `service` | string | yes | Trimmed, 1–120 characters; exact service ID or exact name |
| `severity` | string enum | yes | `low`, `medium`, `high`, `critical` |

```json
{
  "name": "open_incident",
  "description": "Portuguese description shared with the existing agent tool...",
  "inputSchema": {
    "type": "object",
    "properties": {
      "title": {
        "type": "string",
        "minLength": 1,
        "maxLength": 200,
        "description": "Título curto do incidente, entre 1 e 200 caracteres."
      },
      "service": {
        "type": "string",
        "minLength": 1,
        "maxLength": 120,
        "description": "ID exato (ex.: svc-checkout) ou nome exato (ex.: Checkout) do serviço."
      },
      "severity": {
        "type": "string",
        "enum": ["low", "medium", "high", "critical"],
        "description": "Severidade do incidente: low, medium, high ou critical."
      }
    },
    "required": ["title", "service", "severity"]
  }
}
```

**Success result**: `{"ok":true,"incident":{...}}` with the created `Incident`.

**Domain errors**: `SERVICE_NOT_FOUND`, `INVALID_INCIDENT_INPUT`, `PERSISTENCE_ERROR`, `TOOL_EXECUTION_ERROR` returned as `{"ok":false,"error":{...}}` with `isError: true`.

### `resolve_incident`

**Input schema**

| Field | Type | Required | Constraints |
|-------|------|----------|-------------|
| `id` | string | yes | Trimmed, at least 1 character; incident ID such as `inc-001` |

```json
{
  "name": "resolve_incident",
  "description": "Portuguese description shared with the existing agent tool...",
  "inputSchema": {
    "type": "object",
    "properties": {
      "id": {
        "type": "string",
        "minLength": 1,
        "description": "ID do incidente aberto a resolver (ex.: inc-001)."
      }
    },
    "required": ["id"]
  }
}
```

**Success result**: `{"ok":true,"incident":{...}}` with the resolved `Incident`.

**Domain errors**: `INCIDENT_NOT_FOUND`, `INCIDENT_ALREADY_RESOLVED`, `PERSISTENCE_ERROR`, `TOOL_EXECUTION_ERROR` returned as `{"ok":false,"error":{...}}` with `isError: true`.

## Error Semantics

| Scenario | Surface behavior |
|----------|------------------|
| Invalid input (missing field, wrong enum, too long, empty) | SDK rejects before the handler; tool result with `isError: true` describing invalid arguments. No store access. |
| Unknown tool name | JSON-RPC error response for `tools/call`; server remains alive and continues serving. |
| Domain error | Handler returns `isError: true` with the stable `{ok:false,error:{code,message}}` text. |
| Unexpected error | `toErrorPayload` translates it to `TOOL_EXECUTION_ERROR`; server remains alive. |
| Store unavailable at startup | Diagnostic on stderr, non-zero exit, no stdout output. |
| Client closes the connection | Transport closes, store closes, process ends cleanly. |

## Behavioral Parity

For the same store state and the same arguments:

1. `list_alerts` returns the same alert set and order as `opsStore.listAlerts(status)` and the existing agent tool.
2. `open_incident` creates the same incident fields as the existing agent tool.
3. `resolve_incident` produces the same resolved incident fields as the existing agent tool.
4. Domain error codes and messages are identical to the existing agent tools because both use `toErrorPayload`.
5. `tools/list` descriptions are identical to the existing agent tool descriptions because both read the same constants.

## Non-Goals of the Contract

- No MCP resources, prompts, sampling, elicitation or tasks.
- No transport other than stdio.
- No authentication, authorization, rate limiting or multi-tenant sessions.
- No new persistence, caching or history.
