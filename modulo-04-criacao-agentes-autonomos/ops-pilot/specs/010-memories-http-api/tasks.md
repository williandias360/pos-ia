# Tasks: API HTTP de Memórias

**Input**: Design documents from `/specs/010-memories-http-api/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`

**Tests**: Required by the project constitution (principle 4). Tests must be written first and fail before the corresponding implementation.

**Organization**: Tasks are grouped by user story. `data-model.md` is the canonical source for field constraints; citations use the exact `Entity.field` form.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on an incomplete task)
- **[Story]**: User story label (`[US1]`, `[US2]`, `[US3]`)
- Every task includes an exact file path

## Path Conventions

- Single project: `src/` and `src/tests/` at the repository root.
- Tests live in `src/tests/**`, never next to production code.
- No task may read `.env`, commit secrets, or download the embedding model.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Establish the baseline before touching production code.

- [x] T001 Verify the pre-feature baseline in `package.json` by running `npm run typecheck` and `npm test`; record the passing count and confirm the suite does not read `.env` or create files under `data/`.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Shared store contract, domain errors, boundary schemas, list implementation, error payloads, and test helpers required by all three stories.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [x] T002 [P] Add `DEFAULT_MEMORY_LIST_LIMIT`, `MAX_MEMORY_LIST_LIMIT`, and `list(userId, limit)` to `MemoryStore` in `src/memory/memory-store.ts`; cite `data-model.md` (`MemoryStore.list.userId`, `MemoryStore.list.limit`, `Memory.id`, `Memory.userId`, `Memory.fact`, `Memory.createdAt`).
- [x] T003 [P] Add `SensitiveMemoryError` and `MemoryNotFoundError` to `src/memory/errors.ts` with generic messages; cite `data-model.md` (`MemoryApiError.code`, `MemoryApiError.message`).
- [x] T004 [P] Extract `invalidBodyPayload`, `internalErrorPayload`, and the shared payload types into `src/http/error-payloads.ts`, then re-export them from `src/http/chat-controller.ts` and update `src/http/server.ts` imports; cite `data-model.md` (`MemoryApiError.code`, `MemoryApiError.message`, `MemoryApiError.issues`).
- [x] T005 [P] Write failing schema tests in `src/tests/memory-schemas.test.ts` for `createMemoryRequestSchema`, `listMemoriesQuerySchema`, `deleteMemoryQuerySchema`, and `memoryIdParamSchema`; cover trim, required fields, 1..200/1..500 limits, single-line facts, `limit` coercion/default/bounds, and array/NaN rejection; cite `data-model.md` (`CreateMemoryInput.userId`, `CreateMemoryInput.fact`, `ListMemoriesQuery.userId`, `ListMemoriesQuery.limit`, `DeleteMemoryQuery.memoryId`, `DeleteMemoryQuery.userId`).
- [x] T006 Implement `createMemoryRequestSchema`, `listMemoriesQuerySchema`, `deleteMemoryQuerySchema`, and `memoryIdParamSchema` in `src/http/memory-schemas.ts` using `MAX_USER_ID_LENGTH`, `MAX_LEARNED_FACT_LENGTH`, and the `limit` rules from `data-model.md`; cite `data-model.md` (`CreateMemoryInput.userId`, `CreateMemoryInput.fact`, `ListMemoriesQuery.userId`, `ListMemoriesQuery.limit`, `DeleteMemoryQuery.memoryId`, `DeleteMemoryQuery.userId`). Depends on T005.
- [x] T007 [P] Write failing store tests in `src/tests/memory-list.test.ts` for SQLite `":memory:"` and `FakeMemoryStore`: per-user filtering, `createdAt DESC`/`id ASC`, limit application, empty list, invalid `limit`, and that `embedding` is never selected or returned; cite `data-model.md` (`MemoryStore.list.userId`, `MemoryStore.list.limit`, `Memory.id`, `Memory.userId`, `Memory.fact`, `Memory.createdAt`, `Memory.embedding`).
- [x] T008 [P] Implement `list` in `src/memory/sqlite-memory-store.ts` with a prepared `SELECT id, user_id, fact, created_at ... WHERE user_id = ? ORDER BY created_at DESC, id ASC LIMIT ?`, validating `userId` and `limit`, and never selecting `embedding`; cite `data-model.md` (`MemoryStore.list.userId`, `MemoryStore.list.limit`, `Memory.fact`, `Memory.createdAt`, `Memory.embedding`). Depends on T002 and T007.
- [x] T009 [P] Extend `FakeMemoryStore` in `src/tests/helpers/memory-store.ts` with `list`, `listCalls`, `listFailure`, per-user filtering, `createdAt DESC`/`id ASC` ordering, and `limit` slicing; cite `data-model.md` (`MemoryStore.list.userId`, `MemoryStore.list.limit`, `Memory.id`, `Memory.userId`, `Memory.fact`, `Memory.createdAt`). Depends on T002 and T007.
- [x] T010 [P] Create `src/tests/helpers/http-memories.ts` with a server lifecycle helper and `postMemory`, `getMemories`, and `deleteMemory` clients returning status and parsed body, following `src/tests/helpers/http-chat.ts`.

