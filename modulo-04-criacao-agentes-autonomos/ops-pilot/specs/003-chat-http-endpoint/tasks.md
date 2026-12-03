---
description: "Task list for the HTTP chat endpoint"
---

# Tasks: Endpoint HTTP de Chat

**Input**: Design documents from `/specs/003-chat-http-endpoint/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/`

**Tests**: Included because FR-013 requires integration tests with a deterministic fake strategy, and the project constitution requires every new behavior to be born with a test.

**Organization**: Tasks are grouped by user story so each slice can be implemented and verified independently.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on an incomplete task)
- **[Story]**: User story label (`US1`, `US2`, `US3`)
- Every task includes an exact file path

## Path Conventions

- Single project: `src/`, `specs/003-chat-http-endpoint/`
- Tests live in `src/tests/**`, never beside production code

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Establish the green baseline and deterministic test support before implementation.

- [X] T001 [P] Run `npm run typecheck` and `npm test` and record the green baseline in the PR/notes before changing anything.
- [X] T002 [P] Verify `package.json` already contains `express`, `zod`, and `tsx`; confirm no new dependency or npm script is required for `POST /chat`.
- [X] T003 [P] Create deterministic HTTP test helpers in `src/tests/helpers/http-chat.ts`: fake base/reflected/hanging/throwing `ReasoningStrategy` values, a fake `StrategyRegistry` implementing `data-model.md` `StrategyRegistry.names`, `StrategyRegistry.get`, and `StrategyRegistry.reflect`, and `startTestServer(app)` using `listen(0, "127.0.0.1")` plus native `fetch`.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Shared domain, validation, registry, and service pieces that every user story needs.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T004 Add `ChatTimeoutError` to `src/agents/errors.ts` with code `CHAT_TIMEOUT` and a message that includes the configured limit, preserving `DomainError` inheritance.
- [X] T005 [P] Implement `src/http/schemas.ts`: `chatRequestSchema` and inferred `ChatRequest` enforcing `data-model.md` `ChatRequest.message` (trim, 1..4000), `ChatRequest.strategy` (trim, non-empty when present), and `ChatRequest.reflect` (boolean when present); implement `toValidationIssues` mapping zod issues to `data-model.md` `ValidationIssue.path`, `ValidationIssue.message`, and `ValidationIssue.code`, using `path: "body"` for root and exposing an `invalid_json` issue helper.
- [X] T006 [P] Implement `src/agents/index.ts`: `StrategyRegistry` with `names`, `get`, and `reflect` per `data-model.md` `StrategyRegistry.names`, `StrategyRegistry.get`, and `StrategyRegistry.reflect`; `createAgentRegistry({ llm, tools })` registering `react`, `plan-and-execute`, `reflect:react`, and `reflect:plan-and-execute`; and pure `selectStrategy` following `data-model.md` `StrategySelection`, including the no-double-reflection rule.
- [X] T007 Implement `src/services/chat-service.ts`: `withTimeout` that clears its timer and consumes late rejections, and `runChat({ registry, request, timeoutMs })` that resolves the strategy via `selectStrategy` and returns `data-model.md` `ChatResponse.answer`, `ChatResponse.trace`, and `ChatResponse.metrics`; default timeout `180000`. Depends on T004, T005, and T006.

**Checkpoint**: Foundation ready — the controller/app can now be built per story.

---

## Phase 3: User Story 1 - Receber resposta de chat por HTTP (Priority: P1) 🎯 MVP

**Goal**: A valid message-only request returns `200` with the default strategy result and exactly `answer`, `trace`, and `metrics`.

**Independent Test**: Start the app with the fake registry from `src/tests/helpers/http-chat.ts`, send `POST /chat` with only `message`, and assert `200`, default strategy execution, exact response keys, trace order, metrics, and trimmed input.

### Tests for User Story 1 (write first, expect failure) ⚠️

- [X] T008 [P] [US1] Write integration tests in `src/tests/http-chat.test.ts` for a valid message-only request: `200`, default strategy executed, exact `data-model.md` `ChatResponse.answer`, `ChatResponse.trace`, and `ChatResponse.metrics` keys, trace order preserved, metrics from the strategy, and trimmed `message`.
- [X] T009 [P] [US1] Write unit tests in `src/tests/strategy-registry.test.ts` for `selectStrategy` default selection and `createAgentRegistry` exposing the four names from `data-model.md` `StrategyRegistry.names`.

### Implementation for User Story 1

