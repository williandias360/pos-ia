---
description: "Task list for history summarization (pruning)"
---

# Tasks: Sumarização de Histórico (Pruning)

**Input**: Design documents from `/specs/012-history-summarizer/`

**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/

**Tests**: Included because the feature specification explicitly requests tests ("Com teste fake"). Write each test task first and confirm it fails before the corresponding implementation task.

**User-provided prompt**: Use the `SUMMARIZER_PROMPT` supplied in the implementation request, correcting obvious Portuguese typos while preserving its meaning: compress to at most 150 tokens; preserve decisions, established facts (names, dates, deadlines, preferences), open/resolved incidents, and open items; discard greetings/social chat; incorporate a previous summary; return only terse bullet points.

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

**Purpose**: Confirm the existing project baseline and prepare new module locations.

- [X] T001 Verify the baseline gates from `package.json`: `npm run typecheck` and `npm test` passed with 401 tests; note existing uncommitted work for feature 011 rather than altering or discarding it.
- [X] T002 Create the `src/types/` directory for `src/types/summarize-events.ts`; no production code yet.

**Checkpoint**: Baseline is green and the new module/script locations exist.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Shared primitives, DDL, error types, and event infrastructure required by every user story.

**⚠️ CRITICAL**: No user story implementation can begin until this phase is complete.

- [X] T003 [P] Add `SummarizeEvent` interface to `src/types/summarize-events.ts`: `{ type: "summarize"; conversationId: string; messageCount: number; tokenEstimate: number; createdAt: string }`. Honor `data-model.md SummarizeEvent.type`, `data-model.md SummarizeEvent.conversationId`, `data-model.md SummarizeEvent.messageCount`, `data-model.md SummarizeEvent.tokenEstimate`, and `data-model.md SummarizeEvent.createdAt`.
- [X] T004 [P] Emit `emitSummarize()` function in `src/types/summarize-events.ts` that writes JSON Lines to stdout (`process.stdout.write`) and calls optional callback `onEmit?(event: SummarizeEvent)` when injected; never emits content from messages or secrets. Honor `data-model.md SummarizeEvent` constraints and `contracts/summarize-event.md` payload contract.
- [X] T005 [P] Create `SummarizationFailedError` class in `src/agents/errors.ts` extending `Error` with property `code: "SUMMARIZATION_FAILED"` and `message` describing graceful fallback; imported by service layer. Honor `data-model.md ConversationSummary` resilience requirements.
- [X] T006 [P] Extend `FakeConversationStore` in `src/tests/helpers/conversation-store.ts` with two new methods: `getConversationTotalMessages(conversationId: string): number` counting rows appended, and `getLastSummary(conversationId: string): { text: string; createdAt: string; tokenEstimate: number } | undefined` reading from an in-memory Map keyed by conversation ID; seed method `seedWithTurns(store, turns, extraContent?)`. Honor `data-model.md ConversationSummary.conversationId` (unique per row).
- [X] T007 [P] Add DDL idempotente em `src/store/sqlite-conversation-store.ts`: criar tabela `conversation_summaries` com chave primária por conversa e watermark `through_sequence`, sem alterar linhas de `conversations`. Honor `data-model.md ConversationSummary.conversationId`, `data-model.md ConversationSummary.text`, `data-model.md ConversationSummary.createdAt`, `data-model.md ConversationSummary.tokenEstimate`, and `data-model.md ConversationSummary.throughSequence`.

**Checkpoint**: Shared primitives compile, DDL exists, tests helper methods available, error class defined. Existing tests stay green.

---

## Phase 3: User Story 1 - Conversas longas não sobrecarregam o modelo sem perder memória útil (Priority: P1) 🎯 MVP

**Goal**: Detect overflow after 8 messages leave the window, generate merged summary (~150 tokens preserving facts > pending items > decisions > patterns), persist in `conversation_summaries`, inject into prompt context, emit `"summarize"` event. Never regenerate on subsequent requests to same conversation without new exchanges.

**Independent Test**: Run `node --import tsx --test src/tests/history-summary.test.ts src/tests/chat-context-summary.test.ts` — seed 20+ messages in FakeConversationStore, invoke runChat 9th turn, verify summary persisted, injected in context, correct merge behavior, and zero regeneration on 10th turn.

### Tests for User Story 1

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation.**

