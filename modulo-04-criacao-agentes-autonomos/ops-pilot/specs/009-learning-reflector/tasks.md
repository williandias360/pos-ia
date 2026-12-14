# Tasks: Reflector de Aprendizado

**Input**: Design documents from `/specs/009-learning-reflector/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`

**Tests**: Required by the project constitution (principle 4). Tests must be written first and fail before the corresponding implementation.

**Organization**: Tasks are grouped by user story. `data-model.md` is the canonical source for field constraints; citations below use the exact `Entity.field` form.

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

**Purpose**: Shared types, pure fact normalization, per-turn context, and test doubles required by every story.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [x] T002 [P] Write failing unit tests for `normalizeLearnedFact` in `src/tests/learning-fact.test.ts` covering trim, empty/non-string, multiline, 500 and 501 characters; cite `data-model.md` (`LearnedFact.fact`).
- [x] T003 [P] Write failing unit tests for the `AsyncLocalStorage` turn context in `src/tests/learning-turn-context.test.ts` covering creation, read inside async calls, and isolation between concurrent turns; cite `data-model.md` (`LearningTurn.forgetUsed`, `ChatTurnContext.userId`, `ChatTurnContext.turn`).
- [x] T004 [P] Implement `learningDecisionSchema`, `LearningDecision`, `LearningRequest`, `LearningResult`, and `LearningStatus` in `src/learning/contracts.ts`; cite `data-model.md` (`LearningDecision.hasLearning`, `LearningDecision.fact`, `LearningRequest.userId`, `LearningRequest.message`, `LearningResult.status`, `LearningResult.created`).
- [x] T005 [P] Implement `LearningOutputError` in `src/learning/errors.ts` with a generic public message that never contains the user message or candidate fact.
- [x] T006 [P] Implement `normalizeLearnedFact` and `MAX_LEARNED_FACT_LENGTH` in `src/learning/fact.ts`; cite `data-model.md` (`LearnedFact.fact`).
- [x] T007 [P] Implement `createLearningTurn`, `runWithChatTurn`, and `getChatTurnContext` in `src/learning/turn-context.ts` using `AsyncLocalStorage`; cite `data-model.md` (`LearningTurn.forgetUsed`, `ChatTurnContext.userId`, `ChatTurnContext.turn`).
- [x] T008 [P] Add `FakeLearningEvaluator` and `FakeLearningScheduler` in `src/tests/helpers/learning.ts` for deterministic service and HTTP tests; cite `data-model.md` (`LearningRequest.userId`, `LearningRequest.message`).

**Checkpoint**: Foundation ready — user stories can start.

---

## Phase 3: User Story 1 — Aprender fatos duráveis após a resposta (Priority: P1) 🎯 MVP

**Goal**: After a successful chat turn with `userId`, evaluate only the last user message with `withStructuredOutput({ hasLearning, fact })`, write a durable fact asynchronously, and keep the response unchanged.

**Independent Test**: With a scripted evaluator returning `hasLearning: true` and a fact, send a chat request with `userId`; assert the `200` response returns before the learning completes, the response contract is unchanged, and exactly one `remember` call receives the fact. Repeat without `userId` and assert no evaluation and no write.

### Tests for User Story 1

- [x] T009 [P] [US1] Write failing evaluator tests in `src/tests/learning-evaluator.test.ts` for valid decisions, invalid output, last-user-message-only input, and prompt rules/examples; cite `data-model.md` (`LearningDecision.hasLearning`, `LearningDecision.fact`).
- [x] T010 [P] [US1] Write failing service tests in `src/tests/learning-service.test.ts` for `learned`, `not_learned`, `duplicate`, evaluator failure, memory failure, and non-blocking `schedule`; cite `data-model.md` (`LearningRequest.userId`, `LearningRequest.message`, `LearningResult.status`, `LearningResult.created`, `LearnedFact.userId`, `LearnedFact.fact`, `LearnedFact.createdAt`, `Memory.userId`, `Memory.fact`).
- [x] T011 [P] [US1] Write failing HTTP tests in `src/tests/learning-chat.test.ts` for one schedule with `userId`, none without `userId`, none on strategy error/timeout, scheduler failure not breaking `200`, and the unchanged response keys; cite `data-model.md` (`ChatTurnContext.userId`, `LearningTurn.forgetUsed`).

### Implementation for User Story 1

