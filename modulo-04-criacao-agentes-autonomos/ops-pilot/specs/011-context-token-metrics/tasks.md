---
description: "Task list for context and token instrumentation"
---

# Tasks: Instrumentação de Contexto e Tokens

**Input**: Design documents from `/specs/011-context-token-metrics/`

**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/

**Tests**: Included because the feature specification explicitly requests tests ("Com testes"). Write each test task first and confirm it fails before the corresponding implementation task.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1, US2, US3)
- Every task includes an exact file path

## Path Conventions

- Single project: `src/`, `scripts/`, and `specs/` at repository root.
- Tests live in `src/tests/**`, never beside production code.
- Scripts live in `scripts/`.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Confirm the existing project baseline and prepare the two new locations.

- [X] T001 Verify the baseline gates pass from the existing `package.json` scripts: run `npm run typecheck` and `npm test`, record the initial test count, and confirm the worktree has no unrelated changes.
- [X] T002 [P] Create the `src/context/` directory for `src/context/tokens.ts` and confirm `scripts/` exists for `scripts/conversa-longa.sh`; no production code yet.

**Checkpoint**: Baseline is green and the new module/script locations exist.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Shared pure primitives and internal contracts required by every user story.

**⚠️ CRITICAL**: No user story implementation can begin until this phase is complete.

- [X] T003 [P] Create `src/context/tokens.ts` with `estimateTokens`, `estimateContextBreakdown`, `extractPromptTokens`, and `sumUsage`, plus the `ContextBreakdown`, `ContextBreakdownInput`, and `TokenUsage` types. Honor `data-model.md ContextBreakdown.system`, `data-model.md ContextBreakdown.history`, `data-model.md ContextBreakdown.memories`, `data-model.md ContextBreakdown.request`, `data-model.md ContextBreakdown.total`, `data-model.md ContextBreakdownInput.system`, `data-model.md ContextBreakdownInput.history`, `data-model.md ContextBreakdownInput.memories`, `data-model.md ContextBreakdownInput.request`, and `data-model.md TokenUsage.promptTokens`.
- [X] T004 [P] Extend `src/agents/strategy.ts` with optional `systemPrompt` on `ReasoningStrategy` and optional `usage` on `StrategyResult`, importing `TokenUsage` from `src/context/tokens.ts`. Honor `data-model.md ReasoningStrategy.systemPrompt` and `data-model.md StrategyResult.usage`.
- [X] T005 [P] Extract and export `normalizeMemories` in `src/agents/history.ts`, then reuse it inside `composePrompt` so only trimmed, non-empty facts are injected. Honor `data-model.md ContextBreakdownInput.memories` and `data-model.md ContextBreakdown.memories`.
- [X] T006 [P] Extend the deterministic test helpers: `src/tests/helpers/scripted-chat-model.ts` to propagate `usage_metadata` into `llmOutput.tokenUsage`, `src/tests/helpers/http-chat.ts` to accept `usage` and `systemPrompt` in fake strategies, and `src/tests/helpers/scripted-critic.ts` to accept optional `usage`. Honor `data-model.md TokenUsage.promptTokens` and `data-model.md ReasoningStrategy.systemPrompt`.

**Checkpoint**: Shared primitives compile and existing tests stay green.

---

## Phase 3: User Story 1 - Saber o consumo real de prompt em cada turno (Priority: P1) 🎯 MVP

**Goal**: Expose the real `promptTokens` consumed by all model calls in a chat turn, without using estimates.

**Independent Test**: Run `node --import tsx --test src/tests/token-usage.test.ts src/tests/chat-token-metrics.test.ts` and verify aggregation across calls, `null` when absent, partial usage, `0` preservation, and concurrent isolation.

### Tests for User Story 1

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation.**

- [X] T007 [P] [US1] Add `src/tests/token-usage.test.ts` covering `extractPromptTokens` precedence and invalid values, `CountingCallbackHandler` accumulation, `0` preservation, and `sumUsage` for null/partial values. Honor `data-model.md TokenUsage.promptTokens`.
- [X] T008 [P] [US1] Add usage propagation cases to `src/tests/react.test.ts` using `ScriptedChatModel` responses with `usage_metadata` and assert `result.usage.promptTokens`.
- [X] T009 [P] [US1] Add `sumUsage` and reflection aggregation cases to `src/tests/reflection.test.ts`, including base + critic + regeneration and approved-first-answer flows. Honor `data-model.md TokenUsage.promptTokens` and `data-model.md StrategyResult.usage`.
- [X] T010 [P] [US1] Add a model-backed usage case to `src/tests/plan-and-execute.test.ts` that drives planner/executor/replanner with `ScriptedChatModel` and asserts the aggregated `result.usage.promptTokens`. Honor `data-model.md StrategyResult.usage`.
- [X] T011 [P] [US1] Add `src/tests/chat-token-metrics.test.ts` integration cases for `/chat`: one call, multiple calls, absent usage, partial usage, `0`, concurrency isolation, and error responses without metrics. Honor `data-model.md ChatMetrics.promptTokens`.

