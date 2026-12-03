# Contract: Agent Tools

**Feature**: `001-reasoning-strategies`
**Type**: Tool contract (LangChain tools backed by `OpsStore`)

## Purpose

Define the three mock domain tools exposed to the reasoning strategies. Every tool validates input at the boundary, returns a serializable result and converts expected failures into a structured error that the agent can observe.

## Tool Names

The names are exact and snake_case:

1. `list_alerts`
2. `open_incident`
3. `resolve_incident`

## Schemas

```ts
import { z } from "zod";

export const alertStatusSchema = z.enum(["firing", "resolved"]);
export const severitySchema = z.enum(["low", "medium", "high", "critical"]);

export const listAlertsInputSchema = z.object({
  status: alertStatusSchema.describe("Filtra alertas por estado."),
});

export const openIncidentInputSchema = z.object({
  title: z.string().trim().min(1).max(200).describe("Título do incidente."),
  service: z.string().trim().min(1).max(120).describe("ID ou nome exato do serviço."),
  severity: severitySchema.describe("Severidade do incidente."),
});

export const resolveIncidentInputSchema = z.object({
  id: z.string().trim().min(1).describe("ID do incidente a resolver."),
});
```

## Results

Tools return JSON-serializable objects. The LangChain tool adapter serializes the result to a string for the model and keeps the structured object for trace formatting.

### `list_alerts`

Input:

```json
{ "status": "firing" }
```

Success:

```json
{
  "ok": true,
  "alerts": [
    {
      "id": "alert-001",
      "serviceId": "svc-checkout",
      "title": "Taxa de erro 5xx acima de 5%",
      "severity": "critical",
      "status": "firing",
      "createdAt": "2026-11-23T09:00:00.000Z",
      "resolvedAt": null
    }
  ]
}
```

Failure:

```json
{
  "ok": false,
  "error": { "code": "INVALID_ALERT_STATUS", "message": "Status deve ser firing ou resolved." }
}
```

### `open_incident`

Input:

```json
{
  "title": "Checkout degradado",
  "service": "svc-checkout",
  "severity": "critical"
}
```

Success:

```json
{
  "ok": true,
  "incident": {
    "id": "inc-002",
    "title": "Checkout degradado",
    "serviceId": "svc-checkout",
    "severity": "critical",
    "status": "open",
    "openedAt": "2026-11-30T12:00:00.000Z",
    "resolvedAt": null
  }
}
```

Failure:

```json
{
  "ok": false,
  "error": { "code": "SERVICE_NOT_FOUND", "message": "Serviço 'svc-unknown' não encontrado." }
}
```

### `resolve_incident`

Input:

```json
{ "id": "inc-001" }
```

Success:

```json
{
  "ok": true,
  "incident": {
    "id": "inc-001",
    "title": "Checkout degradado",
    "serviceId": "svc-checkout",
    "severity": "critical",
    "status": "resolved",
    "openedAt": "2026-11-23T09:15:00.000Z",
    "resolvedAt": "2026-11-30T12:05:00.000Z"
  }
}
```

Failure:

```json
{
  "ok": false,
  "error": { "code": "INCIDENT_ALREADY_RESOLVED", "message": "Incidente 'inc-001' já está resolvido." }
}
```

## Error Codes

| Code | Trigger | Tool |
|------|---------|------|
| `INVALID_ALERT_STATUS` | `status` not `firing`/`resolved` | `list_alerts` |
| `INVALID_INCIDENT_INPUT` | Empty title/service or invalid severity | `open_incident` |
| `SERVICE_NOT_FOUND` | Service ID/name does not exist | `open_incident` |
| `INCIDENT_NOT_FOUND` | Incident ID does not exist | `resolve_incident` |
| `INCIDENT_ALREADY_RESOLVED` | Incident is already resolved | `resolve_incident` |
| `TOOL_EXECUTION_ERROR` | Unexpected store failure | any |

## Trace Mapping

| Tool event | Trace event |
|------------|-------------|
| Model requests a tool | `{ type: "action", tool, args }` |
| Tool returns success | `{ type: "observation", tool, content: JSON.stringify(result) }` |
| Tool returns domain error | `{ type: "observation", tool, content: JSON.stringify(errorResult) }` |

## Guarantees

- Inputs are validated by zod before touching the store.
- Tool names and argument keys are stable; strategies and tests may rely on them.
- The store is injected; tools never import a concrete database or global singleton.
- `open_incident` accepts either the service ID or the exact service name.
- `resolve_incident` is idempotent only in the sense of returning a domain error for an already-resolved incident; it never silently succeeds twice.
