# Data Model: Núcleo de Raciocínio e Arena de Estratégias

**Feature**: `001-reasoning-strategies`
**Date**: 2026-11-30
**Sources**: `spec.md`, `research.md`

## Overview

O modelo cobre duas camadas:

1. **Domínio operacional**: `Service`, `Alert` e `Incident`, usados pelas ferramentas e pelo seed.
2. **Domínio de raciocínio**: `ReasoningInput`, `TraceEvent`, `RunMetrics`, `StrategyResult` e `RunOptions`, usados pelas estratégias e pela arena.

As entidades operacionais têm uma representação em memória (para tools, arena e testes) e uma representação relacional via Sequelize (para seed e inspeção). Os tipos de raciocínio são puramente em memória.

## Entities

### Service

Sistema monitorado ao qual alertas e incidentes pertencem.

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| `id` | string | PK, non-empty, fixed slug | Ex.: `svc-checkout` |
| `name` | string | non-empty, unique, max 120 | Nome legível |
| `criticality` | enum | `low` \| `medium` \| `high` \| `critical` | Criticidade do serviço |
| `createdAt` | ISO datetime | non-null | Fixo no seed |
| `updatedAt` | ISO datetime | non-null | Fixo no seed |

**Relationships**: 1 Service → N Alerts; 1 Service → N Incidents.

### Alert

Sinal de monitoramento associado a um serviço.

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| `id` | string | PK, non-empty, fixed slug | Ex.: `alert-001` |
| `serviceId` | string | FK → Service.id, non-null | Deve existir |
| `title` | string | non-empty, max 200 | Descrição curta |
| `severity` | enum | `low` \| `medium` \| `high` \| `critical` | Variedade no seed |
| `status` | enum | `firing` \| `resolved` | Filtro de `list_alerts` |
| `createdAt` | ISO datetime | non-null | Fixo no seed |
| `resolvedAt` | ISO datetime \| null | non-null quando `status=resolved` | Null quando `firing` |

**State transitions**: `firing → resolved` (apenas no seed nesta versão; não há ferramenta para alterar alerta).

**Invariants**:
- `status=resolved` exige `resolvedAt` não nulo.
- `status=firing` exige `resolvedAt=null`.
- `serviceId` deve referenciar um Service existente.

### Incident

Ocorrência operacional aberta pelo agente ou pelo seed.

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| `id` | string | PK, non-empty | Seed usa `inc-001`; runtime usa gerador injetável |
| `title` | string | non-empty, max 200 | Título do incidente |
| `serviceId` | string | FK → Service.id, non-null | Deve existir |
| `severity` | enum | `low` \| `medium` \| `high` \| `critical` | Mesma escala dos alertas |
| `status` | enum | `open` \| `resolved` | Estado do incidente |
| `openedAt` | ISO datetime | non-null | Instante de abertura |
| `resolvedAt` | ISO datetime \| null | non-null quando `status=resolved` | Null quando `open` |
| `createdAt` | ISO datetime | non-null | Auditoria |
| `updatedAt` | ISO datetime | non-null | Auditoria |

**State transitions**:

```text
open --resolve_incident--> resolved
resolved --resolve_incident--> erro IncidentAlreadyResolvedError
```

**Invariants**:
- `status=resolved` exige `resolvedAt` não nulo.
- `status=open` exige `resolvedAt=null`.
- `serviceId` deve referenciar um Service existente.

### ReasoningInput

Entrada de uma estratégia.

| Field | Type | Constraints |
|-------|------|-------------|
| `objective` | string | non-empty, max 2.000 |
| `context` | Record<string, unknown> \| undefined | Opcional; não usado pelas ferramentas nesta versão |

### TraceEvent

União discriminada por `type`. A ordem do array é a ordem do raciocínio.

| Variant | Fields | Semantics |
|---------|--------|-----------|
| `thought` | `content: string` | Raciocínio intermediário do modelo |
| `action` | `tool: string`, `args: Record<string, unknown>`, `content?: string` | Chamada de ferramenta com argumentos |
| `observation` | `content: string`, `tool?: string` | Resultado ou erro de ferramenta |
| `plan` | `steps: string[]`, `content?: string` | Plano produzido ou revisado |
| `critique` | `content: string` | Revisão do replanejador |
| `answer` | `content: string` | Resposta final |

**Validation**:
- `content` de `thought`, `critique` e `answer` deve ser non-empty.
- `action.tool` deve ser um dos três nomes de ferramenta.
- `action.args` deve ser um objeto serializável.
- `plan.steps` deve ter entre 1 e 8 itens não vazios.
- Eventos de `action` devem ser seguidos por `observation` correspondente na trace produzida por uma execução bem-sucedida; em caso de aborto por limite, a observação pode estar ausente e isso deve ser explícito na resposta.

### RunMetrics

| Field | Type | Constraints |
|-------|------|-------------|
| `llmCalls` | integer | `>= 0`; conta todas as chamadas de chat model |
| `latencyMs` | integer | `>= 0`; latência total de `run` |

### RunOptions

| Field | Type | Constraints | Default |
|-------|------|-------------|---------|
| `maxIterations` | integer | `1..32` na arena; Plan-and-Execute aplica `min(maxIterations, 8)` | `8` |

### StrategyResult

| Field | Type | Constraints |
|-------|------|-------------|
| `answer` | string | non-empty; pode explicar limite ou falha controlada |
| `trace` | `TraceEvent[]` | Ordenada; pode ser vazia em falha antes de qualquer evento |
| `metrics` | `RunMetrics` | Sempre presente |

### ReasoningStrategy

