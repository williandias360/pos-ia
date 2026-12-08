---
description: "Task list for the external provider status tool"
---

# Tasks: Status de Provedores Externos

**Input**: Design documents from `/specs/005-provider-status-tool/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/provider-status-tool.md`, `quickstart.md`

**Tests**: Included because the feature description explicitly requires an injectable fetch and tests for success, timeout and invalid response without network, and the constitution requires a test for every new behavior.

**Organization**: Tasks are grouped by user story so each slice is independently implementable and testable.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on an incomplete task)
- **[Story]**: User story label (`US1`, `US2`, `US3`)
- Every task includes an exact file path or a concrete command target

## Path Conventions

- Single project: `src/`, `specs/005-provider-status-tool/`
- Tests live in `src/tests/**`, never beside production code

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Confirm the green baseline and that the runtime already provides everything the feature needs.

- [X] T001 [P] Run `npm run typecheck` and `npm test` against `src/**` and record the green baseline before changing code.
- [X] T002 [P] Confirm `fetch` and `AbortSignal.timeout` are functions in the target Node runtime and that no npm dependency is needed; update `package.json` only if the check fails.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Create the shared error type and service surface used by every story.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T003 Add `ProviderStatusError extends DomainError` with stable codes `PROVIDER_STATUS_TIMEOUT`, `PROVIDER_STATUS_NETWORK`, `PROVIDER_STATUS_HTTP` and `PROVIDER_STATUS_INVALID_RESPONSE` to `src/agents/errors.ts`; cite `data-model.md` `ProviderStatusFailure.reason`, `ProviderStatusFailure.attempts` and `ProviderStatusFailure.detail`.
- [X] T004 Create `src/services/provider-status-service.ts` with `Provider`, `PROVIDER_STATUS_ENDPOINTS` and `PROVIDER_LABELS` from the static registry, plus `FetchLike`, `ProviderStatusDeps`, `providerStatusPayloadSchema`, `formatProviderStatus` and the failure-message formatter; cite `data-model.md` `Provider`, `ProviderStatusPayload.status.indicator`, `ProviderStatusPayload.status.description`, `ProviderStatusResult` and `ProviderStatusFailure.reason`.
- [X] T005 Run `npm run typecheck` after T003 and T004 and fix only foundational compile errors in `src/services/provider-status-service.ts` and `src/agents/errors.ts`.

**Checkpoint**: Shared types, error taxonomy and pure formatting exist; user stories can proceed.

---

## Phase 3: User Story 1 - Consultar o status de um provedor externo (Priority: P1) 🎯 MVP

**Goal**: `check_provider_status` returns a compact one-line success result for GitHub and Cloudflare, using `github` when `provider` is omitted.

**Independent Test**: Invoke the service and the tool with a fake fetch returning a valid payload for `github` and `cloudflare`; verify the URL per provider, the default provider, the one-line format and the normalization/truncation rules.

### Tests for User Story 1 (write first, expect failure) ⚠️

- [X] T006 [P] [US1] Write failing success tests in `src/tests/provider-status.test.ts` for both providers, the endpoint per provider, the `AbortSignal` passed to fetch, one-line formatting, whitespace normalization and the description cap; cite `data-model.md` `Provider`, `ProviderStatusPayload.status.indicator`, `ProviderStatusPayload.status.description` and `ProviderStatusResult`.
- [X] T007 [P] [US1] Write failing tool tests in `src/tests/provider-status-tool.test.ts` for `check_provider_status` returning a string, defaulting to `github` when `provider` is omitted, and resolving `cloudflare`; cite `data-model.md` `Provider` and `ProviderStatusResult`.

### Implementation for User Story 1

