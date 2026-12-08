# Data Model: Persistência Real de Operações

**Feature**: `004-sqlite-ops-store` | **Date**: 2026-12-02

O modelo operacional continua sendo `Service`, `Alert` e `Incident`, agora persistidos em SQLite, e ganha `Runbook`. A interface `OpsStore` permanece a fronteira entre domínio e persistência.

---

## Domain Types

### Service

Serviço monitorado; `criticality` é o “tier” citado na spec.

| Campo | Tipo | Nulo | Regra |
|-------|------|------|-------|
| `id` | `string` | não | PK, slug fixo (`svc-*`) |
| `name` | `string` | não | único, 1..120 caracteres |
| `criticality` | `"low" \| "medium" \| "high" \| "critical"` | não | domínio fechado |
| `createdAt` | ISO 8601 `string` | não | auditoria |
| `updatedAt` | ISO 8601 `string` | não | auditoria |

### Alert

| Campo | Tipo | Nulo | Regra |
|-------|------|------|-------|
| `id` | `string` | não | PK |
| `serviceId` | `string` | não | FK → `services.id` |
| `title` | `string` | não | 1..200 caracteres |
| `severity` | `"low" \| "medium" \| "high" \| "critical"` | não | domínio fechado |
| `status` | `"firing" \| "resolved"` | não | domínio fechado |
| `createdAt` | ISO 8601 `string` | não | auditoria |
| `resolvedAt` | ISO 8601 `string` | sim | obrigatório quando `status=resolved`; `NULL` quando `firing` |

### Incident

| Campo | Tipo | Nulo | Regra |
|-------|------|------|-------|
| `id` | `string` | não | PK; seed `inc-001`; runtime gerado |
| `title` | `string` | não | 1..200 caracteres |
| `serviceId` | `string` | não | FK → `services.id` |
| `severity` | `"low" \| "medium" \| "high" \| "critical"` | não | domínio fechado |
| `status` | `"open" \| "resolved"` | não | domínio fechado |
| `openedAt` | ISO 8601 `string` | não | instante de abertura |
| `resolvedAt` | ISO 8601 `string` | sim | obrigatório quando `status=resolved`; `NULL` quando `open` |
| `summary` | `string` | sim | **novo campo**; observação pós-incidente; pode ser `NULL` |
| `createdAt` | ISO 8601 `string` | não | auditoria |
| `updatedAt` | ISO 8601 `string` | não | atualizado na resolução |

**State transitions**:

```text
open --resolve_incident--> resolved
resolved --resolve_incident--> IncidentAlreadyResolvedError
```

**Invariants**:

- `status=resolved` exige `resolvedAt` não nulo.
- `status=open` exige `resolvedAt = NULL`.
- `summary` não altera a transição; é apenas informativo nesta iteração.

### Runbook

Procedimento operacional associado a um serviço.

| Campo | Tipo | Nulo | Regra |
|-------|------|------|-------|
| `id` | `string` | não | PK |
| `serviceId` | `string` | não | FK → `services.id`, **único** nesta iteração |
| `title` | `string` | não | 1..200 caracteres |
| `content` | `string` | não | passos em texto; não vazio |
| `createdAt` | ISO 8601 `string` | não | auditoria |
| `updatedAt` | ISO 8601 `string` | não | auditoria |

### IncidentFilter

```ts
export type IncidentFilter = "open" | "resolved" | "all";
```

| Contexto | Default |
|----------|---------|
| `OpsStore.listIncidents()` | `"all"` (preserva chamadas existentes de bench/verificação) |
| Tool `list_incidents` | `"open"` (comportamento de produto) |

### OpsStore

```ts
export interface OpsStore {
  listAlerts(filter?: AlertFilter): Promise<Alert[]>;
  getService(idOrName: string): Promise<Service | undefined>;
  openIncident(input: OpenIncidentInput): Promise<Incident>;
  resolveIncident(id: string): Promise<Incident>;
  listIncidents(filter?: IncidentFilter): Promise<Incident[]>;
  getRunbook(service: string): Promise<Runbook | undefined>;
}
```

`getRunbook` resolve o serviço por ID ou nome exato e devolve `undefined` quando o serviço existe mas não possui runbook. O store não lança para ausência de runbook; a ferramenta traduz em `RUNBOOK_NOT_FOUND`.

---

## SQLite Schema

Arquivo de referência: `contracts/sqlite-schema.md`.

### `services`

| Coluna | Tipo SQLite | Constraints |
|--------|-------------|-------------|
| `id` | `TEXT` | `PRIMARY KEY NOT NULL` |
| `name` | `TEXT` | `NOT NULL UNIQUE` |
| `criticality` | `TEXT` | `NOT NULL CHECK (criticality IN ('low','medium','high','critical'))` |
| `created_at` | `TEXT` | `NOT NULL` |
| `updated_at` | `TEXT` | `NOT NULL` |

### `alerts`