- [x] T012 [P] [US1] Implement `ModelLearningEvaluator` in `src/learning/evaluator.ts` using `llm.withStructuredOutput(learningDecisionSchema, { name: "learning" })` and `safeParse`; cite `data-model.md` (`LearningDecision.hasLearning`, `LearningDecision.fact`).
- [x] T013 [US1] Implement `createLearningService`, `evaluate`, and `schedule` in `src/learning/service.ts`, including fact normalization, `hasLearning` handling, `remember`, status mapping, and contained failures; cite `data-model.md` (`LearningRequest.userId`, `LearningRequest.message`, `LearningResult.status`, `LearningResult.created`, `LearnedFact.userId`, `LearnedFact.fact`, `LearnedFact.createdAt`, `Memory.userId`, `Memory.fact`). Depends on T006 and T012.
- [x] T014 [US1] Update `src/services/chat-service.ts` to create a `LearningTurn`, run the strategy inside `runWithChatTurn` when `userId` exists, and call `learning?.schedule` only after a successful append; cite `data-model.md` (`ChatTurnContext.userId`, `LearningTurn.forgetUsed`, `LearningRequest.userId`, `LearningRequest.message`). Depends on T007 and T013.
- [x] T015 [US1] Update `src/http/chat-controller.ts` and `src/http/server.ts` to accept an optional `LearningScheduler`, pass it to `runChat`, and compose `createLearningService` with the chat model in `startServer`; cite `data-model.md` (`LearningRequest.userId`, `LearningRequest.message`). Depends on T013.
- [x] T016 [US1] Refactor `createRuntimeRegistry` in `src/http/server.ts` to accept optional `{ llm, memoryStore }`, and create one `llm` and one `memoryStore` in `startServer` without changing arena/bench behavior; cite `data-model.md` (`Memory.userId`).
- [x] T017 [P] [US1] Add a learned-fact-then-recall integration test in `src/tests/learning-recall.test.ts` using `SqliteMemoryStore` with `":memory:"` and deterministic fake embeddings; cite `data-model.md` (`LearnedFact.fact`, `Memory.fact`). Depends on T013.

**Checkpoint**: US1 is independently functional and is the MVP.

---

## Phase 4: User Story 2 — Não aprender pedidos pontuais nem segredos (Priority: P2)

**Goal**: Reject transient requests and secrets even when the evaluator says `hasLearning: true`, and contain all validation/model/memory failures without affecting the chat.

**Independent Test**: Run the evaluator with controlled outputs for a transient request, a secret, an empty fact, a multiline fact, and an oversized fact; assert nothing is written and the chat remains successful. Simulate evaluator and memory failures; assert no unhandled rejection escapes.

### Tests for User Story 2

- [x] T018 [P] [US2] Write failing `containsSecret` tests in `src/tests/learning-secrets.test.ts` covering password, token/API key, private key, credential, session cookie, Bearer/Basic, JWT, known prefixes, credential connection strings, and high-entropy tokens, plus common facts that must pass; cite `data-model.md` (`LearnedFact.fact`).
- [x] T019 [P] [US2] Extend `src/tests/learning-service.test.ts` with `secret` → no `remember`, empty/multiline/501 → `not_learned`, evaluator/memory failure → `failed`, and no fact/message/secret in the result or error text; cite `data-model.md` (`LearningResult.status`, `LearnedFact.fact`).

### Implementation for User Story 2

- [x] T020 [P] [US2] Implement `containsSecret` and the high-entropy helper in `src/learning/secrets.ts`; cite `data-model.md` (`LearnedFact.fact`).
- [x] T021 [US2] Integrate `containsSecret` into `src/learning/service.ts` after fact normalization and before `remember`; cite `data-model.md` (`LearningResult.status`, `LearnedFact.fact`). Depends on T013 and T020.
- [x] T022 [P] [US2] Harden the system prompt in `src/learning/evaluator.ts` with explicit durable/transient/secret rules and examples; cite `data-model.md` (`LearningDecision.hasLearning`, `LearningDecision.fact`). Depends on T012.
- [x] T023 [US2] Extend `src/tests/learning-evaluator.test.ts` to assert the prompt content and that invalid structured output produces no write and no content leak; cite `data-model.md` (`LearningDecision.hasLearning`, `LearningDecision.fact`). Depends on T022.

**Checkpoint**: US1 and US2 are independently functional.

---

## Phase 5: User Story 3 — Esquecer uma preferência aprendida (Priority: P3)

**Goal**: Provide `forget_preference` to the chat strategies. The tool removes all exact normalized matches for the current turn's `userId`, never crosses users, returns `{ removed, removedCount }`, and prevents learning in that turn.

**Independent Test**: Seed the same preference for `user-a` and `user-b`. Invoke the tool inside a turn for `user-a` with a case/bullet/spacing variant of the fact; assert only `user-a` loses the memory, `user-b` remains, the result reports the count, a second call is idempotent, and the turn does not schedule learning.