- [X] T010 [US1] Implement `createChatController` happy path in `src/http/chat-controller.ts`: parse with `chatRequestSchema`, call `runChat` with default strategy `react`, and serialize exactly `answer`, `trace`, and `metrics` with status `200`, per `data-model.md` `ChatResponse.answer`, `ChatResponse.trace`, and `ChatResponse.metrics`.
- [X] T011 [US1] Implement `createApp({ registry, timeoutMs })` and `startServer()` in `src/http/server.ts`; mount `express.json()`, disable `x-powered-by`, wire `POST /chat`, and update `src/index.ts` to call `startServer()`.
- [X] T012 [US1] Run the US1 tests and `npm run typecheck`; fix only US1 paths until green.

**Checkpoint**: US1 works independently and is the MVP.

---

## Phase 4: User Story 2 - Escolher estratégia e ativar reflexão (Priority: P2)

**Goal**: Clients can select a registered strategy and opt into reflection; unknown names fail with `422` before execution.

**Independent Test**: With the fake registry, send requests using a base strategy, `reflect: true`, `reflect: false`, an already-reflected name, and an unknown name; verify the executed strategy, the critique event, and `422` with `validStrategies` and zero executions.

### Tests for User Story 2 (write first, expect failure) ⚠️

- [X] T013 [P] [US2] Write integration tests in `src/tests/http-chat.test.ts` for explicit base strategy, `reflect: true` applied once with a `critique` event, `reflect: false`, explicit `reflect:fake`, and unknown strategy returning `422` with `data-model.md` `ErrorResponse.code`, `ErrorResponse.message`, and `ErrorResponse.validStrategies`, and zero executions.
- [X] T014 [P] [US2] Write unit tests in `src/tests/strategy-registry.test.ts` for unknown names throwing `UnknownStrategyError`, `reflect: true` on a base name, `reflect: false`, and an already-reflected name not being double-decorated, per `data-model.md` `StrategySelection`.

### Implementation for User Story 2

- [X] T015 [US2] Extend `src/http/chat-controller.ts` and `src/services/chat-service.ts` to consume `strategy` and `reflect` from the validated `ChatRequest`, call `selectStrategy`, and pass `reflect` through per `data-model.md` `ChatRequest.strategy/reflect`.
- [X] T016 [US2] Map `UnknownStrategyError` in `src/http/chat-controller.ts` to `422` with `code: "UNKNOWN_STRATEGY"`, a clear `message`, and `validStrategies` from `data-model.md` `ErrorResponse.validStrategies`; guarantee no strategy runs.
- [X] T017 [US2] Run the US2 tests and `npm run typecheck`; fix only US2 paths until green.

**Checkpoint**: US1 and US2 work independently; reflection is opt-in and unknown names are safe.

---

## Phase 5: User Story 3 - Rejeitar entrada inválida e limitar execuções longas (Priority: P3)

**Goal**: Invalid bodies return `400` with per-field issues, long executions return `504`, unexpected failures return `500`, and none of them execute a strategy.

**Independent Test**: Send missing/empty/oversized fields, wrong types, multiple invalid fields, malformed JSON, a hanging strategy with a short injected timeout, and a throwing strategy; assert `400`/`504`/`500` payloads, no execution on `400`, and independent concurrent requests.

### Tests for User Story 3 (write first, expect failure) ⚠️

- [X] T018 [P] [US3] Write integration tests in `src/tests/http-chat.test.ts` for `400` cases (missing, empty, whitespace-only, too-long `message`, empty `strategy`, non-boolean `reflect`, multiple invalid fields, malformed JSON), asserting `data-model.md` `ValidationIssue.path`, `ValidationIssue.message`, and `ValidationIssue.code`, and zero strategy executions.
- [X] T019 [P] [US3] Write integration tests in `src/tests/http-chat.test.ts` for `504` with an injected short `timeoutMs` and a hanging strategy, `500` with a throwing strategy and no stack/internal message, and two concurrent requests returning independent results.

### Implementation for User Story 3

- [X] T020 [US3] Implement `400` handling in `src/http/chat-controller.ts` and `src/http/server.ts`: map `ZodError` through `toValidationIssues` and handle `entity.parse.failed` as `INVALID_BODY` with `path: "body"` and `code: "invalid_json"`, per `data-model.md` `ErrorResponse.issues`.
- [X] T021 [US3] Implement `504` and `500` handling in `src/http/chat-controller.ts`: `ChatTimeoutError` becomes `CHAT_TIMEOUT`, and every other failure becomes `INTERNAL_ERROR` with a generic message, per `data-model.md` `ErrorResponse.code` and `ErrorResponse.message`.
- [X] T022 [US3] Ensure validation and strategy resolution happen before `run()` so `400` and `422` never execute a strategy, and add explicit assertions for the no-execution invariant in `src/tests/http-chat.test.ts`.
- [X] T023 [US3] Run the US3 tests and `npm run typecheck`; fix only US3 paths until green.