- [X] T008 [P] [US1] Add `src/tests/history-summary.test.ts` covering: no generation before 8 messages are displaced, all displaced messages included, output capped near 150 tokens, previous summary incorporated, no repeat before another 8 displaced messages, graceful failure/timeout, secret redaction, and concurrency emits once. Honor `data-model.md ConversationSummary.text`, `data-model.md ConversationSummary.conversationId`, `data-model.md ConversationSummary.throughSequence`, and `contracts/summarize-event.md` emit contract.
- [X] T009 [P] [US1] Add `src/tests/chat-context-summary.test.ts` verifying `composePrompt` prefixes `[Resumo da conversa anterior]`, keeps the active 8-message window, and includes the persisted summary in `/chat` input. Honor `data-model.md ConversationSummary.text` and `HISTORY_WINDOW = 8`.
- [X] T010 [P] [US1] Verify in `src/tests/chat-context-summary.test.ts` that a reflected strategy receives the summary in its input while strategy metrics remain separate from the summarizer call. Honor `data-model.md SummarizeEvent.messageCount` ≥ 8 requirement.
- [X] T011 [P] [US1] Use `ScriptedChatModel` in `src/tests/history-summary.test.ts` to return deterministic summary text; assert the model input contains the user-provided `SUMMARIZER_PROMPT`, prior summary when present, and only the displaced message batch. Honor `data-model.md ConversationSummary.text` constraints (plain language, preserves key content).
- [X] T012 [P] [US1] Update `src/tests/helpers/conversation-store.ts` integration tests to use new `seedWithTurns()`, `getConversationTotalMessages()`, and `getLastSummary()` helpers; verify counts match expectations across multiple turns. Honor `data-model.md ConversationSummary.conversationId` (PRIMARY KEY unique per row).

### Implementation for User Story 1

- [X] T013 [US1] Create `src/services/summarization-service.ts` with `SUMMARIZER_PROMPT`, pure prompt building, approximate 150-token output cap, secret redaction before summarizer input, and a single model call incorporating previous summary plus all messages displaced since the prior watermark. Trigger only when at least 8 new messages have left the window; serialize concurrent summaries per conversation, time out, and emit after persistence. Honor `data-model.md ConversationSummary.conversationId`, `data-model.md ConversationSummary.text`, `data-model.md ConversationSummary.createdAt`, `data-model.md ConversationSummary.tokenEstimate`, `data-model.md ConversationSummary.throughSequence`.
- [X] T014 [US1] In `src/store/sqlite-conversation-store.ts`, expose prepared-statement operations `countMessages`, `messagesThrough`, `getSummary`, and `setSummary`; read/write `throughSequence` with the summary row and preserve one row per conversation. Honor `data-model.md ConversationSummary.conversationId`, `data-model.md ConversationSummary.text`, `data-model.md ConversationSummary.createdAt`, `data-model.md ConversationSummary.tokenEstimate`, and `data-model.md ConversationSummary.throughSequence`.
- [X] T015 [US1] Extend `composePrompt` in `src/agents/history.ts` to accept optional parameter `summary?: string`. When present, prepend `[Resumo da conversa anterior]\n{summary}\n\n` before the existing `[Histórico recente da conversa]` block. When absent, behave identically to current implementation. Do not mutate input. Honor `data-model.md ConversationSummary.text`.
- [X] T016 [US1] Adapt `runChat` in `src/services/chat-service.ts` to invoke the optional injected summarization model before prompt composition; pass the latest summary to `composePrompt`, include its estimate in the history category, and preserve the previous summary if generation fails. Honor `data-model.md ConversationSummary` lifecycle and `data-model.md SummarizeEvent` emission rules.
- [X] T017 [P] [US1] Verify in `src/tests/chat-context-summary.test.ts` that the injected summarizer does not alter strategy `llmCalls` or `promptTokens` metrics (summary generation is separately measured). Honor `data-model.md SummarizeEvent.messageCount` ≥ 8 constraint.
- [X] T018 [P] [US1] Update `src/tests/chat-history.test.ts` assertions for metrics and summary integration: verify history-based conversations also trigger summarization correctly when crossing threshold. Update expected metrics accordingly. Honor `data-model.md ConversationSummary.text` ≤ ~150 token constraint.
- [X] T019 [P] [US1] Run and verify `src/tests/learning-chat.test.ts` still keeps the feature-011 metric contract and learning flow unchanged; summary generation remains outside strategy metrics. Honor `data-model.md SummarizeEvent.conversationId` and `data-model.md SummarizeEvent.tokenEstimate`.
- [X] T020 [P] [US1] Fix `src/tests/conversation-store.test.ts` assert: change `assert.equal(HISTORY_WINDOW, 12)` to `assert.equal(HISTORY_WINDOW, 8)` matching the feature's explicit 8-message window requirement. Honor `data-model.md ConversationSummary` sliding-window threshold of 8.