**Checkpoint**: Foundation ready — user stories can start.

---

## Phase 3: User Story 1 — Criar uma memória manualmente (Priority: P1) 🎯 MVP

**Goal**: Accept `{ userId, fact }` on `POST /memories`, validate the boundary, reject sensitive content, reuse `MemoryStore.remember` for embedding and deduplication, and return `201` for a new fact or `200` with `created: false` for a duplicate.

**Independent Test**: Send `POST /memories` with an unseen fact for a user; assert `201`, the response memory fields, one persisted row, and that a later `GET`/recall finds it. Repeat for a duplicate (`200`, no new row), a secret (`422`, no write, no echo), and invalid `userId`/`fact` (`400`, no write).

### Tests for User Story 1

- [x] T011 [P] [US1] Write failing `create` tests in `src/tests/memory-service.test.ts` for trim preservation, empty/multiline/501-character facts, secret rejection before `remember`, duplicate `created: false`, new `created: true`, and store failure propagation; cite `data-model.md` (`CreateMemoryInput.userId`, `CreateMemoryInput.fact`, `Memory.fact`, `MemoryApiError.code`).
- [x] T012 [P] [US1] Write failing HTTP tests in `src/tests/memory-api-create.test.ts` for `201` with `memory`/`created: true`, repeat request `200`/`created: false`, invalid `userId` and `fact` cases, `422 SENSITIVE_MEMORY_FACT` without echoing the fact, `500` on store failure, and visibility through a later list/recall of the same user; cite `data-model.md` (`CreateMemoryInput.userId`, `CreateMemoryInput.fact`, `Memory.id`, `Memory.userId`, `Memory.fact`, `Memory.createdAt`, `MemoryApiError.code`, `MemoryApiError.message`). Depends on T010.

### Implementation for User Story 1

- [x] T013 [US1] Implement `CreateMemoryInput` and `createMemoryService` with the `create` operation in `src/services/memory-service.ts`, calling `normalizeLearnedFact` then `containsSecret` then `memoryStore.remember`, and throwing `InvalidMemoryError`/`SensitiveMemoryError`; cite `data-model.md` (`CreateMemoryInput.userId`, `CreateMemoryInput.fact`, `Memory.fact`, `MemoryApiError.code`). Depends on T003 and T006.
- [x] T014 [US1] Implement the `POST /memories` handler in `src/http/memory-controller.ts` with status mapping `201`, `200`, `400`, `422`, and `500`, using the shared error payloads and never echoing `fact`/`userId`; cite `data-model.md` (`Memory.id`, `Memory.userId`, `Memory.fact`, `Memory.createdAt`, `MemoryApiError.code`, `MemoryApiError.message`). Depends on T004 and T013.
- [x] T015 [US1] Register `POST /memories` in `src/http/server.ts`, create the `memoryService` from the existing `memoryStore`, and inject it into the controller without changing the `/chat` route; cite `data-model.md` (`CreateMemoryInput.userId`, `CreateMemoryInput.fact`). Depends on T014.
- [x] T016 [US1] Run `npm run typecheck` and `npm test`; fix regressions in `src/services/memory-service.ts`, `src/http/memory-controller.ts`, `src/http/server.ts`, and `src/tests/memory-api-create.test.ts`. Depends on T015.