### Implementation for User Story 1

- [X] T012 [US1] Extend `CountingCallbackHandler` in `src/agents/metrics.ts` to implement `handleLLMEnd`, accumulate `promptTokens`, track `usageObserved`, ignore invalid values, and expose `usage(): TokenUsage`. Honor `data-model.md TokenUsage.promptTokens`.
- [X] T013 [P] [US1] Return `usage: counter.usage()` from `createReactStrategy` in `src/agents/react.ts`. Honor `data-model.md StrategyResult.usage`.
- [X] T014 [P] [US1] Return `usage: counter.usage()` from `createPlanAndExecuteStrategy` in `src/agents/plan-and-execute.ts`. Honor `data-model.md StrategyResult.usage`.
- [X] T015 [US1] Add `usage` to `ModelCritic` and combine base, critic, and regenerated usages with `sumUsage` in `withReflection` in `src/agents/reflection.ts`. Honor `data-model.md TokenUsage.promptTokens` and `data-model.md StrategyResult.usage`.
- [X] T016 [US1] Add `promptTokens: number | null` to `ChatMetrics` in `src/services/chat-service.ts` and map `result.usage?.promptTokens ?? null` into the response, leaving `llmCalls`, `latencyMs`, and `historyMessages` untouched. Honor `data-model.md ChatMetrics.promptTokens`, `data-model.md ChatMetrics.llmCalls`, `data-model.md ChatMetrics.latencyMs`, `data-model.md ChatMetrics.historyMessages`, and `data-model.md TokenUsage.promptTokens`.
- [X] T017 [P] [US1] Update exact metrics assertions in `src/tests/http-chat.test.ts` to include `promptTokens`.
- [X] T018 [P] [US1] Update exact metrics assertions in `src/tests/chat-history.test.ts` to include `promptTokens`.
- [X] T019 [P] [US1] Update the exact metric-key assertion in `src/tests/learning-chat.test.ts` to include `promptTokens`.

**Checkpoint**: US1 is independently functional: `/chat` reports real `promptTokens`, `null`, partial, `0`, and isolated concurrent values.

---

## Phase 4: User Story 2 - Entender quais fontes compõem o contexto (Priority: P2)

**Goal**: Expose `contextBreakdown` with `system`, `history`, `memories`, `request`, and `total`, estimated deterministically by source.

**Independent Test**: Run `node --import tsx --test src/tests/tokens.test.ts src/tests/chat-context-breakdown.test.ts` and verify each source, zero fields, total equality, normalization, and no content leakage.

**Dependency note**: US2 core unit tests depend only on Phase 2. The `/chat` integration depends on US1's `ChatMetrics` contract in `src/services/chat-service.ts`; implement US2 after US1 to avoid conflicting edits to that file.

### Tests for User Story 2

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation.**

- [X] T020 [P] [US2] Add `src/tests/tokens.test.ts` for `estimateTokens` boundaries and `estimateContextBreakdown` with absent sources, each isolated source, combined sources, and `total` equality. Honor `data-model.md ContextBreakdown.system`, `data-model.md ContextBreakdown.history`, `data-model.md ContextBreakdown.memories`, `data-model.md ContextBreakdown.request`, `data-model.md ContextBreakdown.total`, `data-model.md ContextBreakdownInput.system`, `data-model.md ContextBreakdownInput.history`, `data-model.md ContextBreakdownInput.memories`, and `data-model.md ContextBreakdownInput.request`.
- [X] T021 [P] [US2] Add `src/tests/chat-context-breakdown.test.ts` integration cases for `/chat`: request-only, history, memories, system prompt, zero fields, deterministic totals, and no prompt/fact/message leakage. Honor `data-model.md ChatMetrics.contextBreakdown`, `data-model.md ContextBreakdown.system`, `data-model.md ContextBreakdown.history`, `data-model.md ContextBreakdown.memories`, `data-model.md ContextBreakdown.request`, and `data-model.md ContextBreakdown.total`.
- [X] T022 [P] [US2] Add `normalizeMemories` cases to `src/tests/history.test.ts`, covering trim, empty facts, order preservation, immutability, and consistency with `composePrompt`. Honor `data-model.md ContextBreakdownInput.memories` and `data-model.md ContextBreakdown.memories`.

### Implementation for User Story 2