**Checkpoint**: US1 fully functional — conversations with 9+ exchanges automatically condense old messages into summaries merged from previous rounds, persist them, inject into context, and emit summarize events. Zero regression on existing tests.

---

## Phase 4: User Story 2 - Operador inspecciona o progresso do resumo (Priority: P2)

**Goal**: Expose latest summary for any conversation via a dedicated read endpoint returning `{ text, createdAt, tokenEstimate }` or `null` / 404.

**Independent Test**: Run `node --import tsx --test src/tests/summary-controller.test.ts` — seed a conversation with 20+ messages triggering summarization, query the summary endpoint and verify returned object matches persisted data within 50ms; query non-summarized conversation returns `null`; query missing conversation returns `null`; validate no raw content leaks.

### Tests for User Story 2

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation.**

- [X] T021 [P] [US2] Add `src/tests/summary-controller.test.ts` covering GET `/conversations/:conversationId/summary`: return `{ text, createdAt, tokenEstimate }` for a row, `null` for missing/nonexistent conversations, 400 for a whitespace-only path ID, and no raw message content in the response. Honor `contracts/summary-read.md` response contracts and `data-model.md ConversationSummary.conversationId`, `data-model.md ConversationSummary.text`, `data-model.md ConversationSummary.createdAt`, `data-model.md ConversationSummary.tokenEstimate`.
- [X] T022 [P] [US2] Add integration case in `src/tests/chat-context-summary.test.ts` verifying full cycle: seed conversation past threshold → summarization triggers → summary is injected → query endpoint returns the same persisted text. Honor `contracts/summary-read.md` response and `data-model.md ConversationSummary.text` integrity.

### Implementation for User Story 2

- [X] T023 [US2] Create `src/http/summary-controller.ts` exporting `createSummaryController({ conversationStore })`. Validate `req.params.conversationId` with zod; return 400 for blank ID, 200 JSON `{ text, createdAt, tokenEstimate }` for a summary, 200 `null` for missing conversation or summary, and generic 500 for unexpected storage errors. Honor `contracts/summary-read.md` request/response contracts.
- [X] T024 [US2] Register route in `src/http/server.ts`: import `createSummaryController` and attach `app.get("/conversations/:conversationId/summary", createSummaryController({ conversationStore: dependencies.conversationStore }))`. Ensure route path uses `conversationId` param name matching controller extraction. Honor `contracts/summary-read.md` endpoint contract.

**Checkpoint**: US2 independently functional — operator can inspect summary status for any conversation without exposing raw history. Endpoint adds value without breaking existing routes.

---

## Phase 5: User Story 3 - Pruning com eventos para observabilidade (Priority: P3)

**Goal**: Validate structured event emission of `"summarize"` events with guaranteed metadata and no raw content leakage.

**Independent Test**: Run `node --import tsx --test src/tests/summarize-event.test.ts` — verify event payload structure on successful summarization, verify zero events emitted for non-threshold conversations, verify consumer receives valid JSON parseable object with correct fields.

### Tests for User Story 3

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation.**

- [X] T025 [P] [US3] Add `src/tests/summarize-event.test.ts` covering callback payload, JSON Lines serialization, frozen event object, and absence of raw content/secrets. Verify zero events below threshold in `src/tests/history-summary.test.ts`. Honor `contracts/summarize-event.md` payload contract, stdout/callback channels, privacy restrictions, and immutability rule.
- [X] T026 [P] [US3] Add end-to-end verification in `src/tests/history-summary.test.ts` asserting that after every successful summarization the callback array accumulates exactly one event per batch with `messageCount ≥ 8` and matching `conversationId`; no duplicate events across sequential requests to the same conversation. Honor `data-model.md SummarizeEvent.conversationId`, `data-model.md SummarizeEvent.messageCount` ≥ 8, and `data-model.md SummarizeEvent.createdAt` immutability.