### Tests for User Story 3

- [x] T024 [US3] Write failing tests for `normalizeFactForComparison` and `factsMatch` in `src/tests/memory-forget-fact.test.ts` covering trim, bullet, collapsed spaces, case, and non-matches; cite `data-model.md` (`Memory.fact`, `ForgetPreferenceInput.fact`).
- [x] T025 [US3] Extend `src/tests/memory-forget-fact.test.ts` with SQLite `forgetByFact` cases for exact match, all duplicate matches, cross-user isolation, idempotency, and no match; cite `data-model.md` (`MemoryStore.forgetByFact`, `ForgetByFactResult.removed`, `ForgetByFactResult.removedCount`, `Memory.userId`, `Memory.fact`).
- [x] T026 [P] [US3] Write failing tool tests in `src/tests/forget-preference-tool.test.ts` for schema/description, exact match, no `userId`, memory failure, cross-user isolation, and `turn.forgetUsed`; cite `data-model.md` (`ForgetPreferenceInput.fact`, `ForgetPreferenceResult.removed`, `ForgetPreferenceResult.removedCount`, `LearningTurn.forgetUsed`, `ChatTurnContext.userId`).
- [x] T027 [P] [US3] Extend `src/tests/learning-chat.test.ts` with a forget-in-turn scenario asserting no learning schedule, a `200` response, and the fact removed; cite `data-model.md` (`LearningTurn.forgetUsed`, `ChatTurnContext.userId`, `LearningRequest.userId`).

### Implementation for User Story 3

- [x] T028 [P] [US3] Implement `normalizeFactForComparison` and `factsMatch` in `src/memory/fact.ts`; cite `data-model.md` (`Memory.fact`, `ForgetPreferenceInput.fact`).
- [x] T029 [P] [US3] Extend `src/memory/memory-store.ts` with `ForgetByFactResult` and `MemoryStore.forgetByFact`; cite `data-model.md` (`MemoryStore.forgetByFact`, `ForgetByFactResult.removed`, `ForgetByFactResult.removedCount`, `Memory.userId`, `Memory.fact`).
- [x] T030 [US3] Implement `forgetByFact` in `src/memory/sqlite-memory-store.ts` with `BEGIN IMMEDIATE`, exact normalized comparison, deletion of all matches, and `COMMIT`/`ROLLBACK`; cite `data-model.md` (`MemoryStore.forgetByFact`, `ForgetByFactResult.removed`, `ForgetByFactResult.removedCount`, `Memory.userId`, `Memory.fact`). Depends on T028 and T029.
- [x] T031 [US3] Extend `FakeMemoryStore` in `src/tests/helpers/memory-store.ts` with `forgetByFact`, duplicate seeding, and call recording; cite `data-model.md` (`MemoryStore.forgetByFact`, `ForgetByFactResult.removed`, `ForgetByFactResult.removedCount`, `Memory.userId`, `Memory.fact`). Depends on T029.
- [x] T032 [P] [US3] Implement `createMemoryTools` and `forget_preference` in `src/agents/memory-tools.ts`, reading `getChatTurnContext()`, marking `turn.forgetUsed`, and returning `{ removed, removedCount }` on success or failure; cite `data-model.md` (`ForgetPreferenceInput.fact`, `ForgetPreferenceResult.removed`, `ForgetPreferenceResult.removedCount`, `LearningTurn.forgetUsed`, `ChatTurnContext.userId`). Depends on T029.
- [x] T033 [US3] Update `src/services/chat-service.ts` to skip learning when `turn.forgetUsed` is true; cite `data-model.md` (`LearningTurn.forgetUsed`). Depends on T014 and T032.
- [x] T034 [US3] Update `createRuntimeRegistry` in `src/http/server.ts` to append `createMemoryTools(memoryStore)` when a memory store is provided; cite `data-model.md` (`MemoryStore.forgetByFact`, `ChatTurnContext.userId`). Depends on T016 and T032.
- [x] T035 [US3] Extend `src/tests/forget-preference-tool.test.ts` to assert the runtime registry exposes `forget_preference` only with a memory store and that `createAgentTools`, arena, bench, and MCP remain unchanged; cite `data-model.md` (`MemoryStore.forgetByFact`). Depends on T026 and T034.

**Checkpoint**: All three user stories are independently functional.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Validate privacy, compatibility, documentation, and the full suite.