- [X] T023 [P] [US2] Expose `systemPrompt: options.prompt ?? SYSTEM_PROMPT` from `createReactStrategy` in `src/agents/react.ts`. Honor `data-model.md ReasoningStrategy.systemPrompt`.
- [X] T024 [P] [US2] Expose `systemPrompt: PLANNER_PROMPT` from `createPlanAndExecuteStrategy` in `src/agents/plan-and-execute.ts`. Honor `data-model.md ReasoningStrategy.systemPrompt`.
- [X] T025 [US2] Inherit `strategy.systemPrompt` in the decorated strategy returned by `withReflection` in `src/agents/reflection.ts`. Honor `data-model.md ReasoningStrategy.systemPrompt`.
- [X] T026 [US2] Add `contextBreakdown: ContextBreakdown` to `ChatMetrics` in `src/services/chat-service.ts` and compute it with `estimateContextBreakdown` using `strategy.systemPrompt`, loaded history contents, `normalizeMemories` over recalled facts, and the normalized request. Honor `data-model.md ChatMetrics.contextBreakdown`, `data-model.md ContextBreakdown.system`, `data-model.md ContextBreakdown.history`, `data-model.md ContextBreakdown.memories`, `data-model.md ContextBreakdown.request`, `data-model.md ContextBreakdown.total`, `data-model.md ContextBreakdownInput.system`, `data-model.md ContextBreakdownInput.history`, `data-model.md ContextBreakdownInput.memories`, and `data-model.md ContextBreakdownInput.request`.
- [X] T027 [P] [US2] Update exact metrics assertions in `src/tests/http-chat.test.ts` to include the full `contextBreakdown`.
- [X] T028 [P] [US2] Update exact metrics assertions in `src/tests/chat-history.test.ts` to include the full `contextBreakdown`.
- [X] T029 [P] [US2] Update the exact metric-key assertion in `src/tests/learning-chat.test.ts` to include `contextBreakdown`.

**Checkpoint**: US2 is independently functional at the unit level and the `/chat` metrics contract now exposes both `promptTokens` and `contextBreakdown`.

---

## Phase 5: User Story 3 - Acompanhar o crescimento do contexto em uma conversa longa (Priority: P3)

**Goal**: Provide `scripts/conversa-longa.sh` to run N chat turns in one conversation and print `promptTokens` per turn.

**Independent Test**: Run `node --import tsx --test src/tests/conversa-longa-script.test.ts` and verify exactly N stdout lines, `n/a`, same `conversationId` reuse, and non-zero exits for contract failures.

**Dependency note**: US3 needs US1's `metrics.promptTokens` and is independent of US2's breakdown.

### Tests for User Story 3

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation.**

- [X] T030 [P] [US3] Add `src/tests/conversa-longa-script.test.ts` with a local `node:http` stub for `POST /chat`, executing `scripts/conversa-longa.sh` via `execFile("bash", ...)`. Cover N lines, `n/a`, same conversation reuse, HTTP `500`, invalid JSON, missing `conversationId`, missing `metrics.promptTokens`, and invalid `TURNS`. Honor `data-model.md LongConversationRun.baseUrl`, `data-model.md LongConversationRun.turns`, `data-model.md LongConversationRun.conversationId`, and `data-model.md LongConversationRun.userId`.

### Implementation for User Story 3

- [X] T031 [US3] Create executable `scripts/conversa-longa.sh` with `set -euo pipefail`, `BASE_URL` default `http://localhost:3000`, `TURNS` default `8`, `TURNS >= 1` validation, `jq`/`curl` checks, fixed `userId`, conversation reuse, `turno <n>: promptTokens=<valor>` stdout, `n/a` for null, and stderr errors. Honor `data-model.md LongConversationRun.baseUrl`, `data-model.md LongConversationRun.turns`, `data-model.md LongConversationRun.conversationId`, and `data-model.md LongConversationRun.userId`.
- [X] T032 [US3] Make `scripts/conversa-longa.sh` executable, verify `bash -n scripts/conversa-longa.sh`, and confirm the script does not read `.env` or print secrets.

**Checkpoint**: US3 is independently functional: the script prints one line per turn and fails safely outside the contract.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Final gates, compatibility, privacy, and documentation.

- [X] T033 [P] Run `npm run typecheck` and `npm test` from `package.json`; fix all regressions and confirm the suite is green.
- [X] T034 [P] Run the targeted tests from `scripts/conversa-longa.sh` and `src/tests/conversa-longa-script.test.ts`, plus a manual `TURNS=3` run against a local stub or server; confirm stdout format and `n/a`.
- [X] T035 [P] Review `src/services/chat-service.ts` and `scripts/conversa-longa.sh` for privacy: metrics expose only integers, no prompt/fact/message/tool output, and the script never reads `.env` or prints secrets.
- [X] T036 [P] Confirm compatibility: `src/arena.ts`, `src/bench.ts`, `src/mcp/server.ts`, and `data/` remain unchanged; existing metrics fields are preserved.
- [X] T037 [P] Update `specs/011-context-token-metrics/quickstart.md` with the final observed validation results and any run-specific notes.
- [X] T038 Run the final full gate from `package.json` (`npm run typecheck` and `npm test`) after all changes and record the final task completion state.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies; can start immediately.
- **Foundational (Phase 2)**: Depends on Setup; blocks all user stories.
- **User Story 1 (Phase 3)**: Depends on Foundational; no dependency on other stories.
- **User Story 2 (Phase 4)**: Core unit work depends on Foundational; the `/chat` integration depends on US1's `ChatMetrics` edit in `src/services/chat-service.ts`.
- **User Story 3 (Phase 5)**: Depends on Foundational and US1's `metrics.promptTokens`; independent of US2.
- **Polish (Phase 6)**: Depends on all completed user stories.