- [X] T008 [US1] Implement the success path of `fetchProviderStatus` in `src/services/provider-status-service.ts` with the injected `fetchImpl`, a per-attempt `AbortSignal.timeout`, zod validation and `formatProviderStatus`; cite `data-model.md` `Provider`, `ProviderStatusPayload.status.indicator`, `ProviderStatusPayload.status.description` and `ProviderStatusResult`.
- [X] T009 [US1] Add `providerStatusProviderSchema`, `checkProviderStatusInputSchema` and the `check_provider_status` tool to `src/agents/tools.ts`, plus `CreateAgentToolsOptions.providerStatusFetch`/`providerStatusTimeoutMs` injection while keeping `createAgentTools(store)` valid; cite `data-model.md` `Provider`, `ProviderStatusResult` and the static provider registry.
- [X] T010 [US1] Run `src/tests/provider-status.test.ts`, `src/tests/provider-status-tool.test.ts` and `npm run typecheck`; fix only US1 paths until green.

**Checkpoint**: A valid external status is returned as a compact line; US1 is the MVP.

---

## Phase 4: User Story 2 - Falhas externas não derrubam o agente (Priority: P2)

**Goal**: Timeout, network failure, 5xx, 4xx and invalid payload become readable one-line observations, with exactly one retry for network/timeout/5xx and no exception escaping the tool.

**Independent Test**: Use fake fetches simulating timeout, network error, 5xx, 4xx and invalid JSON/schema; verify attempt counts, error mapping and that the tool always returns a string.

### Tests for User Story 2 (write first, expect failure) ⚠️

- [X] T011 [P] [US2] Write failing resilience tests in `src/tests/provider-status.test.ts` for timeout, network retry then success, persistent network failure, 5xx retry then failure, 4xx without retry, invalid JSON/schema without retry and attempt counts; cite `data-model.md` `ProviderStatusFailure.reason`, `ProviderStatusFailure.attempts` and `ProviderStatusFailure.detail`.
- [X] T012 [P] [US2] Write failing tool tests in `src/tests/provider-status-tool.test.ts` proving every failure returns a readable one-line string, never throws and never emits `{ok:false}` JSON; cite `data-model.md` `ProviderStatusFailure.reason` and `ProviderStatusResult`.

### Implementation for User Story 2

- [X] T013 [US2] Add timeout handling, the one-retry policy for network/timeout/5xx, explicit 4xx handling and `ProviderStatusError` mapping to `src/services/provider-status-service.ts`; cite `data-model.md` `ProviderStatusFailure.reason`, `ProviderStatusFailure.attempts` and `ProviderStatusFailure.detail`.
- [X] T014 [US2] Make `check_provider_status` in `src/agents/tools.ts` catch `ProviderStatusError` and return the formatted one-line observation, with no exception escaping; cite `data-model.md` `ProviderStatusResult` and `ProviderStatusFailure.reason`.
- [X] T015 [US2] Run `src/tests/provider-status.test.ts`, `src/tests/provider-status-tool.test.ts` and `npm run typecheck`; fix only US2 paths until green.

**Checkpoint**: External failures are observations; the agent continues with a readable status line.

---

## Phase 5: User Story 3 - O modelo sabe quando e como usar a ferramenta (Priority: P3)

**Goal**: The tool description and schema make the purpose, triggers, non-goals, enum/default and single-line output explicit.

**Independent Test**: Inspect the description and schema, then run `src/tests/tool-descriptions.test.ts` to confirm the six rules, non-empty `.describe()` and the provider enum/default.

### Tests for User Story 3 (write first, expect failure) ⚠️

- [X] T016 [P] [US3] Update `src/tests/tool-descriptions.test.ts` to exempt `check_provider_status` from the generic `{ok:true}`/`ok:false` assertions and add specific checks for purpose, when/when not to use, provider enum values, `github` default, non-empty `.describe()`, one-line output and no-exception behavior; cite `data-model.md` `Provider`.

### Implementation for User Story 3

- [X] T017 [US3] Rewrite the `check_provider_status` description in `src/agents/tools.ts` to cover purpose, external-problem triggers, "é o nosso ou do provedor?", when not to use internal alert/incident tools, provider enum/default, timeouts/retry and single-line return; cite `data-model.md` `Provider` and `ProviderStatusResult`.
- [X] T018 [US3] Run `src/tests/tool-descriptions.test.ts` and `npm run typecheck`; fix only US3 paths until green.

