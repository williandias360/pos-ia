---

description: "Task list for the OpsPilot MCP server"
---

# Tasks: Servidor MCP do OpsPilot

**Input**: Design documents from `/specs/006-mcp-ops-server/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/mcp-server.md`, `quickstart.md`

**Tests**: Included because the feature explicitly requests a test over the server that validates the tool list, and the constitution requires a test for every new behavior.

**Organization**: Tasks are grouped by user story so each slice can be implemented and tested independently. US1 delivers tool discovery (MVP), US2 delivers operational behavior, and US3 delivers the executable stdio process and channel safety.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on an incomplete task)
- **[Story]**: User story label (`US1`, `US2`, `US3`)
- Every task includes an exact file path or a concrete command target

## Path Conventions

- Single project: `src/`, `specs/006-mcp-ops-server/`
- Tests live in `src/tests/**`, never beside production code
- Shared contracts live in `src/services/**`; the MCP adapter lives in `src/mcp/**`

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Confirm the green baseline and add the MCP SDK, zod range and npm entrypoint.

- [X] T001 Run `npm run typecheck` and `npm test` against `src/**` and record the green baseline before any dependency or code change.
- [X] T002 Add `@modelcontextprotocol/sdk@^1.32.2` to `dependencies` and set `zod` to `^3.25.0` in `package.json`; run `npm install` and refresh `package-lock.json`.
- [X] T003 Add `"mcp": "node --env-file-if-exists=.env --import tsx src/mcp/server.ts"` to `scripts` in `package.json`; do not print or read `.env` contents.
- [X] T004 Confirm the SDK resolves and the zod peer range is satisfied with `npm ls @modelcontextprotocol/sdk zod`; record the result.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Extract the three tool definitions and operations into shared modules so the LangChain tools and the MCP server use one source of truth.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T005 [P] Create `src/services/ops-tool-contracts.ts` with the three tool names, the exact current Portuguese descriptions, `alertStatusFilterSchema`, `severitySchema`, `listAlertsInputSchema`, `openIncidentInputSchema` and `resolveIncidentInputSchema`; cite `data-model.md` `OpsToolDescriptor.name`, `OpsToolDescriptor.description`, `OpsToolDescriptor.inputSchema`, `ListAlertsInput.status`, `OpenIncidentToolInput.title`, `OpenIncidentToolInput.service`, `OpenIncidentToolInput.severity` and `ResolveIncidentToolInput.id`. Preserve every `.describe()` and default exactly as today.
- [X] T006 [P] Create `src/services/ops-tool-service.ts` with `serializeToolResult`, `listAlertsResult`, `openIncidentResult` and `resolveIncidentResult`; each operation returns `OpsToolResult<T>` and maps domain failures with `toErrorPayload`. Cite `data-model.md` `OpsToolResult<T>`, the success payloads, the error codes table, `Alert`, `Incident` and `Service`; do not redefine those entities.
- [X] T007 Refactor `src/agents/tools.ts` to build `list_alerts`, `open_incident` and `resolve_incident` from the shared descriptors and shared operations, removing the duplicated schemas, descriptions and handler bodies from that file. Preserve the existing LangChain tool names, descriptions and `{ok:true}` / `{ok:false,error}` text exactly.
- [X] T008 Run `npm run typecheck` and `npm test` after T005–T007; fix only regressions caused by the extraction and confirm existing store, incident-tool, runbook and tool-description tests remain green.

**Checkpoint**: Shared contracts and operations exist, the LangChain tools behave exactly as before, and the foundation is ready for the MCP adapter.

---

## Phase 3: User Story 1 - Descobrir as ferramentas operacionais pelo MCP (Priority: P1) 🎯 MVP

**Goal**: An MCP client initializes the `opspilot` server and sees exactly `list_alerts`, `open_incident` and `resolve_incident`, with usable descriptions and input contracts.

**Independent Test**: Connect an SDK `Client` to the server factory through `InMemoryTransport`, initialize, call `tools/list`, and assert the exact three names, required fields, enums and descriptions.

### Tests for User Story 1 (write first, expect failure) ⚠️

- [X] T009 [US1] Write the initial `tools/list` tests in `src/tests/mcp-server.test.ts`: create a deterministic `SqliteOpsStore({ path: ":memory:" })`, connect `createOpsMcpServer({ store })` via `InMemoryTransport.createLinkedPair()`, initialize a `Client`, and assert exactly `list_alerts`, `open_incident`, `resolve_incident` with their required fields and enums; cite `data-model.md` `OpsToolDescriptor.name`, `OpsToolDescriptor.description`, `ListAlertsInput.status`, `OpenIncidentToolInput.title`, `OpenIncidentToolInput.service`, `OpenIncidentToolInput.severity` and `ResolveIncidentToolInput.id`. Assert that `list_incidents`, `consultar_runbook` and `check_provider_status` are absent.