### User Story Dependencies

- **US1 (P1)**: Can start after Foundational; no other story dependency.
- **US2 (P2)**: Unit tests can start after Foundational; implementation of `systemPrompt` and `ChatMetrics.contextBreakdown` should follow US1 to avoid conflicting edits to `react.ts`, `plan-and-execute.ts`, `reflection.ts`, and `chat-service.ts`.
- **US3 (P3)**: Can start after US1; does not need US2.

### Within Each User Story

- Tests first; confirm they fail before implementation.
- Shared types/primitives before callback and strategy changes.
- Callback before strategies return `usage`.
- Strategies before `chat-service` maps `promptTokens`.
- Breakdown primitives and normalized memories before `chat-service` maps `contextBreakdown`.
- Script test before script implementation.

### Parallel Opportunities

- Setup: T001 and T002 can run in parallel.
- Foundational: T003, T004, T005, and T006 target different files and can run in parallel.
- US1 tests: T007, T008, T009, T010, and T011 target different test files and can run in parallel.
- US1 implementation: T013 and T014 target different strategy files and can run in parallel after T012.
- US1 test assertion updates: T017, T018, and T019 target different files and can run in parallel after T016.
- US2 tests: T020, T021, and T022 target different test files and can run in parallel.
- US2 implementation: T023 and T024 target different strategy files and can run in parallel after T004.
- US2 assertion updates: T027, T028, and T029 target different files and can run in parallel after T026.
- Polish: T033 through T037 can run in parallel after all stories; T038 is the final sequential gate.

---

## Parallel Example: User Story 1

```bash
# Launch all US1 tests together:
Task: "Add src/tests/token-usage.test.ts"
Task: "Add usage cases to src/tests/react.test.ts"
Task: "Add reflection usage cases to src/tests/reflection.test.ts"
Task: "Add model usage case to src/tests/plan-and-execute.test.ts"
Task: "Add src/tests/chat-token-metrics.test.ts"

# After T012, launch the strategy changes together:
Task: "Return usage from src/agents/react.ts"
Task: "Return usage from src/agents/plan-and-execute.ts"
```

## Parallel Example: User Story 2

```bash
# Launch all US2 tests together:
Task: "Add src/tests/tokens.test.ts"
Task: "Add src/tests/chat-context-breakdown.test.ts"
Task: "Add normalizeMemories cases to src/tests/history.test.ts"

# After T004, launch the strategy prompt exposure together:
Task: "Expose systemPrompt in src/agents/react.ts"
Task: "Expose systemPrompt in src/agents/plan-and-execute.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup.
2. Complete Phase 2: Foundational.
3. Complete Phase 3: User Story 1.
4. **STOP and VALIDATE**: run the US1 independent tests and inspect `/chat` metrics.
5. Deliver the real `promptTokens` MVP. US2 completes the full additive metrics contract.

### Incremental Delivery

1. Setup + Foundational → shared primitives ready.
2. US1 → real `promptTokens`, null/partial/concurrency behavior → validate.
3. US2 → `contextBreakdown` by source and system prompt exposure → validate.
4. US3 → `conversa-longa.sh` validation script → validate.
5. Polish → full gates, privacy, compatibility, and documentation.

### Parallel Team Strategy

1. Team completes Setup + Foundational together.
2. After Foundational:
   - Developer A: US1 (usage real and chat metrics).
   - Developer B: US2 unit primitives and tests; coordinate `chat-service.ts` after US1.
   - Developer C: US3 script test and implementation after US1.
3. Merge in priority order because US2 and US3 share the `/chat` metrics contract with US1.

---

## Notes

- `[P]` tasks touch different files and can run concurrently.
- `[US1]`, `[US2]`, `[US3]` labels map tasks to the user stories in `spec.md`.
- Every constrained field from `data-model.md` is cited in at least one implementing task.
- Tests are required by the specification; keep `npm run typecheck` and `npm test` green after each phase.
- Do not read `.env`, commit secrets, persist metrics, or change arena/bench/MCP behavior.
- Commit after each logical group; keep changes small and reversible.