**Checkpoint**: US1 is independently functional and is the MVP.

---

## Phase 4: User Story 2 — Listar as memórias de um usuário (Priority: P2)

**Goal**: Expose `GET /memories?userId=...&limit=...` with per-user scope, deterministic `createdAt DESC, id ASC` ordering, a default limit of 50, a maximum of 200, and no embeddings or cross-user data.

**Independent Test**: Seed memories for `user-a` and `user-b`, list `user-a` with and without `limit`; assert only `user-a` rows appear, in the defined order, limited correctly, with only public fields. Request an empty user and invalid `userId`/`limit` cases.

### Tests for User Story 2

- [x] T017 [P] [US2] Extend `src/tests/memory-service.test.ts` with failing `list` tests for delegation to `memoryStore.list`, default limit application, and propagation of store failures; cite `data-model.md` (`ListMemoriesQuery.userId`, `ListMemoriesQuery.limit`, `MemoryStore.list.userId`, `MemoryStore.list.limit`).
- [x] T018 [P] [US2] Write failing HTTP tests in `src/tests/memory-api-list.test.ts` for `200 { memories }`, cross-user isolation, ordering, default/max limit, empty list, `userId` missing/invalid, and invalid `limit` values (`0`, negative, fractional, `201`, non-numeric, repeated); cite `data-model.md` (`ListMemoriesQuery.userId`, `ListMemoriesQuery.limit`, `Memory.id`, `Memory.userId`, `Memory.fact`, `Memory.createdAt`). Depends on T010.

### Implementation for User Story 2

- [x] T019 [US2] Add the `list` operation to `createMemoryService` in `src/services/memory-service.ts`, delegating to `memoryStore.list` with `DEFAULT_MEMORY_LIST_LIMIT` when absent; cite `data-model.md` (`ListMemoriesQuery.userId`, `ListMemoriesQuery.limit`, `MemoryStore.list.userId`, `MemoryStore.list.limit`). Depends on T013 and T008.
- [x] T020 [US2] Add the `GET /memories` handler to `src/http/memory-controller.ts`, parsing `request.query` with `listMemoriesQuerySchema` and returning only `id`, `userId`, `fact`, and `createdAt`; cite `data-model.md` (`ListMemoriesQuery.userId`, `ListMemoriesQuery.limit`, `Memory.id`, `Memory.userId`, `Memory.fact`, `Memory.createdAt`, `MemoryApiError.code`). Depends on T014 and T019.
- [x] T021 [US2] Register `GET /memories` in `src/http/server.ts` and keep the route ordered before the global error middleware; cite `data-model.md` (`ListMemoriesQuery.userId`, `ListMemoriesQuery.limit`). Depends on T015 and T020.
- [x] T022 [US2] Run `npm run typecheck` and `npm test`; fix regressions in `src/services/memory-service.ts`, `src/http/memory-controller.ts`, `src/http/server.ts`, and `src/tests/memory-api-list.test.ts`. Depends on T021.

**Checkpoint**: US1 and US2 are independently functional.

---

## Phase 5: User Story 3 — Esquecer uma memória por identificador (Priority: P3)

**Goal**: Expose `DELETE /memories/:memoryId?userId=...`, removing only the row whose `id` and `user_id` match, returning `200 { removed: true }` or the same `404 MEMORY_NOT_FOUND` for unknown and cross-user identifiers.

**Independent Test**: Create memories for `user-a` and `user-b`, delete one `user-a` memory by id, assert only it disappears and `user-b` remains. Repeat with an unknown id, an already removed id, and a cross-user id; assert `404` with identical payloads and no removal. Assert invalid `memoryId`/`userId` returns `400`.