### Implementation for User Story 1

- [X] T010 [US1] Create `src/mcp/ops-mcp-server.ts` with `createOpsMcpServer({ store, version? })` returning an `McpServer` named `opspilot`; register exactly the three shared descriptors through `registerTool(name, { description, inputSchema: schema.shape }, handler)` and delegate handlers to the shared operations; cite `data-model.md` `MCP Projection` and `contracts/mcp-server.md` `tools/list` Contract. Do not add any other tool, resource or prompt.
- [X] T011 [US1] Run `node --import tsx --test src/tests/mcp-server.test.ts` and `npm run typecheck`; fix only the US1 registration/contract until the tool-list tests pass.

**Checkpoint**: US1 is independently functional: the server lists exactly the three contracted tools.

---

## Phase 4: User Story 2 - Executar o plantão com os mesmos dados e regras (Priority: P2)

**Goal**: `list_alerts`, `open_incident` and `resolve_incident` operate on the shared `OpsStore`, return the same envelopes as the existing agent tools, and preserve domain errors without crashing the server.

**Independent Test**: Against a deterministic in-memory store, call each MCP tool, compare success payloads with the equivalent `OpsStore`/agent-tool results, force `SERVICE_NOT_FOUND`, `INCIDENT_NOT_FOUND` and `INCIDENT_ALREADY_RESOLVED`, then call a valid tool again to prove the server stayed alive.

### Tests for User Story 2 (write first) ⚠️

- [X] T012 [US2] Append tool-call tests to `src/tests/mcp-server.test.ts`: assert `list_alerts` filters `firing`, `resolved` and `all`; open an incident and verify it through the store; resolve it and verify `status = resolved`; force the three domain errors; send invalid arguments and then a valid call without reconnecting; cite `data-model.md` `ListAlertsInput.status`, `OpenIncidentToolInput.title`, `OpenIncidentToolInput.service`, `OpenIncidentToolInput.severity`, `ResolveIncidentToolInput.id`, `OpsToolResult<T>`, the `Incident` state transitions and the error codes table.

### Implementation for User Story 2

- [X] T013 [US2] Verify and correct the handlers in `src/mcp/ops-mcp-server.ts` so every result text is `serializeToolResult(result)` and `isError` is exactly `!result.ok`; confirm domain codes/messages match `src/agents/tools.ts`; cite `contracts/mcp-server.md` `Error Semantics` and `Behavioral Parity`. Do not duplicate store logic in the adapter.
- [X] T014 [US2] Run `node --import tsx --test src/tests/mcp-server.test.ts` and `npm run typecheck`; fix US2 behavior until all call tests pass alongside US1.

**Checkpoint**: US1 and US2 work together: discovery plus the three real operations over the shared store.

---

## Phase 5: User Story 3 - Operar com segurança no canal de comunicação (Priority: P3)

**Goal**: `src/mcp/server.ts` runs the real stdio process, keeps stdout protocol-only, sends diagnostics to stderr, loads env through the npm script and shuts down cleanly.

**Independent Test**: Spawn `src/mcp/server.ts` with `StdioClientTransport` and `OPSPILOT_DB=:memory:`, complete initialization, list tools and call `list_alerts`; the successful handshake proves stdout is clean. Separately scan `src/mcp/**` for stdout writes and verify an invalid store path produces a stderr diagnostic and non-zero exit.

### Tests for User Story 3 (write first, expect failure) ⚠️

- [X] T015 [US3] Create `src/tests/mcp-stdio.test.ts`: spawn `process.execPath --import tsx src/mcp/server.ts` through `StdioClientTransport` with `OPSPILOT_DB=:memory:` and `stderr: "pipe"`, initialize, list tools, call `list_alerts` and close. Add a source scan over `src/mcp/**` rejecting `console.log`, `console.info` and `process.stdout.write`, and a startup-failure case using an invalid `OPSPILOT_DB` that asserts stderr output and a non-zero exit; cite `contracts/mcp-server.md` `Channel Rules` and `quickstart.md` `Validate stdout purity`.

### Implementation for User Story 3

- [X] T016 [US3] Create `src/mcp/server.ts`: build the store with `createSqliteOpsStore()`, create the server with `createOpsMcpServer`, connect `StdioServerTransport`, close the store on transport close and on `SIGINT`/`SIGTERM`, and catch startup errors into a single `[opspilot-mcp]` stderr line with `process.exitCode = 1`. Never write to stdout; cite `contracts/mcp-server.md` `Transport and Identity` and `Channel Rules`.
- [X] T017 [US3] Run `node --import tsx --test src/tests/mcp-stdio.test.ts`, `npm run typecheck` and `npm test`; fix entrypoint wiring, cleanup or test timing until all suites pass. Use a bounded test timeout so a stuck stdio process cannot hang the suite.
- [X] T018 [US3] Verify `npm run mcp` waits on stdin and `npm run --silent mcp` leaves stdout empty when launched through npm; also confirm the direct `node` command leaves stdout empty and diagnostics only on stderr.