Contrato comportamental, detalhado em `contracts/reasoning-strategy.md`.

| Member | Type | Notes |
|--------|------|-------|
| `name` | string | `react` ou `plan-and-execute` |
| `run(input, options)` | `Promise<StrategyResult>` | Respeita `maxIterations` |

### Plan-and-Execute State

Estado interno do grafo Plan-and-Execute, alinhado ao formato de referência.

| Field | Type | Notes |
|-------|------|-------|
| `input` | string | Objetivo recebido pela estratégia |
| `plan` | string[] | Passos iniciais, no máximo 8 |
| `done` | `[string, string][]` | Pares `[passo executado, resultado]` acumulados |
| `remainingSteps` | string[] | Passos ainda pendentes |
| `answer` | string | Resposta final do replanner |
| `iterations` | integer | Passos executados até agora |
| `maxIterations` | integer | `min(maxIterations, 8)` |
| `finished` | boolean | Encerramento decidido pelo replanner ou pelo limite |
| `trace` | `TraceEvent[]` | Plano, ações, observações, críticas e resposta |

**Replanner decisions**:

- `continue`: mantém os passos restantes.
- `adjust`: substitui os passos restantes por um novo conjunto.
- `finish`: encerra o plano e devolve `answer`.

O total de passos executados nunca passa de 8, independentemente do plano inicial ou de ajustes.

## Seed Dataset

O seed é determinístico, usa IDs fixos e restaura o estado basal. Contagens obrigatórias: **5 serviços**, **6 alertas** (3 `firing`, 3 `resolved`). Inclui **1 incidente aberto** para permitir exercitar `resolve_incident` sem alterar as contagens exigidas.

### Services

| id | name | criticality |
|----|------|-------------|
| `svc-checkout` | Checkout | `critical` |
| `svc-payments` | Pagamentos | `critical` |
| `svc-auth` | Autenticação | `high` |
| `svc-search` | Busca | `medium` |
| `svc-notifications` | Notificações | `low` |

### Alerts

| id | serviceId | title | severity | status | createdAt | resolvedAt |
|----|-----------|-------|----------|--------|-----------|------------|
| `alert-001` | `svc-checkout` | Taxa de erro 5xx acima de 5% | `critical` | `firing` | `2026-11-23T09:00:00.000Z` | `null` |
| `alert-002` | `svc-payments` | Latência p95 acima de 2s | `high` | `firing` | `2026-11-23T09:05:00.000Z` | `null` |
| `alert-003` | `svc-notifications` | Fila de e-mails acumulada | `medium` | `firing` | `2026-11-23T09:10:00.000Z` | `null` |
| `alert-004` | `svc-search` | Uso de CPU normalizado | `low` | `resolved` | `2026-11-20T08:00:00.000Z` | `2026-11-20T10:30:00.000Z` |
| `alert-005` | `svc-auth` | Falha de login intermitente | `high` | `resolved` | `2026-11-21T11:00:00.000Z` | `2026-11-21T12:15:00.000Z` |
| `alert-006` | `svc-payments` | Disco do banco acima de 80% | `medium` | `resolved` | `2026-11-22T14:00:00.000Z` | `2026-11-22T16:45:00.000Z` |

### Incidents

| id | title | serviceId | severity | status | openedAt | resolvedAt |
|----|-------|-----------|----------|--------|----------|------------|
| `inc-001` | Checkout degradado | `svc-checkout` | `critical` | `open` | `2026-11-23T09:15:00.000Z` | `null` |

## Validation Rules

| Rule | Layer | Error |
|------|-------|-------|
| `status` de `list_alerts` fora de `firing`/`resolved` | Fronteira da tool (zod) | `InvalidAlertStatusError` |
| `title` vazio em `open_incident` | Fronteira da tool (zod) | `InvalidIncidentInputError` |
| `severity` fora do enum | Fronteira da tool (zod) | `InvalidSeverityError` |
| Serviço inexistente | Store | `ServiceNotFoundError` |
| Incidente inexistente | Store | `IncidentNotFoundError` |
| Incidente já resolvido | Store | `IncidentAlreadyResolvedError` |
| Plano com 0 passos, passo vazio ou > 8 passos | Planner/Replanner | `InvalidPlanError` |
| `maxIterations < 1` | CLI / estratégia | `InvalidIterationLimitError` |
| Estratégia desconhecida | Arena | `UnknownStrategyError` |
| Configuração OpenRouter ausente | Fábrica de modelo | `ModelConfigError` |
| `DATABASE_URL` ausente no seed | Configuração de banco | `DatabaseConfigError` |

## Persistence Mapping

| Domain | Sequelize model | Table | Notes |
|--------|-----------------|-------|-------|
| Service | `ServiceModel` | `services` | `id` string PK; `name` unique |
| Alert | `AlertModel` | `alerts` | FK `serviceId`; índice em `status` |
| Incident | `IncidentModel` | `incidents` | FK `serviceId`; índice em `status` |

- `sequelize.sync({ force: true })` é usado apenas pelo seed, dentro de transação, com recusa em `NODE_ENV=production`.
- `createdAt`/`updatedAt` são gerenciados pelo Sequelize; o seed fornece timestamps fixos quando necessário.
- O store em memória usa os mesmos tipos e fixtures, com cópias defensivas para evitar mutação compartilhada.
- O seed padrão grava `data/ops-store.json`; `InMemoryOpsStore` lê e persiste nesse arquivo quando recebe `filePath`, permitindo ao modelo consultar itens existentes e gravar novos incidentes/resoluções.
- O caminho Postgres continua disponível via `npm run seed -- --database`.
