# Tasks: Rastreio Persistido e Logs JSON

**Input**: Design documents from `/specs/016-persist-trace-logs/`

**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/

**Tests**: Test tasks are included because each user story in spec.md defines an Independent Test section and the constitution (princípio 4) mandates que nenhuma lógica nova entra sem teste.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: Which user story this task belongs to (US1, US2, US3, US4)
- Include exact file paths in descriptions

**User stories from spec.md**:
- US1 (P1) - Identificação de requisição por requestId
- US2 (P1) - Rastreio persistido de métricas e eventos
- US3 (P2) - Logs JSON estruturados
- US4 (P1) - Consulta de registro e trace ordenado

**data-model.md constrained fields cited in tasks**:
- `requests.id` (requestId): alfanumérico, não vazio, máximo 128, `[A-Za-z0-9_-]`
- `requests.status`: CHECK (`completed`, `failed`, `in_progress`)
- `trace_events.node`: NOT NULL
- `trace_events.type`: CHECK (`route`, `answer`, `thought`, `action`, `observation`, `plan`, `critique`, `fallback`)
- `trace_events.request_id`: FK → `requests.id`
- `trace_events.sequence`: ordenação cronológica dentro da requisição

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Project initialization and basic structure

- [x] T001 Verify/create project structure per plan.md (new files: `src/obs/logger.ts`, `src/services/trace-service.ts`, `src/store/sqlite-trace-store.ts`, `src/http/requests-controller.ts`; tests under `src/tests/`)

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core infrastructure that MUST be complete before ANY user story can be implemented

**⚠️ CRITICAL**: No user story work can begin until this phase is complete

- [x] T002 Implement idempotent DDL for `requests` and `trace_events` tables in `src/store/sqlite-trace-store.ts` (`CREATE TABLE IF NOT EXISTS`, prepared statements, no SQL concatenation); cite `data-model.md`: `requests.id` PK, `trace_events.request_id` FK → `requests.id`, `requests.status` CHECK, `trace_events.type` CHECK, `trace_events.node` NOT NULL
- [x] T003 Implement persistence/read operations for `requests` and `trace_events` in `src/store/sqlite-trace-store.ts` (prepared statements parameterized by `requestId`); cite `data-model.md`: `trace_events.request_id`, `trace_events.sequence` ordering

## Phase 3: US1 — Identificação de requisição por requestId (P1)

**Story goal**: Aceitar `requestId` no corpo de `POST /chat` e no cabeçalho `X-Request-Id`; cabeçalho é fonte canônica; gerar automaticamente quando ausente.

**Independent test**: Chamar `POST /chat` com `requestId` conhecido no corpo e cabeçalho, verificar que o mesmo identificador aparece associado ao registro de métricas, eventos de trace e linha de log JSON.

- [x] T004 [US1] Add `requestId` field to `chatRequestSchema` in `src/http/schemas.ts` with zod validation; cite `data-model.md`: `requests.id` format — alfanumérico, não vazio, máximo 128 caracteres, `[A-Za-z0-9_-]`
- [x] T005 [P] [US1] Implement `requestId` extraction/canonicalization (header `X-Request-Id` canonical, body echo, auto-generate when absent) in `src/http/chat-controller.ts`
- [x] T006 [US1] Test requestId validation, canonical header precedence, auto-generation (`src/tests/http-chat-request-id.test.ts`)

## Phase 4: US2 — Rastreio persistido de métricas e eventos (P1)

**Story goal**: Cada requisição `POST /chat` gera registro de métricas em `requests` e eventos de rastreio em `trace_events` (com `node` e payloads), todos vinculados ao `requestId`.

**Independent test**: Executar um turno de `/chat` e consultar o SQLite para confirmar registro em `requests` com as métricas e eventos em `trace_events` com `node` preenchido e payloads vinculados ao `requestId`.

