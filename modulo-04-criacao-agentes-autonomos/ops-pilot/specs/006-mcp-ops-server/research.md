# Research: Servidor MCP do OpsPilot

**Feature**: `006-mcp-ops-server` | **Date**: 2026-12-07

## Decisions

### 1. SDK line and versions

- **Decision**: Add `@modelcontextprotocol/sdk@^1.32.2` (current v1 stable line) and raise `zod` to `^3.25.0` (already resolved to `3.25.76` in `node_modules`). Keep Node.js 24 LTS and TypeScript ESM strict.
- **Rationale**: The user explicitly requested `@modelcontextprotocol/sdk`. Version 1.32.2 is the latest v1 release and supports the 2025-11-25 MCP spec. Its peer dependency is `zod ^3.25 || ^4`, so the existing v3 schemas remain compatible. The SDK also ships `McpServer`, `StdioServerTransport`, `InMemoryTransport` and `Client`, which cover production and test paths without extra libraries.
- **Alternatives considered**:
  - SDK v2 (`@modelcontextprotocol/server` + `@modelcontextprotocol/client`): rejected because it is a different package surface than the one requested and would require a newer spec target.
  - Pinning an older v1 version: rejected because 1.32.2 is the supported latest v1 and has the fixes needed for `registerTool`, in-memory transports and client helpers.

### 2. High-level `McpServer` with `registerTool`

- **Decision**: Build the server with `McpServer` from `@modelcontextprotocol/sdk/server/mcp.js` and register each tool through `registerTool(name, { description, inputSchema }, handler)`. Pass the raw shape of the existing zod objects via `schema.shape`.
- **Rationale**: The high-level API handles `tools/list`, `tools/call`, capability negotiation, input validation and error wrapping. `inputSchema` accepts a `ZodRawShape`; using `schema.shape` keeps field descriptions and constraints from the existing zod objects. The SDK parses incoming arguments before the handler and returns a tool error result when validation fails, satisfying boundary validation without a second parsing layer.
- **Alternatives considered**:
  - Low-level `Server` with manual `ListToolsRequestSchema`/`CallToolRequestSchema` handlers: rejected because it duplicates protocol plumbing and increases the chance of stdout or error-shape mistakes.
  - Re-registering schemas as plain JSON Schema: rejected because it breaks the single-source-of-truth requirement and risks drift from the LangChain tools.

### 3. Shared contracts and shared operation service

- **Decision**: Extract the three tool descriptors (`list_alerts`, `open_incident`, `resolve_incident`) into a new pure module `src/services/ops-tool-contracts.ts`, containing the existing zod object schemas plus name/description constants. Extract the three operations into `src/services/ops-tool-service.ts`, which executes against `OpsStore`, maps errors with `toErrorPayload` and serializes the `{ok:true,...}` / `{ok:false,error}` envelope. Both `src/agents/tools.ts` and the MCP adapter consume these modules.
- **Rationale**: Importing only the zod schemas from `src/agents/tools.ts` would make the MCP layer depend on LangChain and would leave operation logic duplicated. Moving schemas, descriptions and operations into a neutral service module gives one definition for names, descriptions, input contracts, success payloads and error payloads. It also keeps `agents/tools.ts` thin and preserves its observable behavior, which existing tests already lock down.
- **Alternatives considered**:
  - Duplicating schemas/handlers in `src/mcp`: explicitly rejected by the feature's single-source-of-truth requirement.
  - Calling the LangChain tool's `invoke()` from MCP: rejected because it couples the adapter to LangChain, hides typed results and makes MCP error mapping awkward.
  - Leaving schemas in `agents/tools.ts` and importing them from MCP: rejected because it pulls LangChain into the MCP path and keeps descriptions in the wrong layer.

### 4. stdio entrypoint and testable factory

- **Decision**: `src/mcp/server.ts` is the executable entrypoint: it creates the runtime SQLite store, creates the MCP server through a factory in `src/mcp/ops-mcp-server.ts`, connects `StdioServerTransport` and wires cleanup. Tests import the factory directly. `createOpsMcpServer` accepts `{ store, version? }` and has no implicit process startup.
- **Rationale**: Separating the entrypoint from the factory avoids auto-starting the server when tests import it, keeps transport concerns at the edge and lets tests inject an in-memory SQLite store. The entrypoint stays exactly where the feature requested it.
- **Alternatives considered**:
  - A single `server.ts` with an `import.meta.url === pathToFileURL(process.argv[1]).href` guard: workable but brittle under tsx and harder to test.
  - Starting the server from a separate script path: rejected because the user specified `src/mcp/server.ts` as the script target.

### 5. Transport and stdout purity

- **Decision**: Production uses only `StdioServerTransport`. Diagnostics use `process.stderr.write` exclusively. No `console.log`, `console.info` or direct `process.stdout.write` is allowed in `src/mcp/**`. Tests include a source scan for stdout writes and a spawned stdio test that must complete the MCP handshake and `tools/list` successfully.
- **Rationale**: Under stdio, stdout is the JSON-RPC channel; any extra byte corrupts the stream. A successful `StdioClientTransport` handshake proves the process wrote only protocol messages. A static scan catches the mistake earlier and keeps the rule enforceable in review.
- **Alternatives considered**:
  - Relying only on code review: rejected because the failure is catastrophic and easy to reintroduce.
  - Logging through the MCP `logging` capability: unnecessary for this feature; diagnostics are process-level and belong on stderr.

