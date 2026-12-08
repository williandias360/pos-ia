# Implementation Plan: Servidor MCP do OpsPilot

**Branch**: `006-mcp-ops-server` | **Date**: 2026-12-07 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/006-mcp-ops-server/spec.md`

**Note**: This template is filled in by the `/speckit.plan` command; its definition describes the execution workflow.

## Summary

Add a local MCP server named `opspilot` over stdio that exposes exactly three operational tools: `list_alerts`, `open_incident` and `resolve_incident`. The server reuses the existing `OpsStore` implementation and the existing zod input contracts, so the MCP surface and the LangChain agent share one source of truth for names, descriptions, validation and results. To make that guarantee structural rather than aspirational, the three tool descriptors move to `src/services/ops-tool-contracts.ts` and the three operations move to `src/services/ops-tool-service.ts`; both adapters consume those modules. The executable entrypoint is `src/mcp/server.ts`, with a testable factory in `src/mcp/ops-mcp-server.ts`. A new `npm run mcp` script loads local env before starting the process. Under stdio, stdout is reserved for protocol messages: every diagnostic goes to stderr, and tests include a source scan plus a real subprocess handshake to enforce it.

## Technical Context

**Language/Version**: Node.js 24 LTS, TypeScript ESM with `strict: true`

**Primary Dependencies**: `@modelcontextprotocol/sdk@^1.32.2` (v1 stable line, high-level `McpServer` + `StdioServerTransport`), `zod@^3.25.0` (existing schemas, SDK peer range), `@langchain/core` (existing tools, unchanged surface), `node:sqlite` (existing store)

**Storage**: Existing SQLite via `SqliteOpsStore` and `createSqliteOpsStore()`; `OPSPILOT_DB` selects the database, default `./data/opspilot.db`; tests use `:memory:`. No new tables, migrations, queries or caches.

**Testing**: `node:test` via `tsx`; in-process MCP contract test with `InMemoryTransport` + SDK `Client`, subprocess stdio test with `StdioClientTransport`, and a static scan for stdout writes. No network and no external MCP client required.

**Target Platform**: Local Node.js process spawned by an MCP client; Linux/macOS/Windows desktop development environment.

**Project Type**: Single project (HTTP service + LangChain agent + local MCP server)

**Performance Goals**: Server startup and `tools/list` under 5 seconds in normal conditions; all tool calls are local and bounded by SQLite access; no long-running or network operations.

**Constraints**: Exactly three tools; stdio-only transport; stdout must contain protocol messages only; diagnostics on stderr; no auth or secrets; invalid input rejected before store access; same observable results as the existing agent tools; startup failure exits non-zero without writing to stdout.

**Scale/Scope**: Three tools, one process per client, existing seed data (~5 services, alerts, incidents, runbooks); no multi-tenant or remote deployment.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Adherence |
|-----------|-----------|
| 1. Camadas explícitas / domínio sem IO | `src/mcp/server.ts` is the inbound adapter; `src/mcp/ops-mcp-server.ts` registers tools and delegates to `src/services/ops-tool-service.ts`; the service uses the `OpsStore` port. No SQL or transport code leaks into domain logic. |
| 2. Validação na fronteira com zod | The MCP tools receive the same zod object schemas used by the agent (`inputSchema: schema.shape`). The SDK parses arguments before the handler; invalid input never reaches the store. |
| 3. Erros são domínio | The shared service reuses `toErrorPayload` and stable domain codes (`SERVICE_NOT_FOUND`, `INCIDENT_NOT_FOUND`, `INCIDENT_ALREADY_RESOLVED`, `PERSISTENCE_ERROR`). Results are `{ok:false,error}` with `isError: true`; startup failures are diagnostics on stderr. |
| 4. Teste é parte da tarefa | New tests in `src/tests/mcp-server.test.ts` and `src/tests/mcp-stdio.test.ts`; existing `tool-descriptions.test.ts` and store/incident tests protect the extracted contracts. `npm run typecheck` and `npm test` remain green. |
| 5. Segurança por padrão | No secrets; env loaded only at runtime by the npm script; no `.env` read by tests; no stdout logging; local process with no network listener. |
| 6. Spec antes de código | Spec `spec.md` and this plan precede implementation. |
| 7. Pequeno e reversível | One dependency, one shared contract module, one shared service module, one MCP adapter pair and tests. The extraction preserves existing behavior and can be reverted independently. |
| 8. Funções puras | Tool descriptors, serialization and error-payload formatting are pure; effects are confined to `OpsStore` calls and the transport edge. |
| 9. Persistência SQLite | Reuses the existing store and `OPSPILOT_DB`; no DDL, prepared statement or seed change. Tests use `":memory:"` with deterministic options where needed. |
| Stack obrigatória | Node 24, TypeScript ESM strict, zod, `node:test` via `tsx`, `node:sqlite`. The MCP SDK is a feature-required addition, not a replacement for the mandated stack. |

**Gate result**: PASS — no violations; `Complexity Tracking` remains empty.

**Re-check post-design (Phase 1)**: PASS — the final design keeps the MCP adapter thin, routes all behavior through a shared service, reuses zod at the boundary, isolates effects in the store, and adds no persistence or secret handling. The stdout/stderr rule has both a static test and a subprocess test.

## Project Structure

### Documentation (this feature)

```text
specs/006-mcp-ops-server/
├── plan.md              # This file (/speckit.plan command output)
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output
├── contracts/
│   └── mcp-server.md    # Phase 1 output
└── tasks.md             # Phase 2 output (/speckit.tasks command - NOT created by /speckit.plan)
```

### Source Code (repository root)

```text
src/
├── mcp/
│   ├── server.ts              # NEW: executable stdio entrypoint, env/store lifecycle, stderr-only diagnostics
│   └── ops-mcp-server.ts      # NEW: createOpsMcpServer({ store }) factory and registerTool wiring
├── services/
│   ├── ops-tool-contracts.ts  # NEW: names, descriptions and zod schemas for the three tools (single source)
│   └── ops-tool-service.ts    # NEW: list/open/resolve operations, error translation, result serialization
├── agents/
│   └── tools.ts               # EDIT: consume shared contracts/service; remove duplicated schemas and handlers
└── tests/
    ├── mcp-server.test.ts     # NEW: in-process tools/list + tools/call contract and behavior
    └── mcp-stdio.test.ts      # NEW: spawned entrypoint handshake, tool list, stdout purity, source scan