**Checkpoint**: All three stories are independently verifiable and the model-facing contract is explicit.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Final verification, security review and documentation.

- [X] T019 [P] Review `src/services/provider-status-service.ts` and `src/agents/tools.ts` to confirm no credential, token, `.env` read or secret was added and that URLs come only from the static registry; cite `data-model.md` `Provider`.
- [X] T020 [P] Confirm `package.json` has no new dependency and no test under `src/tests/**` performs a real network call.
- [X] T021 [P] Run the offline quickstart scenarios from `specs/005-provider-status-tool/quickstart.md` sections 2, 3 and 5.
- [X] T022 [P] Update `specs/005-provider-status-tool/quickstart.md` with the final test count and any command adjustments after the suite passes.
- [X] T023 Run `npm run typecheck` and `npm test` for the full suite and fix any regression in `src/**`.
- [X] T024 Optionally run the manual real-network check from `specs/005-provider-status-tool/quickstart.md` section 4; it must stay out of the automated suite.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies; T001 and T002 can run in parallel.
- **Foundational (Phase 2)**: Depends on Setup; T003 and T004 are different files, then T005 validates the foundation.
- **US1 (Phase 3)**: Depends on Phase 2; delivers the MVP.
- **US2 (Phase 4)**: Depends on US1 because it hardens the same service and tool; tests are independently written first.
- **US3 (Phase 5)**: Depends on US2 because it describes the final behavior; the description test can be written before the rewrite.
- **Polish (Phase 6)**: Depends on all desired stories.

### User Story Dependencies

- **US1 (P1)**: Independent after Foundational; succeeds with valid payloads.
- **US2 (P2)**: Builds on US1's service and tool, but its failure behavior is independently testable.
- **US3 (P3)**: Builds on US2's final behavior; its description/schema checks are independently testable.

### Within Each User Story

1. Tests are written first and must fail for the expected reason.
2. Implementation follows the service → tool order.
3. Run `npm run typecheck` and the story tests before moving on.
4. Commit after each task or logical group.

### Parallel Opportunities

- Setup: T001, T002.
- Foundational: T003 and T004 touch different files.
- US1 tests: T006 and T007 (different test files).
- US2 tests: T011 and T012 (different test files).
- Polish: T019, T020, T021, T022.

---

## Parallel Example: User Story 1

```bash
# Different test files, same story:
Task: "T006 provider-status.test.ts: success, endpoints, signal, formatting"
Task: "T007 provider-status-tool.test.ts: default provider and string output"

# After T008 creates the service function:
Task: "T009 tools.ts: schema, injection and tool registration"
```

## Parallel Example: User Story 2

```bash
# Different test files:
Task: "T011 provider-status.test.ts: timeout, retry, 4xx/5xx, invalid payload"
Task: "T012 provider-status-tool.test.ts: failures as observations"

# After T013 hardens the service:
Task: "T014 tools.ts: catch and format the failure line"
```

---

## Implementation Strategy

### MVP First (US1 Only)

1. Complete Phase 1: Setup.
2. Complete Phase 2: Foundational.
3. Complete Phase 3: US1.
4. **STOP and VALIDATE**: with a fake fetch, confirm `github` default, `cloudflare` lookup and the one-line success output.
5. Demo the successful status check before hardening failures.

### Incremental Delivery

1. Setup + Foundational → shared types, error taxonomy and formatters ready.
2. US1 → success status line; demo.
3. US2 → timeout/retry/error observations; demo.
4. US3 → final description and schema contract; demo.
5. Polish → full suite, offline quickstart and security review.

---

## Notes

- [P] means different files and no dependency on an incomplete task.
- All automated tests use an injected fake fetch; no test touches the real network.
- The success output is deliberately a compact string, not `{ok:true}` JSON; `tool-descriptions.test.ts` is adjusted accordingly.
- No cache, persistence, new dependency or change to the existing alert/incident/runbook tools.
- Every constrained field from `data-model.md` is cited in at least one implementation task above.
- Keep `npm run typecheck` and `npm test` green after every logical group.
