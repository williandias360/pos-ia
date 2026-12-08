# Contract: Agent Tools

**Feature**: `004-sqlite-ops-store` | **Type**: LangChain tools backed by `OpsStore`

## Purpose

Definir as ferramentas expostas ao modelo, seus schemas zod, o formato de resultado e as seis regras de descrição. As tools nunca importam o SQLite: recebem um `OpsStore` injetado.

## Tool Names

| Tool | Estado |
|------|--------|
| `list_alerts` | existente, descrição revisada |
| `open_incident` | existente, dívida de descrição corrigida |
| `resolve_incident` | existente, descrição revisada |
| `list_incidents` | **nova** |
| `consultar_runbook` | **nova** |

## Schemas

```ts
export const alertStatusFilterSchema = z.enum(["firing", "resolved", "all"]);
export const incidentStatusFilterSchema = z.enum(["open", "resolved", "all"]);
export const severitySchema = z.enum(["low", "medium", "high", "critical"]);

export const listAlertsInputSchema = z.object({
  status: alertStatusFilterSchema.describe(
    "Filtra alertas por estado: firing, resolved ou all. Obrigatório.",
  ),
});

export const listIncidentsInputSchema = z.object({
  status: incidentStatusFilterSchema
    .default("open")
    .describe("Filtra incidentes por estado: open, resolved ou all. Default: open."),
});

export const openIncidentInputSchema = z.object({
  title: z.string().trim().min(1).max(200)
    .describe("Título curto do incidente, 1..200 caracteres."),
  service: z.string().trim().min(1).max(120)
    .describe("ID exato (ex.: svc-checkout) ou nome exato (ex.: Checkout) do serviço."),
  severity: severitySchema
    .describe("Severidade: low, medium, high ou critical. Use high/critical para impacto em produção."),
});

export const resolveIncidentInputSchema = z.object({
  id: z.string().trim().min(1)
    .describe("ID do incidente aberto a resolver (ex.: inc-001)."),
});

export const consultarRunbookInputSchema = z.object({
  service: z.string().trim().min(1).max(120)
    .describe("ID exato ou nome exato do serviço cujo runbook será consultado (ex.: svc-payments ou Pagamentos)."),
});
```

## Six Description Rules

Toda tool MUST cumprir:

1. **Finalidade**: primeira frase diz o que a tool faz.
2. **Quando usar**: gatilhos concretos para o modelo escolher a tool.
3. **Quando não usar**: limites e alternativa preferível quando aplicável.
4. **Campos descritos**: todo campo tem `.describe()` com formato, limites e significado.
5. **Enums e limites**: valores aceitos e restrições explícitos.
6. **Retorno e erros**: formato `{ ok: true, ... }` / `{ ok: false, error: { code, message } }` e falhas esperadas.

## Results

### `list_alerts`

Sucesso:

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

### `list_incidents`

Input omitido ou `{ "status": "open" }`. Sucesso:

```json
{
  "ok": true,
  "incidents": [
    {
      "id": "inc-001",
      "title": "Checkout degradado",
      "serviceId": "svc-checkout",
      "severity": "critical",
      "status": "open",
      "openedAt": "2026-11-23T09:15:00.000Z",
      "resolvedAt": null,
      "summary": null,
      "createdAt": "2026-11-23T09:15:00.000Z",
      "updatedAt": "2026-11-23T09:15:00.000Z"
    }
  ]
}
```

- `status=all` retorna abertos e resolvidos.
- Lista vazia retorna `incidents: []` com `ok: true`.
- Status inválido falha na validação zod antes de consultar o store.

### `consultar_runbook`

Input:

```json
{ "service": "svc-payments" }
```

Sucesso:

```json
{
  "ok": true,
  "runbook": {
    "id": "rb-payments",
    "serviceId": "svc-payments",
    "title": "Runbook de Pagamentos",
    "content": "1. Verifique ...",
    "createdAt": "2026-11-18T08:00:00.000Z",
    "updatedAt": "2026-11-18T08:00:00.000Z"
  }
}
```

Falhas:

```json
{ "ok": false, "error": { "code": "SERVICE_NOT_FOUND", "message": "Serviço 'svc-x' não encontrado." } }
```

```json
{ "ok": false, "error": { "code": "RUNBOOK_NOT_FOUND", "message": "Runbook do serviço 'svc-search' não encontrado." } }
```

### `open_incident`

Descrição MUST deixar claro: use para registrar formalmente um problema novo; **não use** para resolver incidente existente (prefira `resolve_incident`) nem apenas para consultar alertas (prefira `list_alerts`).

### `resolve_incident`

Descrição MUST deixar claro: use apenas para incidente existente e ainda `open`; incidente já resolvido gera erro.

## Error Codes

| Code | Gatilho | Tool |
|------|---------|------|
| `INVALID_ALERT_STATUS` | status de alerta inválido | `list_alerts` |
| `INVALID_INCIDENT_INPUT` | título/serviço vazio ou severidade inválida | `open_incident` |
| `SERVICE_NOT_FOUND` | serviço inexistente | `open_incident`, `consultar_runbook` |
| `INCIDENT_NOT_FOUND` | incidente inexistente | `resolve_incident` |
| `INCIDENT_ALREADY_RESOLVED` | incidente já resolvido | `resolve_incident` |
| `RUNBOOK_NOT_FOUND` | serviço existe, runbook não | `consultar_runbook` |
| `PERSISTENCE_ERROR` | falha inesperada do SQLite | qualquer tool |
| `TOOL_EXECUTION_ERROR` | falha inesperada não classificada | qualquer tool |

## Guarantees

- Inputs são validados por zod antes de tocar o store.
- Nomes e chaves de argumentos são estáveis.
- O store é injetado; tools não conhecem SQLite, caminho de banco nem singleton.
- Toda tool devolve JSON serializável.
- Descrições e schemas são verificados por `src/tests/tool-descriptions.test.ts`.
