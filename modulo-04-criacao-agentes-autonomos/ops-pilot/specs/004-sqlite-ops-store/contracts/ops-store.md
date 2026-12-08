# Contract: OpsStore

**Feature**: `004-sqlite-ops-store` | **Type**: TypeScript library contract (internal)

## Purpose

Definir a fronteira entre domínio e persistência usada pelas ferramentas. `SqliteOpsStore` é a implementação de runtime; `InMemoryOpsStore` permanece apenas para testes e bench.

## TypeScript Shape

```ts
export type Criticality = "low" | "medium" | "high" | "critical";
export type AlertStatus = "firing" | "resolved";
export type AlertFilter = AlertStatus | "all";
export type IncidentStatus = "open" | "resolved";
export type IncidentFilter = IncidentStatus | "all";

export interface Incident {
  id: string;
  title: string;
  serviceId: string;
  severity: Criticality;
  status: IncidentStatus;
  openedAt: string;
  resolvedAt: string | null;
  summary: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Runbook {
  id: string;
  serviceId: string;
  title: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface OpsStore {
  listAlerts(filter?: AlertFilter): Promise<Alert[]>;
  getService(idOrName: string): Promise<Service | undefined>;
  openIncident(input: OpenIncidentInput): Promise<Incident>;
  resolveIncident(id: string): Promise<Incident>;
  listIncidents(filter?: IncidentFilter): Promise<Incident[]>;
  getRunbook(service: string): Promise<Runbook | undefined>;
}
```

## Defaults

| Método | Default | Motivo |
|--------|---------|--------|
| `listAlerts()` | `"all"` | preserva o contrato atual |
| `listIncidents()` | `"all"` | bench e verificações existentes esperam o conjunto completo |
| Tool `list_incidents` | `"open"` | comportamento de produto definido na spec |

## Behavioral Guarantees

| ID | Garantia |
|----|----------|
| OS-001 | `getService` aceita ID exato ou nome exato e devolve `undefined` quando não encontra. |
| OS-002 | `openIncident` exige serviço existente; cria com `status="open"`, `resolvedAt=null`, `summary=null` e timestamps coerentes. |
| OS-003 | `resolveIncident` de incidente aberto grava `status="resolved"`, `resolvedAt` e `updatedAt` com o mesmo instante. |
| OS-004 | `resolveIncident` de incidente já resolvido lança `IncidentAlreadyResolvedError` sem sobrescrever dados. |
| OS-005 | `listAlerts` e `listIncidents` devolvem cópias/objetos novos; mutações do chamador não alteram o store. |
| OS-006 | `getRunbook` resolve o serviço por ID ou nome e devolve `undefined` quando não há runbook para um serviço existente. |
| OS-007 | Nenhum método lança para lista vazia; listas vazias são `[]`. |
| OS-008 | Erros de domínio existentes (`ServiceNotFoundError`, `IncidentNotFoundError`, `IncidentAlreadyResolvedError`) são preservados. |
| OS-009 | Falhas inesperadas do SQLite são encapsuladas em `PersistenceError` (`PERSISTENCE_ERROR`), sem SQL bruto na mensagem pública. |

## Constructor Options

```ts
export interface SqliteOpsStoreOptions {
  path?: string;              // default: OPSPILOT_DB ou ./data/opspilot.db
  connection?: DatabaseSync;  // seam de teste; em produção é omitido
  seed?: SeedData | false;    // default: fixtures atuais quando o banco está vazio
  idGenerator?: () => string;
  now?: () => string;
}
```

- `path = ":memory:"` cria banco efêmero.
- `connection` é usado por testes que precisam executar SQL direto na mesma conexão.
- `seed: false` desabilita o seed automático para testes específicos.
- `now` e `idGenerator` são injetáveis para determinismo.

## Composition

```ts
export function createSqliteOpsStore(env?: NodeJS.ProcessEnv): SqliteOpsStore;
```

- Lê `OPSPILOT_DB`.
- Valor ausente/vazio → `./data/opspilot.db`.
- Cria o diretório pai quando necessário.
- É usada por `src/http/server.ts` e `src/arena.ts`.
- `src/services/bench-service.ts` e testes de bench usam `InMemoryOpsStore`.