```

Root files:

```text
package.json                   # EDIT: add @modelcontextprotocol/sdk, raise zod range, add "mcp" script
package-lock.json              # EDIT: dependency resolution
```

**Structure Decision**: Single project. The inbound MCP adapter lives under `src/mcp/`, the shared operation layer under `src/services/`, and the existing store remains the model/persistence boundary. The executable path required by the feature is `src/mcp/server.ts`; the factory is separated so tests can import it without auto-starting a process. The three tool definitions are extracted from `src/agents/tools.ts` so that both the LangChain adapter and the MCP adapter read exactly the same names, descriptions, schemas and operations.

## Implementation Outline

### Phase A — Setup and dependency

1. Add `@modelcontextprotocol/sdk@^1.32.2` and set `zod` to `^3.25.0` in `package.json`; refresh the lockfile.
2. Add `"mcp": "node --env-file-if-exists=.env --import tsx src/mcp/server.ts"` to `package.json` scripts.
3. Record the green baseline with `npm run typecheck` and `npm test` before code changes.

### Phase B — Shared single source of truth

1. Create `src/services/ops-tool-contracts.ts` with the existing `alertStatusFilterSchema`, `severitySchema`, `listAlertsInputSchema`, `openIncidentInputSchema`, `resolveIncidentInputSchema`, plus exported `*_TOOL_NAME` and `*_TOOL_DESCRIPTION` constants. Preserve the exact current text and `.describe()` calls.
2. Create `src/services/ops-tool-service.ts` with pure serialization (`serializeToolResult`) and the three operations (`listAlertsResult`, `openIncidentResult`, `resolveIncidentResult`) returning the `{ok:true,...} | {ok:false,error}` envelope. Domain errors use `toErrorPayload`.
3. Refactor `src/agents/tools.ts` to build the three LangChain tools from the shared descriptors and operations. Do not change any observable output: existing tests must pass untouched.
4. Run `npm run typecheck` and `npm test`; confirm no behavior drift.

### Phase C — MCP adapter

1. Create `src/mcp/ops-mcp-server.ts` with `createOpsMcpServer({ store, version? })` returning an `McpServer` named `opspilot`. Register exactly the three shared descriptors with `registerTool(name, { description, inputSchema: schema.shape }, handler)`.
2. Handlers call the shared operations and return `{ content: [{ type: "text", text: serializeToolResult(result) }], isError: !result.ok }`.
3. Do not register `list_incidents`, `consultar_runbook` or `check_provider_status`.
4. Create `src/mcp/server.ts`: create `createSqliteOpsStore()`, create the server, connect `StdioServerTransport`, close the store on transport close and on `SIGINT`/`SIGTERM`. Catch startup errors, write `[opspilot-mcp] ...` to stderr and set `process.exitCode = 1`. Never write to stdout.

### Phase D — Tests

1. `src/tests/mcp-server.test.ts` (write first, expect failure):
   - Connect a SDK `Client` to `createOpsMcpServer` through `InMemoryTransport.createLinkedPair()`.
   - Assert `tools/list` contains exactly `list_alerts`, `open_incident`, `resolve_incident`; assert required fields, enums, min/max lengths and descriptions.
   - Call each tool against a deterministic `SqliteOpsStore({ path: ":memory:" })`; assert success envelopes, state changes, domain errors and `isError`.
   - Call with invalid arguments and then with a valid call; assert the server remains available.
   - Assert shared descriptions equal the LangChain tool descriptions.
2. `src/tests/mcp-stdio.test.ts`:
   - Spawn the real entrypoint with `StdioClientTransport` using `process.execPath`, `--import tsx`, `src/mcp/server.ts`, `OPSPILOT_DB=:memory:` and `stderr: "pipe"`.
   - Initialize, list tools, call `list_alerts`, close. The successful handshake proves stdout carries only protocol messages.
   - Scan `src/mcp/**` sources for `console.log`, `console.info` and `process.stdout.write`; assert none.
3. Run `npm run typecheck` and `npm test` until green.

### Phase E — Polish

1. Verify `npm run mcp` starts and waits for stdin; verify `npm run --silent mcp` is safe when launched through npm.
2. Verify startup failure with an invalid `OPSPILOT_DB` produces a stderr diagnostic and non-zero exit.
3. Re-run the full suite and typecheck before committing.

## Complexity Tracking

> **Fill ONLY if Constitution Check has violations that must be justified**

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| (nenhuma) | — | — |
