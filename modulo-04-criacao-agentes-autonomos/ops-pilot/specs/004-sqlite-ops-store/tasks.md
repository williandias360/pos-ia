---
description: "Task list for SQLite persistence of OpsPilot operations"
---

# Tasks: Persistência Real de Operações

**Input**: Design documents from `/specs/004-sqlite-ops-store/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`

**Tests**: Included because FR-027/FR-028 and the project constitution require tests for every new behavior, and the spec explicitly asks for `":memory:"` coverage.

**Organization**: Tasks are grouped by user story so each slice can be implemented and verified independently.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on an incomplete task)
- **[Story]**: User story label (`US1`, `US2`, `US3`)
- Every task includes an exact file path or a concrete command target

## Path Conventions

- Single project: `src/`, `specs/004-sqlite-ops-store/`
- Tests live in `src/tests/**`, never beside production code

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Establish the green baseline and repository hygiene before touching persistence.

- [X] T001 [P] Run `npm run typecheck` and `npm test` against the existing `src/**` suite and record the green baseline before changing code.
- [X] T002 [P] Add `data/` to `.gitignore` and confirm `data/opspilot.db`, WAL/SHM files and `data/ops-store.json` are ignored by Git.
- [X] T003 [P] Confirm `node:sqlite` is available in the target Node runtime and that no new npm dependency is required; update `package.json` only if the check fails.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Evolve the domain contract, fixtures and mock so every user story compiles and has the same data baseline.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T004 Update `src/store/ops-store.ts` with `IncidentFilter`, `Incident.summary`, `Runbook`, `OpsStore.getRunbook` and `listIncidents(filter?: IncidentFilter)`; cite `data-model.md` `Service.id`, `Service.name`, `Service.criticality`, `Service.createdAt`, `Service.updatedAt`, `Alert.id`, `Alert.serviceId`, `Alert.title`, `Alert.severity`, `Alert.status`, `Alert.createdAt`, `Alert.resolvedAt`, `Incident.id`, `Incident.title`, `Incident.serviceId`, `Incident.severity`, `Incident.status`, `Incident.openedAt`, `Incident.resolvedAt`, `Incident.summary`, `Incident.createdAt`, `Incident.updatedAt`, `Runbook.id`, `Runbook.serviceId`, `Runbook.title`, `Runbook.content`, `Runbook.createdAt`, `Runbook.updatedAt` and `IncidentFilter`.
- [X] T005 [P] Add `RunbookNotFoundError` (`RUNBOOK_NOT_FOUND`) and `PersistenceError` (`PERSISTENCE_ERROR`) to `src/agents/errors.ts`, preserving `DomainError` inheritance and stable codes.
- [X] T006 [P] Update `src/store/fixtures.ts` to set `summary: null` on every seeded incident and add the `rb-checkout`, `rb-payments` and `rb-auth` runbooks; cite `data-model.md` `Incident.summary`, `Runbook.id`, `Runbook.serviceId`, `Runbook.title`, `Runbook.content`, `Runbook.createdAt` and `Runbook.updatedAt`.
- [X] T007 [P] Update `src/store/seed-file.ts` zod schemas to accept `Incident.summary` and optional `Runbook` entries, defaulting legacy `data/ops-store.json` files to an empty runbook list; cite `data-model.md` `Incident.summary` and `Runbook.id`.
- [X] T008 Update `src/store/in-memory.ts` to implement the evolved `OpsStore` (`listIncidents(filter = "all")`, `getRunbook`, `summary` cloning), keeping it deterministic for tests and bench; cite `data-model.md` `Incident.summary`, `IncidentFilter`, `Runbook.serviceId` and `OpsStore`.
- [X] T009 Run `npm run typecheck` after T004–T008 and fix only foundational compile errors in `src/store/**` and `src/agents/errors.ts`.

**Checkpoint**: Domain, fixtures, error taxonomy and in-memory mock compile with the new contract; user stories can proceed.

---

## Phase 3: User Story 1 - Estado do plantão sobrevive a reinícios (Priority: P1) 🎯 MVP

**Goal**: `SqliteOpsStore` persists the operational state over `node:sqlite`, creates four idempotent tables, seeds only an empty database and preserves open/resolved incidents across instances.