### Tests for User Story 3

- [x] T023 [P] [US3] Extend `src/tests/memory-service.test.ts` with failing `remove` tests for success, `MemoryNotFoundError` on `forget: false`, cross-user isolation via the store, and store failure propagation; cite `data-model.md` (`DeleteMemoryQuery.memoryId`, `DeleteMemoryQuery.userId`, `MemoryApiError.code`, `MemoryApiError.message`).
- [x] T024 [P] [US3] Write failing HTTP tests in `src/tests/memory-api-delete.test.ts` for `200 { removed: true }`, unknown id `404`, already removed id `404`, cross-user id `404` with the same payload, other user's memory intact, invalid `memoryId`/`userId` `400`, and idempotent effect; cite `data-model.md` (`DeleteMemoryQuery.memoryId`, `DeleteMemoryQuery.userId`, `Memory.id`, `Memory.userId`, `MemoryApiError.code`, `MemoryApiError.message`). Depends on T010.

### Implementation for User Story 3

- [x] T025 [US3] Add the `remove` operation to `createMemoryService` in `src/services/memory-service.ts`, calling `memoryStore.forget(userId, memoryId)` and throwing `MemoryNotFoundError` when it returns `false`; cite `data-model.md` (`DeleteMemoryQuery.memoryId`, `DeleteMemoryQuery.userId`, `Memory.id`, `Memory.userId`, `MemoryApiError.code`). Depends on T003 and T013.
- [x] T026 [US3] Add the `DELETE /memories/:memoryId` handler to `src/http/memory-controller.ts`, validating `request.params` and `request.query`, returning `200` or `404`, and mapping `400`/`500`; cite `data-model.md` (`DeleteMemoryQuery.memoryId`, `DeleteMemoryQuery.userId`, `MemoryApiError.code`, `MemoryApiError.message`). Depends on T014 and T025.
- [x] T027 [US3] Register `DELETE /memories/:memoryId` in `src/http/server.ts`; cite `data-model.md` (`DeleteMemoryQuery.memoryId`, `DeleteMemoryQuery.userId`). Depends on T015 and T026.
- [x] T028 [US3] Run `npm run typecheck` and `npm test`; fix regressions in `src/services/memory-service.ts`, `src/http/memory-controller.ts`, `src/http/server.ts`, and `src/tests/memory-api-delete.test.ts`. Depends on T027.

**Checkpoint**: All three user stories are independently functional.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Validate privacy, compatibility, documentation, and the full suite.

- [x] T029 [P] Add `src/tests/memory-api-errors.test.ts` covering malformed JSON, payload above the parser limit, store failures on all three routes, `500 INTERNAL_ERROR` without `fact`/`userId`/SQL/stack leakage, and unknown routes returning the Express default `404`; cite `data-model.md` (`MemoryApiError.code`, `MemoryApiError.message`).
- [x] T030 [P] Audit `src/http/error-payloads.ts`, `src/http/memory-schemas.ts`, `src/http/memory-controller.ts`, and `src/services/memory-service.ts` for `.env` reads and for logging of `fact`, `userId`, `memoryId`, SQL, or secrets.
- [x] T031 [P] Verify `src/arena.ts`, `src/bench.ts`, `src/mcp/`, and the `POST /chat` contract are unchanged, and run the existing arena/bench/MCP tests for compatibility.
- [x] T032 [P] Update `specs/010-memories-http-api/quickstart.md` with the final test count and the observed create/list/delete/error results.
- [x] T033 [P] Update `specs/010-memories-http-api/plan.md` Phase Status to mark Phase 2 (Tasks) and Phase 3 (Implement) complete after implementation.
- [x] T034 [P] Run the offline quickstart scenarios against `":memory:"` and fakes, including secret rejection, duplicate creation, per-user list ordering, cross-user delete `404`, and the create-then-recall flow; record the observed output in `specs/010-memories-http-api/quickstart.md`.
- [x] T035 Run `npm run typecheck` and `npm test` from `package.json`; fix all regressions in `src/**/*.ts` and `src/tests/**/*.test.ts`, confirm the suite creates no `data/` files, makes no network calls, and downloads no embedding model.
- [x] T036 Mark all completed tasks `[X]` in `specs/010-memories-http-api/tasks.md` and confirm every checklist line follows the `T###` format.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — starts immediately.
- **Foundational (Phase 2)**: Depends on T001 — blocks all user stories.
- **User Stories (Phase 3–5)**: Depend on Phase 2. US1 is required before US2/US3 because both extend `memory-service.ts`, `memory-controller.ts`, and `server.ts` created by US1.
- **Polish (Phase 6)**: Depends on all user stories.