**Checkpoint**: All three stories work independently and the endpoint is safe for automated clients.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Final verification, documentation, and security review across the endpoint.

- [X] T024 [P] Update `specs/003-chat-http-endpoint/quickstart.md` with implementation results and final test counts after the suite passes.
- [X] T025 [P] Run `npm run typecheck` and `npm test` for the full suite; confirm existing arena and reflection tests remain unchanged.
- [X] T026 [P] Review `src/http/chat-controller.ts` and `src/http/server.ts` to ensure `500` responses never include stack, cause, environment values, or internal paths.
- [X] T027 Run the offline quickstart checks from `specs/003-chat-http-endpoint/quickstart.md` and, when credentials exist, the live curl scenarios.
- [X] T028 [P] Verify the `200` serializer in `src/http/chat-controller.ts` contains exactly `answer`, `trace`, and `metrics`, with no `reflection` field, per `data-model.md` `ChatResponse.answer`, `ChatResponse.trace`, and `ChatResponse.metrics`.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies; T001–T003 can run in parallel.
- **Foundational (Phase 2)**: Depends on Phase 1; blocks all user stories.
- **US1 (Phase 3)**: Depends on Phase 2.
- **US2 (Phase 4)**: Depends on Phase 2; extends the controller introduced in US1, so implement after T010/T011.
- **US3 (Phase 5)**: Depends on Phase 2; extends the controller introduced in US1, so implement after T010/T011. US3 is independently testable without US2.
- **Polish (Phase 6)**: Depends on all desired stories being complete.

### User Story Dependencies

- **US1 (P1)**: Independent after Foundational; delivers the MVP.
- **US2 (P2)**: Independently testable with the fake registry; shares `src/http/chat-controller.ts` with US1, so run sequentially.
- **US3 (P3)**: Independently testable with the fake registry; shares `src/http/chat-controller.ts` with US1/US2, so run sequentially.

### Within Each Story

1. Tests are written first and must fail for the expected reason.
2. Implementation follows test order.
3. Run `npm run typecheck` and the story tests before moving on.
4. Do not start a story until the previous shared-file changes are committed.

### Parallel Opportunities

- Setup: T001, T002, T003.
- Foundational: T005 and T006 are different files; T004 is small and can precede T007.
- US1: T008 and T009.
- US2: T013 and T014.
- US3: T018 and T019.
- Polish: T024, T025, T026, T028.

---

## Parallel Example: User Story 1

```bash
# Run the two test-authoring tasks together (different files):
Task: "T008 Integration tests in src/tests/http-chat.test.ts"
Task: "T009 Registry unit tests in src/tests/strategy-registry.test.ts"
```

## Parallel Example: User Story 2

```bash
# Both test files are independent:
Task: "T013 HTTP strategy/reflection tests in src/tests/http-chat.test.ts"
Task: "T014 selectStrategy tests in src/tests/strategy-registry.test.ts"
```

## Parallel Example: User Story 3

```bash
# Divide the error matrix across the same test file only if coordinated;
# otherwise write T018 then T019 sequentially.
Task: "T018 Validation-error integration tests"
Task: "T019 Timeout/500/concurrency integration tests"
```

---

## Implementation Strategy

### MVP First (US1 Only)

1. Complete Phase 1: Setup.
2. Complete Phase 2: Foundational.
3. Complete Phase 3: US1.
4. **STOP and VALIDATE**: `POST /chat` with only `message` returns `200` and exactly `answer`, `trace`, `metrics`.
5. Demo the MVP before adding selection/reflection and error hardening.

### Incremental Delivery

1. Setup + Foundational → shared schema, registry, service, and fake harness ready.
2. US1 → valid chat works; deploy/demo.
3. US2 → strategy and reflection selection; deploy/demo.
4. US3 → validation, timeout, and internal-error hardening; deploy/demo.
5. Polish → full suite, security review, quickstart validation.

### Parallel Team Strategy

1. One developer completes Setup + Foundational.
2. After Foundational, US1 is the critical path because US2/US3 extend the same controller.
3. Once US1 is committed, US2 and US3 can be split by test/error concern, but coordinate edits to `src/http/chat-controller.ts`.
4. Final polish runs after both branches merge.

---

## Notes

- [P] means different files and no dependency on an incomplete task.
- The fake registry in `src/tests/helpers/http-chat.ts` is the only execution dependency for tests; no OpenRouter, database, or `.env` is needed.
- Every `200` must serialize exactly `answer`, `trace`, and `metrics`.
- Every `400` and `422` must prove zero strategy executions.
- Commit after each task or logical group; keep `npm run typecheck` and `npm test` green.