**Independent Test**: Create a store on a temporary file, open and resolve incidents, construct a second store on the same file and assert persisted state. Repeat on `":memory:"` and direct SQL to prove `CHECK` enforcement.

### Tests for User Story 1 (write first, expect failure) ⚠️

- [X] T010 [P] [US1] Write failing tests in `src/tests/sqlite-store.test.ts` for schema creation, seed counts (5 services, 6 alerts, 1 open incident, 3 runbooks), DDL idempotency, service lookup, open/list/resolve incident, filters `open|resolved|all`, and the store default `all`.
- [X] T011 [P] [US1] Write failing tests in `src/tests/sqlite-constraints.test.ts` for `":memory:"` persistence via an injected `DatabaseSync`, file-backed persistence across two instances, `summary` nullable, and `CHECK`/FK violations for `criticality`, `severity`, `status`, `resolved_at` consistency and unknown `service_id`.

### Implementation for User Story 1

- [X] T012 [US1] Create `src/store/sqlite-ops-store.ts` with `SqliteOpsStoreOptions` (`path`, `connection`, `seed`, `idGenerator`, `now`), path resolution, `mkdirSync` for the parent directory, `PRAGMA foreign_keys = ON` and row mappers; cite `data-model.md` `Service.id`, `Service.name`, `Service.criticality`, `Service.createdAt`, `Service.updatedAt`, `Alert.id`, `Alert.serviceId`, `Alert.title`, `Alert.severity`, `Alert.status`, `Alert.createdAt`, `Alert.resolvedAt`, `Incident.id`, `Incident.title`, `Incident.serviceId`, `Incident.severity`, `Incident.status`, `Incident.openedAt`, `Incident.resolvedAt`, `Incident.summary`, `Incident.createdAt` and `Incident.updatedAt`.
- [X] T013 [US1] Implement the idempotent DDL in `src/store/sqlite-ops-store.ts` for `services`, `alerts`, `incidents` and `runbooks`, including indexes, `CHECK` constraints and FKs; cite `data-model.md` `Service.criticality`, `Alert.status`, `Alert.resolvedAt`, `Incident.status`, `Incident.resolvedAt`, `Incident.summary` and `Runbook.serviceId`.
- [X] T014 [US1] Implement transactional seed in `src/store/sqlite-ops-store.ts` using `SELECT COUNT(*) FROM services`, `BEGIN IMMEDIATE`, prepared inserts and rollback, applying fixtures only when the database is empty; cite `data-model.md` `Service.name`, `Alert.status`, `Incident.summary`, `Runbook.id` and `Runbook.serviceId`.
- [X] T015 [US1] Implement prepared-statement queries and mutations in `src/store/sqlite-ops-store.ts` for `listAlerts`, `getService`, `openIncident`, `resolveIncident`, `listIncidents` and `getRunbook`; cite `data-model.md` `Alert.status`, `Incident.status`, `Incident.summary`, `IncidentFilter`, `Runbook.serviceId` and `OpsStore`.
- [X] T016 [US1] Create `src/store/sqlite-runtime.ts` with `createSqliteOpsStore(env = process.env)` resolving `OPSPILOT_DB`, defaulting to `./data/opspilot.db` and creating the parent directory.
- [X] T017 [US1] Wire `src/http/server.ts` and `src/arena.ts` to `createSqliteOpsStore()`; keep `src/services/bench-service.ts` and `src/tests/bench.test.ts` on `InMemoryOpsStore`.
- [X] T018 [US1] Run `src/tests/sqlite-store.test.ts`, `src/tests/sqlite-constraints.test.ts` and `npm run typecheck`; fix only US1 paths until green.

**Checkpoint**: US1 works independently and is the MVP: a restarted process sees the same incidents, seed and runbooks.

---

## Phase 4: User Story 2 - Consultar incidentes e runbooks pelas ferramentas (Priority: P2)

**Goal**: Expose `list_incidents` (default `open`) and `consultar_runbook` (by service ID or exact name) over the injected `OpsStore`, with distinct errors for missing service and missing runbook.

**Independent Test**: With a `SqliteOpsStore(":memory:")`, invoke `list_incidents` with omitted/`open`/`resolved`/`all` and `consultar_runbook` for checkout/payments/auth, search/notifications and an unknown service; verify defaults, payloads and error codes.