### User Story Dependencies

- **US1 (P1)**: Starts after Phase 2. No dependency on other stories.
- **US2 (P2)**: Starts after Phase 2, but the `memory-service.ts`/`memory-controller.ts`/`server.ts` edits depend on US1's T013–T015.
- **US3 (P3)**: Starts after Phase 2, but the same shared-file edits depend on US1's T013–T015.

### Within Each User Story

- Tests MUST be written and fail before implementation.
- `memory-store.ts` and domain errors before SQLite/service implementations.
- Service before controller before route registration.
- Run `typecheck` and `test` at each story checkpoint.

### Parallel Opportunities

- Phase 2: T002, T003, T004, T005, and T010 touch different files and can start together.
- Phase 2: after T007, T008 (SQLite) and T009 (fake) touch different files and can run together.
- US1: T011 and T012 are independent test files; T013–T015 are sequential shared-file edits.
- US2: T017 and T018 are independent test files; T019–T021 are sequential.
- US3: T023 and T024 are independent test files; T025–T027 are sequential.
- Polish: T029–T034 touch different files and can run in parallel after implementation; T035 is the final gate.

---

## Parallel Example: User Story 1

```bash
# Launch both failing test suites together:
Task: "Write create service tests in src/tests/memory-service.test.ts"
Task: "Write create HTTP tests in src/tests/memory-api-create.test.ts"

# Then implement sequentially because they share files:
Task: "Implement create in src/services/memory-service.ts"
Task: "Implement POST handler in src/http/memory-controller.ts"
Task: "Register POST /memories in src/http/server.ts"
```

## Parallel Example: User Story 2

```bash
Task: "Extend list service tests in src/tests/memory-service.test.ts"
Task: "Write list HTTP tests in src/tests/memory-api-list.test.ts"
```

## Parallel Example: User Story 3

```bash
Task: "Extend remove service tests in src/tests/memory-service.test.ts"
Task: "Write delete HTTP tests in src/tests/memory-api-delete.test.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup.
2. Complete Phase 2: Foundational (schemas, store list, errors, helpers).
3. Complete Phase 3: US1 — `POST /memories`.
4. **STOP and VALIDATE**: run `npm run typecheck` and `npm test`; exercise create, duplicate, secret, and invalid inputs.
5. Deploy/demo the manual creation API.

### Incremental Delivery

1. Setup + Foundational → boundary and shared contracts ready.
2. US1 → creation and deduplication (MVP).
3. US2 → per-user listing with deterministic order and limits.
4. US3 → removal by id with cross-user `404`.
5. Polish → error envelope, privacy audit, compatibility, quickstart, full suite.

### Parallel Team Strategy

1. One developer completes Setup + Foundational.
2. After US1 establishes the service/controller/server skeleton:
   - Developer A: US2 list.
   - Developer B: US3 delete.
3. Polish tasks T029–T034 can be split across developers; T035 and T036 are final gates.

---

## Notes

- `[P]` tasks touch different files and have no dependency on an incomplete task.
- `[Story]` labels map each task to its user story for traceability.
- Tests are mandatory under constitution principle 4, even though the feature spec does not use the word “TDD”.
- The API is manual only: it must not schedule learning, alter chat metrics, or change arena/bench/MCP.
- Never read `.env`, log a fact/user id, or persist a detected secret.
- Commit after each task or logical group only when requested.