### Implementation for User Story 3

- [X] T027 [US3] Finalize `emitSummarize()` implementation in `src/types/summarize-events.ts`: write `{ ...event }\n` to `process.stdout.write` synchronously; call `onEmit?.(event)` if provided; never include `text` field, message content, tool outputs, or secrets; use `JSON.stringify` with replacer that filters out undefined keys. Ensure thread-safety of `process.stdout` (single-threaded Node guarantees atomicity for small writes). Honor `contracts/summarize-event.md` emission channels and privacy guarantees.
- [X] T028 [US3] Emit `SummarizeEvent` in `src/services/summarization-service.ts` immediately after `store.setSummary()` succeeds. Populate `type`, `conversationId`, actual displaced `messageCount` (≥ 8), token estimate, and timestamp; event transport failures must not undo the persisted summary or fail chat. Honor `data-model.md SummarizeEvent` fields and `contracts/summarize-event.md` trigger rules.

**Checkpoint**: US3 independently functional — external consumers can pipe stdout or register callbacks to receive reliable `"summarize"` events containing only metadata, zero raw content exposure.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Final gates, compatibility review, privacy audit, and documentation updates.

- [X] T029 [P] Run `npm run typecheck` and `npm test` from `package.json`; fix all regressions and confirm the suite is green with all new tests included. Record final test count.
- [X] T030 [P] Validate quickstart scenarios from `quickstart.md`: run each test group individually (`history-summary.test.ts`, `chat-context-summary.test.ts`, `summary-controller.test.ts`, `summarize-event.test.ts`), confirm expected outcomes match.
- [X] T031 [P] Privacy audit: search `src/services/summarization-service.ts`, `src/http/summary-controller.ts`, `src/types/summarize-events.ts`, and all new test files for any references to raw `Message.content`, credential names, PII patterns, or unfiltered model outputs that might leak through summary text or event payload. Add defensive filtering if needed.
- [X] T032 [P] Compatibility check: confirm `src/arena.ts`, `src/bench.ts`, `src/mcp/server.ts`, `src/scripts/`, `data/` remain unchanged; existing HTTP endpoints (`POST /chat`, `POST /memories`, `GET /memories`, `DELETE /memories/:memoryId?`) still return identical structures; new route is purely additive.
- [X] T033 [P] Verify HISTORY_WINDOW constant consistency: `HISTORY_WINDOW === 8` confirmed in `src/store/conversation-store.ts`, applied throughout `sqlite-conversation-store.ts`, `helpers/conversation-store.ts`, and all tests referencing the old value of 12 are corrected.
- [X] T034 Run the final full gate from `package.json` (`npm run typecheck` and `npm test`) after all changes and record the final task completion state.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies; can start immediately.
- **Foundational (Phase 2)**: Depends on Setup; blocks all user stories.
- **User Story 1 (Phase 3)**: Depends on Foundational; no dependency on other stories.
- **User Story 2 (Phase 4)**: Depends on Foundational and relies on US1's `persistSummary`/`getSummary` DB methods; independently testable via FakeConversationStore seeded manually.
- **User Story 3 (Phase 5)**: Depends on Foundational (`emitSummarize()` base) and US1's persistence integration; independently testable via callback injection.
- **Polish (Phase 6)**: Depends on all completed user stories.

### User Story Dependencies

- **US1 (P1)**: Can start after Foundational; provides the MVP core value.
- **US2 (P2)**: Relies on US1's DB operations (`setSummary`/`getSummary`); the endpoint itself can be developed in parallel with US1 after foundational DDL is ready.
- **US3 (P3)**: Uses the event infrastructure from Foundational; integrates with US1's service; lowest risk as pure observation capability.

### Within Each User Story

- Tests first; confirm they fail before implementation.
- Types/interfaces before service layer.
- Service before controller/routes.
- Integration before polish.
- Commit after each logical group.

### Parallel Opportunities