**Checkpoint**: US1, US2 and US3 are independently functional and the real stdio process is safe.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Final validation against the spec and quickstart.

- [X] T019 [P] Run the full `npm run typecheck` and `npm test`; confirm every suite is green and no existing test was weakened.
- [X] T020 [P] Audit `src/mcp/**` and `src/services/ops-tool-*.ts` against `spec.md` FR-001–FR-022; confirm exactly three tools, no duplicated schemas, no stdout writes, no secrets and no extra transport.
- [X] T021 [P] Execute the scenarios in `quickstart.md` sections 2–7, including the inspector or a client configured with the direct `node` command, and record the observed tool list and representative success/error payloads.
- [X] T022 [P] Re-run the stdio smoke check from `quickstart.md` section 6 and confirm stdout stays empty while stderr may contain Node.js warnings.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies; T001 must pass before T002. T002 and T003 both edit `package.json`, so they run sequentially; T004 depends on T002.
- **Foundational (Phase 2)**: Depends on Setup. T005 and T006 can run in parallel (different files). T007 depends on T005 and T006. T008 depends on T007 and blocks all stories.
- **User Story 1 (Phase 3)**: Depends on Foundational. T009 is written before T010; T011 depends on both.
- **User Story 2 (Phase 4)**: Depends on US1 because it reuses `createOpsMcpServer`. T012 is written before T013; T014 depends on both.
- **User Story 3 (Phase 5)**: Depends on US1 for the factory. T015 is written before T016; T017 depends on both; T018 depends on T016.
- **Polish (Phase 6)**: Depends on all desired stories.

### User Story Dependencies

- **US1 (P1)**: No dependency on other stories; MVP.
- **US2 (P2)**: Depends on the US1 factory and registration; its behavior is still independently testable through the in-memory client.
- **US3 (P3)**: Depends on the US1 factory; its stdio safety is independently testable through the spawned process.

### Within Each User Story

- Write the test task first and confirm it fails for the expected reason.
- Implementation follows the test; run the focused test before moving on.
- Keep `src/services/ops-tool-*.ts` free of transport concerns and `src/mcp/**` free of SQL.

### Parallel Opportunities

- T005 and T006 target different files and can run in parallel.
- T019, T020, T021 and T022 are independent validation tasks and may run in parallel once all stories are complete.
- US1, US2 and US3 share `src/mcp/ops-mcp-server.ts` and `src/mcp/server.ts`, so they should be implemented sequentially in priority order rather than by parallel developers.

---

## Parallel Example: Foundational Phase

```bash
# T005 and T006 touch different files:
Task: "Create src/services/ops-tool-contracts.ts with names, descriptions and zod schemas"
Task: "Create src/services/ops-tool-service.ts with operations and result serialization"
```

## Parallel Example: Polish Phase

```bash
Task: "Run full npm run typecheck and npm test (T019)"
Task: "Audit src/mcp/** and src/services/ops-tool-*.ts against spec.md FR-001–FR-022 (T020)"
Task: "Execute quickstart.md scenarios 2–7 (T021)"
Task: "Re-run the stdout smoke check from quickstart.md section 6 (T022)"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup.
2. Complete Phase 2: Foundational (shared contracts and operations).
3. Complete Phase 3: US1 registration and tool-list tests.
4. **STOP and VALIDATE**: confirm `tools/list` returns exactly the three contracted tools.
5. This is the smallest valuable increment: MCP discovery works and the shared source of truth is in place.

### Incremental Delivery

1. Setup + Foundational → existing agent behavior preserved.
2. US1 → tool discovery (MVP).
3. US2 → real operations and domain errors.
4. US3 → executable stdio process with channel safety.
5. Polish → full spec/quickstart validation.

### Notes

- The feature explicitly requests tests, so test tasks are mandatory.
- Do not add `list_incidents`, `consultar_runbook` or `check_provider_status` to the MCP server.
- Do not use `console.log`, `console.info` or `process.stdout.write` anywhere under `src/mcp/**`.
- The npm script loads `.env` only at runtime; tests must inject `OPSPILOT_DB=:memory:` or a deterministic store and must never read `.env`.
- Each task should be a small, reviewable commit; keep `npm run typecheck` and `npm test` green at every checkpoint.