### Tests for User Story 2 (write first, expect failure) ⚠️

- [X] T019 [P] [US2] Write failing tests in `src/tests/incident-tools.test.ts` for `list_incidents` default `open`, explicit `open`/`resolved`/`all`, empty lists, and invalid status rejected by zod before any store call.
- [X] T020 [P] [US2] Write failing tests in `src/tests/runbook-tool.test.ts` for `consultar_runbook` resolving checkout/payments/auth by ID and exact name, `RUNBOOK_NOT_FOUND` for search/notifications, `SERVICE_NOT_FOUND` for unknown services, and trimmed input.

### Implementation for User Story 2

- [X] T021 [US2] Add `incidentStatusFilterSchema`, `listIncidentsInputSchema` (`status` default `open`) and `consultarRunbookInputSchema` to `src/agents/tools.ts`; cite `data-model.md` `IncidentFilter` and `Runbook.serviceId`.
- [X] T022 [US2] Implement the `list_incidents` tool in `src/agents/tools.ts` returning `{ ok: true, incidents }` and preserving structured errors; cite `data-model.md` `Incident.status`, `Incident.summary`, `IncidentFilter` and `OpsStore`.
- [X] T023 [US2] Implement the `consultar_runbook` tool in `src/agents/tools.ts`, mapping `undefined` from `getRunbook` to `RunbookNotFoundError` and an unknown service to `ServiceNotFoundError`; cite `data-model.md` `Runbook.id`, `Runbook.serviceId`, `Runbook.title`, `Runbook.content`, `Runbook.createdAt`, `Runbook.updatedAt` and `OpsStore.getRunbook`.
- [X] T024 [US2] Remove the default in-memory store and unused `opsTools` singleton from `src/agents/tools.ts`, making `createAgentTools(opsStore)` require an injected `OpsStore`; keep `InMemoryOpsStore` only in `src/services/bench-service.ts` and tests.
- [X] T025 [US2] Move the existing in-memory assertions from `src/tests/store.test.ts` to `src/tests/in-memory-store.test.ts`, then migrate the existing tool tests in `src/tests/store.test.ts` to `new SqliteOpsStore({ path: ":memory:" })`; cite `data-model.md` `OpsStore` and `Incident.summary`.
- [X] T026 [US2] Run `src/tests/incident-tools.test.ts`, `src/tests/runbook-tool.test.ts`, the migrated `src/tests/store.test.ts` and `npm run typecheck`; fix only US2 paths until green.

**Checkpoint**: US2 works independently; both new tools operate over SQLite `":memory:"` and existing tools keep their contracts on the same store.

---

## Phase 5: User Story 3 - Descrições de ferramentas que o modelo entende (Priority: P3)

**Goal**: Every tool description satisfies the six rules and every input field has `.describe()`, especially the corrected `open_incident` guidance.

**Independent Test**: Inspect `src/agents/tools.ts`, run `src/tests/tool-descriptions.test.ts`, and verify each tool declares purpose, when to use, when not to use, field descriptions, enums/limits and return/error shape.

### Tests for User Story 3 (write first, expect failure) ⚠️

- [X] T027 [P] [US3] Write failing tests in `src/tests/tool-descriptions.test.ts` that inspect every tool in `src/agents/tools.ts` for the six rules, non-empty `.describe()` on every schema field, explicit enums/defaults, and `{ok, error}` return guidance.

### Implementation for User Story 3

- [X] T028 [US3] Rewrite tool descriptions in `src/agents/tools.ts` for `list_alerts`, `open_incident`, `resolve_incident`, `list_incidents` and `consultar_runbook`; explicitly separate opening an incident from resolving one and from merely listing alerts.
- [X] T029 [US3] Add or correct `.describe()` and enum descriptions on every field in `src/agents/tools.ts`, including `alertStatusFilterSchema`, `incidentStatusFilterSchema`, `severitySchema` and the new tool inputs; cite `data-model.md` `IncidentFilter` and `Runbook.serviceId`.
- [X] T030 [US3] Run `src/tests/tool-descriptions.test.ts` and `npm run typecheck`; fix only US3 paths until green.

**Checkpoint**: All three stories work independently and the model-facing contract is explicit.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Final verification, documentation and security review.