### 6. Store lifecycle and environment

- **Decision**: Reuse `createSqliteOpsStore()` from `src/store/sqlite-runtime.ts`, which reads `OPSPILOT_DB` and defaults to `./data/opspilot.db`. Tests inject `new SqliteOpsStore({ path: ":memory:", ...deterministic seed options })`. The npm script becomes `node --env-file-if-exists=.env --import tsx src/mcp/server.ts`. The store closes when the transport closes and on `SIGINT`/`SIGTERM`.
- **Rationale**: This preserves the exact persistence and seeding behavior of HTTP/CLI, adds no new schema or query, and keeps tests off the filesystem. `--env-file-if-exists` loads local configuration before the store is constructed. Tests must not load `.env`. Because `npm run` prints its script banner on stdout, an MCP client that spawns through npm must use `npm run --silent mcp` or invoke the underlying `node` command directly; the plan and quickstart document this.
- **Alternatives considered**:
  - A new store factory for MCP: rejected as unnecessary duplication.
  - `tsx src/mcp/server.ts` without `--env-file-if-exists`: rejected because it would not load local env variables before opening the store.

### 7. Result and error contract

- **Decision**: Tool handlers return `content: [{ type: "text", text: serialize(result) }]` with `isError: !result.ok`. Domain errors are converted with the existing `toErrorPayload()` into `{ok:false,error:{code,message}}`, exactly like the agent tools. Input validation failures are produced by the SDK before the handler and returned as `isError: true` text results.
- **Rationale**: This preserves the existing agent-tool envelope while giving MCP clients the standard `isError` signal. Stable domain codes (`SERVICE_NOT_FOUND`, `INCIDENT_NOT_FOUND`, `INCIDENT_ALREADY_RESOLVED`) remain visible. No exception escapes the handler, so the server stays alive.
- **Alternatives considered**:
  - Throwing from the handler: rejected because it loses the stable JSON envelope and can terminate a tool call unpredictably.
  - Returning MCP structured content only: rejected because it diverges from the existing tools' text contract.

### 8. Startup failure behavior

- **Decision**: `main()` catches startup errors, writes a single diagnostic line to stderr with a stable prefix (for example `[opspilot-mcp]`) and sets `process.exitCode = 1`. It never writes to stdout. Normal shutdown closes the store before exit.
- **Rationale**: Startup failures (invalid `OPSPILOT_DB`, permission errors, SQLite failures) must be visible to the client and operator without corrupting the protocol stream.
- **Alternatives considered**:
  - Silent exit: rejected because failures would be undiagnosable.
  - Printing to stdout: forbidden by the feature's critical rule.

### 9. Testing strategy

- **Decision**: Use `node:test` via tsx with three layers:
  1. In-process contract test with `InMemoryTransport.createLinkedPair()` and the SDK `Client`: initialize, list tools, assert exactly three names, assert required fields/enums/defaults, call each tool, verify success and domain errors.
  2. Spawned stdio test with `StdioClientTransport` running `src/mcp/server.ts` with `OPSPILOT_DB=:memory:` and `stderr: "pipe"`: initialize, list tools, call `list_alerts`, close, and assert the process did not write diagnostics to stdout. The handshake itself is the strongest guard.
  3. Static source scan over `src/mcp/**` rejecting `console.log`, `console.info` and `process.stdout.write`.
- **Rationale**: The in-process layer is fast and covers contracts/behavior; the subprocess layer proves the real entrypoint and npm script shape; the static scan enforces the critical rule cheaply. No network or external client is required.
- **Alternatives considered**:
  - Only in-process tests: would not catch stdout pollution or entrypoint wiring errors.
  - Only subprocess tests: slower and harder to diagnose, while still needing in-process tests for domain behavior.

## Resolved unknowns

| Unknown | Resolution |
|---------|------------|
| Which MCP SDK line/version? | `@modelcontextprotocol/sdk@^1.32.2` (v1 stable). |
| Does the SDK accept existing zod objects directly? | `registerTool` accepts a raw shape; use `schema.shape`, preserving descriptions. |
| How to avoid duplicating schemas and behavior? | Shared `ops-tool-contracts.ts` and `ops-tool-service.ts` consumed by both adapters. |
| Which store does the MCP server use? | Existing `createSqliteOpsStore()` / `OPSPILOT_DB`; tests use `:memory:`. |
| How to test stdio without an external client? | SDK `Client` + `InMemoryTransport` and `StdioClientTransport` spawning the real entrypoint. |
| How to guarantee stdout purity? | No stdout writes in `src/mcp/**`, static scan plus successful stdio handshake test. |
| How to load env in the npm script? | `node --env-file-if-exists=.env --import tsx src/mcp/server.ts`. |

No `NEEDS CLARIFICATION` items remain.