- Setup: T001 ∥ T002 (sequential verification + mkdir).
- Foundational: T003 (types) ∥ T004 (emit event) ∥ T005 (error class) ∥ T006 (fake store helpers) ∥ T007 (DDL) — all target different files.
- US1 tests: T008 (unit service) ∥ T009 (prompt composition) ∥ T010 (reflection integration) ∥ T011 (scripted model) ∥ T012 (store helpers) — all target different test files.
- US1 implementation: T014 (DB queries) ∥ T015 (composePrompt extension) ∥ T017 (http-chat asserts) ∥ T018 (chat-history asserts) ∥ T019 (learning-chat asserts) ∥ T020 (window constant fix) — all target different files, except T013 (service) depends on T014/T015.
- US2 tests: T021 (controller unit) ∥ T022 (integration cycle) — target different files.
- US2 implementation: T023 (controller) ∥ T024 (route registration) — different files, T024 depends on T023.
- US3 tests: T025 (event payload) ∥ T026 (end-to-end count) — target different test areas.
- US3 implementation: T027 (emit function finalization) ∥ T028 (wiring in service) — T028 depends on T027.
- Polish: T029–T034 can all run in parallel after all stories complete.

---

## Parallel Example: User Story 1

```bash
# Launch all US1 tests together:
Task: "Add src/tests/history-summary.test.ts"         # core service logic
Task: "Add src/tests/chat-context-summary.test.ts"    # composePrompt integration
Task: "Extend src/tests/reflection.test.ts"            # reflection compatibility
Task: "Extend scripted-chat-model.ts"                  # conditional responses
Task: "Update conversation-store.ts integration tests" # store helper coverage

# After T013 (service), launch dependent tasks:
Task: "Implement DB queries in sqlite-conversation-store.ts"
Task: "Extend composePrompt in agents/history.ts"
Task: "Adapt runChat in services/chat-service.ts"     # orchestrates everything
```

## Parallel Example: User Story 2

```bash
# Launch all US2 tests together:
Task: "Add src/tests/summary-controller.test.ts"      # endpoint contract
Task: "Add integration cycle in chat-context-summary.test.ts"

# After T023, launch route:
Task: "Create summary-controller.ts"
Task: "Register route in server.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup.
2. Complete Phase 2: Foundational (DDL, error class, emit function, fake store).
3. Complete Phase 3: User Story 1 (service, DB queries, composePrompt, runChat integration, update existing tests).
4. **STOP and VALIDATE**: run the US1 independent tests and confirm summarization triggers correctly at the 8-message boundary, merges properly, persists, and injects into context. Deliver the pruning MVP.
5. US2 and US3 add operational visibility on top of working core.

### Incremental Delivery

1. Setup + Foundational → shared infrastructure ready.
2. US1 → automatic pruning with ~150-token merged summaries → validate.
3. US2 → operator inspection endpoint → validate.
4. US3 → structured event emission → validate.
5. Polish → full gates, privacy, compatibility, docs.

### Parallel Team Strategy

1. Team completes Setup + Foundational together.
2. After Foundational:
   - Developer A: US1 (full service integration + DB).
   - Developer B: US2 tests + controller (can start as soon as DDL task T007 completes, no US1 dependency on the controller itself).
   - Developer C: US3 event contract tests + wiring after US1 service completes.
3. Merge in priority order; US2 and US3 don't depend on US1 being fully deployed, only on Foundational artifacts.

---

## Notes

- `[P]` tasks touch different files and can run concurrently.
- `[US1]`, `[US2]`, `[US3]` labels map tasks to the user stories in `spec.md`.
- Every constrained field from `data-model.md` is cited in at least one implementing task:
  - `ConversationSummary.conversationId`: T007, T014, T023, T026
  - `ConversationSummary.text`: T007, T013, T014, T015, T023, T028
  - `ConversationSummary.createdAt`: T007, T013, T014, T028
  - `ConversationSummary.tokenEstimate`: T007, T013, T014, T028
  - `SummarizeEvent.type`: T025, T028
  - `SummarizeEvent.conversationId`: T025, T026, T028
  - `SummarizeEvent.messageCount`: T010, T017, T025, T026, T028
  - `SummarizeEvent.tokenEstimate`: T025, T026, T028
  - `SummarizeEvent.createdAt`: T025, T026, T028
- All constrained fields have at least one direct citation with resolving `data-model.md Entity.field` reference.
- Tests are required by the specification; keep `npm run typecheck` and `npm test` green after each phase.
- Do not read `.env`, commit secrets, modify `conversations` table rows, or change arena/bench/MCP behavior.
- Commit after each logical group; keep changes small and reversible.