- [X] T031 [P] Review `src/store/sqlite-ops-store.ts` to prove every query uses `prepare(...)` and no SQL string concatenation with values remains.
- [X] T032 [P] Verify `data/` and `data/opspilot.db` do not appear in `git status --short` after running the application; keep legacy `data/ops-store.json` out of the source of truth.
- [X] T033 [P] Update `specs/004-sqlite-ops-store/quickstart.md` with final test counts and any command adjustments after the suite passes.
- [X] T034 [P] Confirm `src/services/bench-service.ts` and `src/tests/bench.test.ts` still use `InMemoryOpsStore` with injected IDs/clock and all C1–C3 scenarios remain reproducible.
- [X] T035 Run `npm run typecheck` and `npm test` for the full suite; fix regressions in `src/**` and keep all tests green.
- [X] T036 Run the offline quickstart scenarios from `specs/004-sqlite-ops-store/quickstart.md` (in-memory, temporary file, CHECK and runtime composition).

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies; T001–T003 can run in parallel.
- **Foundational (Phase 2)**: Depends on Setup; T004–T008 must complete before any story. T009 validates the foundation.
- **US1 (Phase 3)**: Depends on Phase 2; delivers the MVP.
- **US2 (Phase 4)**: Depends on Phase 2 and on the `SqliteOpsStore` from US1 for `":memory:"` tests.
- **US3 (Phase 5)**: Depends on US2 because it revises the final tool set and schemas.
- **Polish (Phase 6)**: Depends on all desired stories.

### User Story Dependencies

- **US1 (P1)**: Independent after Foundational; no other story required.
- **US2 (P2)**: Depends on US1’s `SqliteOpsStore` for the `":memory:"` test harness, but the tool contract itself is independently testable.
- **US3 (P3)**: Depends on US2’s final tool set; can start after T024.
- **Bench**: Not a user story; stays on `InMemoryOpsStore` throughout.

### Within Each User Story

1. Tests are written first and must fail for the expected reason.
2. Implementation follows test order.
3. Run `npm run typecheck` and the story tests before moving on.
4. Commit after each task or logical group.

### Parallel Opportunities

- Setup: T001, T002, T003.
- Foundational: T005, T006, T007 are different files; T004 and T008 share the store contract but can follow T004.
- US1 tests: T010 and T011 are different files.
- US2 tests: T019 and T020 are different files.
- Polish: T031, T032, T033, T034.

---

## Parallel Example: User Story 1

```bash
# Different test files, same story:
Task: "T010 sqlite-store.test.ts: seed, DDL, CRUD and filters"
Task: "T011 sqlite-constraints.test.ts: persistence and CHECK/FK violations"

# After T012 creates the store shell:
Task: "T013 DDL and constraints"
Task: "T016 sqlite-runtime.ts factory"
```

## Parallel Example: User Story 2

```bash
# Different test files:
Task: "T019 incident-tools.test.ts: list_incidents"
Task: "T020 runbook-tool.test.ts: consultar_runbook"

# After T021 defines both schemas:
Task: "T022 list_incidents implementation"
Task: "T023 consultar_runbook implementation"
```

---

## Implementation Strategy

### MVP First (US1 Only)

1. Complete Phase 1: Setup.
2. Complete Phase 2: Foundational.
3. Complete Phase 3: US1.
4. **STOP and VALIDATE**: open/resolve an incident on a temporary file, restart, and confirm persistence.
5. Demo the persistent MVP before adding the new tools.

### Incremental Delivery

1. Setup + Foundational → contract, fixtures, errors and mock ready.
2. US1 → SQLite runtime persistence; demo.
3. US2 → `list_incidents` and `consultar_runbook`; demo.
4. US3 → six-rule descriptions; demo.
5. Polish → full suite, quickstart and `data/` hygiene.

---

## Notes

- [P] means different files and no dependency on an incomplete task.
- Tests use `":memory:"` except the explicit file-persistence scenario, which uses a temporary directory.
- `InMemoryOpsStore` remains only for tests and bench; production composition uses `SqliteOpsStore`.
- The legacy Postgres/Sequelize path and `data/ops-store.json` are not used by the new runtime; their physical removal is out of scope for this feature.
- Every constrained field from `data-model.md` is cited in at least one implementation task above.
- Keep `npm run typecheck` and `npm test` green after every logical group.