- [x] T036 [P] Update `specs/009-learning-reflector/quickstart.md` with the final test count, executed offline scenarios, and the learned-then-recall/forget results.
- [x] T037 [P] Update `specs/009-learning-reflector/plan.md` Phase Status to mark Phase 2 and Phase 3 complete after implementation.
- [x] T038 [P] Audit `src/learning/`, `src/agents/memory-tools.ts`, and `src/services/chat-service.ts` for message/fact/secret logging, generic error messages, and confirm no `.env` reads.
- [x] T039 [P] Verify no production changes in `src/arena.ts`, `src/bench.ts`, or `src/mcp/`, and run the existing MCP/arena/bench tests to confirm compatibility.
- [x] T040 Run `npm run typecheck` and `npm test`; fix regressions and confirm the suite creates no `data/` files, makes no network calls, and downloads no model.
- [x] T041 Run the offline quickstart scenarios for normalization/secrets, service statuses, `forgetByFact`, tool scoping, and chat scheduling; record the observed output.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies.
- **Foundational (Phase 2)**: Depends on Setup; blocks all user stories.
- **US1 (Phase 3)**: Depends on Foundational. No dependency on US2/US3.
- **US2 (Phase 4)**: Depends on Foundational and integrates with US1's service/evaluator, but its tests can run independently.
- **US3 (Phase 5)**: Depends on Foundational; the chat-skip behavior integrates with US1's `runChat`.
- **Polish (Phase 6)**: Depends on all desired stories.

### User Story Dependencies

- **US1**: First deliverable and MVP. No story dependency.
- **US2**: Can start after Foundational; its secret barrier is applied to the US1 service when both exist.
- **US3**: Can start after Foundational; its `forgetUsed` skip is wired into the US1 chat path when both exist.

### Within Each User Story

1. Write tests and confirm they fail.
2. Implement pure helpers/contracts.
3. Implement services/tools.
4. Integrate HTTP/runtime.
5. Run the story's independent test and the full suite.

### Parallel Opportunities

- T002/T003 (foundation tests) and T004-T008 (independent foundation files) can run in parallel.
- US1: T009/T010/T011 (tests) can run in parallel; T012-T017 touch different files except the `src/http/server.ts` sequence T015/T016.
- US2: T018/T019 (tests) and T020/T022 (different production files) can run in parallel; T021/T023 integrate afterward.
- US3: T024/T025 share `src/tests/memory-forget-fact.test.ts` and must be sequential; T026/T027 can run in parallel with them. T028/T029 are independent files; T030-T032 depend on them; T033-T035 integrate afterward.
- Polish T036-T039 are independent files/checks and can run in parallel.

---

## Parallel Example: User Story 1

```bash
# Tests first (different files):
Task: "T009 evaluator tests in src/tests/learning-evaluator.test.ts"
Task: "T010 service tests in src/tests/learning-service.test.ts"
Task: "T011 HTTP tests in src/tests/learning-chat.test.ts"

# Independent implementation files:
Task: "T012 ModelLearningEvaluator in src/learning/evaluator.ts"
Task: "T017 learned-then-recall test in src/tests/learning-recall.test.ts"
```

## Parallel Example: User Story 3

```bash
# After T028/T029:
Task: "T030 forgetByFact in src/memory/sqlite-memory-store.ts"
Task: "T031 FakeMemoryStore.forgetByFact in src/tests/helpers/memory-store.ts"
Task: "T032 forget_preference in src/agents/memory-tools.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup.
2. Complete Phase 2: Foundational.
3. Complete Phase 3: US1.
4. **STOP and VALIDATE**: run `src/tests/learning-evaluator.test.ts`, `src/tests/learning-service.test.ts`, `src/tests/learning-chat.test.ts`, and `src/tests/learning-recall.test.ts`.
5. Deploy/demo the asynchronous durable-fact learning.

### Incremental Delivery

1. Setup + Foundational → shared contracts and turn context ready.
2. US1 → learn durable facts asynchronously (MVP).
3. US2 → reject transient requests and secrets.
4. US3 → forget preferences and suppress learning in forget turns.
5. Polish → privacy audit, compatibility, quickstart, full suite.

### Parallel Team Strategy

1. Team completes Setup + Foundational together.
2. After Foundational:
   - Developer A: US1 evaluator/service/chat.
   - Developer B: US2 secret barrier and prompt hardening.
   - Developer C: US3 comparison, store, and tool.
3. Integrate at the chat/runtime boundaries (T014/T033/T034) and run the full suite.

---

## Notes

- `[P]` tasks use different files and have no incomplete dependency.
- Every implementing task cites the canonical field definitions in `data-model.md`; do not duplicate or contradict those constraints.
- Tests must fail before implementation and stay in `src/tests/**`.
- No task may commit secrets, read `.env`, or call the network/model during tests.
- Commit after each task or logical group, keeping typecheck and tests green.