| Coluna | Tipo SQLite | Constraints |
|--------|-------------|-------------|
| `id` | `TEXT` | `PRIMARY KEY NOT NULL` |
| `service_id` | `TEXT` | `NOT NULL REFERENCES services(id)` |
| `title` | `TEXT` | `NOT NULL` |
| `severity` | `TEXT` | `NOT NULL CHECK (severity IN ('low','medium','high','critical'))` |
| `status` | `TEXT` | `NOT NULL CHECK (status IN ('firing','resolved'))` |
| `created_at` | `TEXT` | `NOT NULL` |
| `resolved_at` | `TEXT` | `NULL` |
| — | — | `CHECK ((status='resolved' AND resolved_at IS NOT NULL) OR (status='firing' AND resolved_at IS NULL))` |

Índices: `alerts(status)`, `alerts(service_id)`.

### `incidents`

| Coluna | Tipo SQLite | Constraints |
|--------|-------------|-------------|
| `id` | `TEXT` | `PRIMARY KEY NOT NULL` |
| `title` | `TEXT` | `NOT NULL` |
| `service_id` | `TEXT` | `NOT NULL REFERENCES services(id)` |
| `severity` | `TEXT` | `NOT NULL CHECK (severity IN ('low','medium','high','critical'))` |
| `status` | `TEXT` | `NOT NULL CHECK (status IN ('open','resolved'))` |
| `opened_at` | `TEXT` | `NOT NULL` |
| `resolved_at` | `TEXT` | `NULL` |
| `summary` | `TEXT` | `NULL` |
| `created_at` | `TEXT` | `NOT NULL` |
| `updated_at` | `TEXT` | `NOT NULL` |
| — | — | `CHECK ((status='resolved' AND resolved_at IS NOT NULL) OR (status='open' AND resolved_at IS NULL))` |

Índices: `incidents(status)`, `incidents(service_id)`, `incidents(opened_at)`.

### `runbooks`

| Coluna | Tipo SQLite | Constraints |
|--------|-------------|-------------|
| `id` | `TEXT` | `PRIMARY KEY NOT NULL` |
| `service_id` | `TEXT` | `NOT NULL UNIQUE REFERENCES services(id)` |
| `title` | `TEXT` | `NOT NULL` |
| `content` | `TEXT` | `NOT NULL` |
| `created_at` | `TEXT` | `NOT NULL` |
| `updated_at` | `TEXT` | `NOT NULL` |

---

## Seed Dataset

O seed SQLite é o mesmo das fixtures atuais, acrescido de `summary=NULL` nos incidentes e dos runbooks.

### Services

| id | name | criticality |
|----|------|-------------|
| `svc-checkout` | Checkout | `critical` |
| `svc-payments` | Pagamentos | `critical` |
| `svc-auth` | Autenticação | `high` |
| `svc-search` | Busca | `medium` |
| `svc-notifications` | Notificações | `low` |

### Alerts

As 6 fixtures atuais permanecem: `alert-001..006`, com 3 `firing` e 3 `resolved`.

### Incidents

| id | title | serviceId | severity | status | openedAt | resolvedAt | summary |
|----|-------|-----------|----------|--------|----------|------------|---------|
| `inc-001` | Checkout degradado | `svc-checkout` | `critical` | `open` | `2026-11-23T09:15:00.000Z` | `NULL` | `NULL` |

### Runbooks

| id | serviceId | title |
|----|-----------|-------|
| `rb-checkout` | `svc-checkout` | Runbook de Checkout |
| `rb-payments` | `svc-payments` | Runbook de Pagamentos |
| `rb-auth` | `svc-auth` | Runbook de Autenticação |

Conteúdo: passos operacionais em texto cobrindo triagem, mitigação e escalonamento. Serviços `svc-search` e `svc-notifications` não têm runbook no seed, permitindo exercitar `RUNBOOK_NOT_FOUND`.

---

## Validation Rules

| Regra | Camada | Resultado |
|-------|--------|-----------|
| `status` de `list_incidents` fora de `open/resolved/all` | zod da tool | erro de validação, nenhuma query |
| `service` vazio em `consultar_runbook` | zod da tool | erro de validação |
| Serviço inexistente em `openIncident` | store | `ServiceNotFoundError` |
| Serviço inexistente em `consultar_runbook` | store | `ServiceNotFoundError` |
| Serviço existente sem runbook | tool | `RunbookNotFoundError` (`RUNBOOK_NOT_FOUND`) |
| Incidente inexistente em `resolveIncident` | store | `IncidentNotFoundError` |
| Incidente já resolvido | store | `IncidentAlreadyResolvedError` |
| `criticality`, `severity`, `status` fora do enum | SQLite | `CHECK constraint failed` → `PersistenceError` |
| `resolved` sem `resolved_at` ou `open/firing` com `resolved_at` | SQLite | `CHECK constraint failed` → `PersistenceError` |
| `service_id` sem serviço correspondente | SQLite | `FOREIGN KEY constraint failed` → `PersistenceError` |

---

## Persistence Mapping

| Domínio | Tabela | Observações |
|---------|--------|-------------|
| `Service` | `services` | `criticality` ↔ tier; `createdAt`/`updatedAt` ↔ `created_at`/`updated_at` |
| `Alert` | `alerts` | `resolvedAt` ↔ `resolved_at`; índice por status |
| `Incident` | `incidents` | `resolvedAt` ↔ `resolved_at`; `summary` ↔ `summary`; índice por status e abertura |
| `Runbook` | `runbooks` | `serviceId` único; lookup por ID ou nome via join com `services` |
