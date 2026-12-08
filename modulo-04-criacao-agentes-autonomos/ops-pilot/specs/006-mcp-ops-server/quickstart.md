# Quickstart: Servidor MCP do OpsPilot

**Feature**: `006-mcp-ops-server` | **Date**: 2026-12-07

This guide validates the feature end-to-end. The contracts live in [contracts/mcp-server.md](./contracts/mcp-server.md) and the entities in [data-model.md](./data-model.md); this file only explains how to run and verify.

## Prerequisites

- Node.js 24 LTS and npm.
- Repository dependencies installed.
- No external network, MCP client install or database server is required for the automated tests.
- `OPSPILOT_DB` is optional; when omitted, the runtime uses `./data/opspilot.db`.

## 1. Install dependencies

```bash
npm install
```

This adds `@modelcontextprotocol/sdk@^1.32.2` and reconciles `zod` with the SDK peer range (`^3.25.0`).

## 2. Run the automated validation

```bash
npm run typecheck
npm test
```

Focused run for this feature:

```bash
node --import tsx --test src/tests/mcp-server.test.ts src/tests/mcp-stdio.test.ts
```

Expected outcomes:

- `typecheck` exits with code 0.
- `mcp-server.test.ts` proves the in-process `tools/list` contains exactly `list_alerts`, `open_incident` and `resolve_incident`, with the expected required fields and enums.
- The same test calls each tool against an in-memory SQLite store and verifies success, domain errors and continued availability after an invalid call.
- `mcp-stdio.test.ts` spawns the real `src/mcp/server.ts`, completes the MCP handshake, lists tools and proves the stdio channel is not polluted.
- The source scan finds no `console.log`, `console.info` or `process.stdout.write` under `src/mcp/`.
- Existing tests, including `tool-descriptions.test.ts`, remain green because the shared descriptions are preserved.

## 3. Start the server manually

```bash
npm run mcp
```

Expected behavior:

- The process waits for JSON-RPC input on stdin.
- It writes nothing to stdout until a client sends protocol messages.
- Diagnostics, if any, appear only on stderr.
- On `Ctrl+C` or stdin close, the process closes the store and exits.

> **Client configuration note**: `npm run` prints its script banner on stdout. When an MCP client spawns the server through npm, use `npm run --silent mcp` or configure the client to run the underlying command directly:
>
> ```text
> node --env-file-if-exists=.env --import tsx src/mcp/server.ts
> ```

## 4. Inspect with an MCP client

Using the official inspector:

```bash
npx @modelcontextprotocol/inspector node --env-file-if-exists=.env --import tsx src/mcp/server.ts
```

Or configure your MCP client with the direct command shown above, in the repository root.

After connecting, open the tools list. Expected tool names:

```text
list_alerts
open_incident
resolve_incident
```

Expected absence:

```text
list_incidents        (not exposed)
consultar_runbook     (not exposed)
check_provider_status (not exposed)
```

## 5. Validate the contract manually

### `list_alerts`

Call with:

```json
{ "status": "firing" }
```

Expected: success text containing `{"ok":true,"alerts":[...]}` with only firing alerts.

Call with `{ "status": "bogus" }`: expected `isError: true` and no store access.

Call with `{}`: expected `isError: true` because `status` is required.

### `open_incident`

Call with:

```json
{
  "title": "Latência alta no checkout",
  "service": "Checkout",
  "severity": "high"
}
```

Expected: `{"ok":true,"incident":{...}}` with `status: "open"`, `resolvedAt: null` and the service resolved to `svc-checkout`.

Call with a nonexistent service: expected `{"ok":false,"error":{"code":"SERVICE_NOT_FOUND",...}}` with `isError: true`.

### `resolve_incident`

Call with an existing open incident ID such as:

```json
{ "id": "inc-001" }
```

Expected: `{"ok":true,"incident":{...}}` with `status: "resolved"`.

Call the same ID again: expected `{"ok":false,"error":{"code":"INCIDENT_ALREADY_RESOLVED",...}}`.

Call an unknown ID: expected `{"ok":false,"error":{"code":"INCIDENT_NOT_FOUND",...}}`.

## 6. Validate stdout purity

Static check:

```bash
rg "console\.(log|info)|process\.stdout\.write" src/mcp || true
```

Expected: no matches.

Runtime smoke check (no client connected):

```bash
timeout 2 node --env-file-if-exists=.env --import tsx src/mcp/server.ts \
  > /tmp/opspilot-mcp.stdout 2> /tmp/opspilot-mcp.stderr || true
test ! -s /tmp/opspilot-mcp.stdout && echo "stdout limpo"
```

Expected:

- `stdout limpo` is printed.
- `/tmp/opspilot-mcp.stdout` is empty.
- `/tmp/opspilot-mcp.stderr` may contain Node.js experimental warnings (for example `node:sqlite`), which is acceptable because diagnostics belong on stderr.

## 7. Validate shared-source behavior

1. Start the server against a deterministic database or the seeded local database.
2. Invoke `list_alerts`, `open_incident` and `resolve_incident` through MCP.
3. Compare the JSON text with the same calls made through the existing agent tools in `createAgentTools`.
4. Confirm the tool descriptions shown by `tools/list` are the same as the LangChain tool descriptions.
5. Confirm `open_incident` through MCP is visible to a subsequent `list_alerts`/agent call using the same `OPSPILOT_DB`.

## Troubleshooting

| Symptom | Likely cause | Action |
|---------|--------------|--------|
| Client reports parse errors immediately | Something wrote to stdout | Search `src/mcp/**` for stdout writes; rerun the stdio test. |
| Server exits at startup | Invalid `OPSPILOT_DB`, permissions or SQLite failure | Read stderr; the diagnostic starts with `[opspilot-mcp]`. |
| `npm run mcp` fails in a client | npm banner on stdout | Use `npm run --silent mcp` or the direct `node` command. |
| Tool list shows extra tools | Registration was expanded beyond the feature scope | Remove everything except the three shared descriptors. |
| Invalid arguments crash the server | Boundary validation bypassed | Ensure the SDK validates `inputSchema` and the handler does not parse raw arguments. |