- [x] T007 [US2] Persist metrics to `requests` table linked to `requestId` (`src/services/trace-service.ts` + store); cite `data-model.md`: `requests.id`, `requests.status`
- [x] T008 [US2] Persist trace events to `trace_events` table (`node` + payloads) linked to `requestId`; cite `data-model.md`: `trace_events.node` NOT NULL, `trace_events.type` CHECK, `trace_events.request_id` FK
- [x] T009 [US2] Test `requests`/`trace_events` persistence, FK integrity, `requestId` isolation (`src/tests/sqlite-trace-store.test.ts`)

## Phase 5: US4 — Consulta de registro e trace ordenado (P1)

**Story goal**: `GET /requests/:id` retorna registro de métricas e trace completo ordenado cronologicamente para o `requestId` informado.

**Independent test**: Chamar `GET /requests/:id` com `requestId` conhecido, verificar retorno com métricas e todos os eventos de trace em ordem cronológica; `requestId` inexistente → 404.

- [x] T010 [US4] Implement `GET /requests/:id` controller in `src/http/requests-controller.ts` (record + trace ordered by `sequence`); cite `data-model.md`: `trace_events.sequence` ordering, `requests.status` CHECK
- [x] T011 [US4] Register `GET /requests/:id` route in `src/http/server.ts`
- [x] T012 [US4] Test `GET /requests/:id` (200 record+trace ordered, 404 nonexistent, no cross-request data leak) (`src/tests/requests-controller.test.ts`)

## Phase 6: US3 — Logs JSON estruturados (P2)

**Story goal**: `src/obs/logger.ts` emite exatamente uma linha JSON por evento de rastreio, contendo apenas metadados (nível, `requestId`, nó, tipo, carimbo), sem payloads.

**Independent test**: Capturar saída do logger durante um turno de `/chat`, verificar cada evento resulta em exatamente uma linha JSON válida, apenas metadados, nenhum campo de payload.

- [x] T013 [US3] Implement `src/obs/logger.ts` (one JSON line per trace event, metadata only: nível, `requestId`, nó, tipo, carimbo; payloads excluídos)
- [x] T014 [US3] Test logger JSON lines — exactly one JSON object per event, metadata only, no payload fields (`src/tests/obs-logger.test.ts`)

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Verification, concurrency isolation, and green build

- [x] T015 Verify concurrency isolation: distinct `requestId`s keep records, traces, and log lines isolated (tests across US1/US2/US4)
- [x] T016 Run `npm run typecheck` (`tsc --noEmit`) and full test suite (`npm run test`); ensure green

## Dependency Graph (story completion order)

```
Phase 1 Setup (T001)
    ↓
Phase 2 Foundational (T002 → T003)  [blocking for all stories]
    ↓
Phase 3 US1 (P1)   (T004 → T005 → T006)  [P: T005 parallelizable w/ T004]
    ↓
Phase 4 US2 (P1)   (T007 → T008 → T009)
    ↓
Phase 5 US4 (P1)   (T010 → T011 → T012)
    ↓
Phase 6 US3 (P2)   (T013 → T014)  [logger independent; can run after foundational]
    ↓
Phase 7 Polish     (T015 → T016)
```

**Notes on ordering**: US1, US2, US4 are all P1 and run in listed order; US3 (P2) runs after P1 stories. T005 (header canonicalization) is parallelizable with T004 (schema validation) since they touch different files and canonicalization is pure logic independent of zod. US3's logger (`src/obs/logger.ts`) is independent of the other stories' implementation files.

## Parallel Execution Examples

- **Within US1 phase**: T005 [P] can proceed once T004 schema field exists (different file, pure canonicalization logic).
- **Across stories after Foundational**: US3 (T013/T014, `src/obs/logger.ts`) touches a separate file from US1/US2/US4 and can be scheduled independently once Phase 2 is complete.

## Implementation Strategy

MVP first: deliver US1 + US2 + US4 (all P1) as the core traceability increment (`requestId` correlation, `requests`/`trace_events` persistence, `GET /requests/:id`). Then US3 (P2, structured JSON logs) as the observability increment. Each user story phase is a complete, independently testable increment.
