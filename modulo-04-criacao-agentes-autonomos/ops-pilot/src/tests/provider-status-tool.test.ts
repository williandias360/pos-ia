import assert from "node:assert/strict";
import { test } from "node:test";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { createAgentTools } from "../agents/tools.js";
import { SqliteOpsStore } from "../store/sqlite-ops-store.js";
import { PROVIDER_STATUS_ENDPOINTS } from "../services/provider-status-service.js";
import type {
  FetchLike,
  HttpStatusResponse,
} from "../services/provider-status-service.js";

function response(status: number, body: unknown): HttpStatusResponse {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  };
}

function timeoutError(): Error {
  const error = new Error("The operation was aborted due to timeout");
  error.name = "TimeoutError";
  return error;
}

interface ToolHarness {
  store: SqliteOpsStore;
  tool: StructuredToolInterface;
  calls: Array<{ url: string; signal: AbortSignal }>;
}

function buildTool(items: Array<HttpStatusResponse | Error>): ToolHarness {
  const calls: Array<{ url: string; signal: AbortSignal }> = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({ url, signal: init.signal });
    const next = items.shift();

    if (next === undefined) {
      throw new Error("unexpected fetch call");
    }

    if (next instanceof Error) {
      throw next;
    }

    return next;
  };

  const store = new SqliteOpsStore({ path: ":memory:" });
  const tools = createAgentTools(store, { providerStatusFetch: fetchImpl });
  const tool = tools.find((candidate) => candidate.name === "check_provider_status");

  assert.ok(tool, "check_provider_status should be registered");

  return { store, tool, calls };
}

test("check_provider_status defaults to github", async () => {
  const { store, tool, calls } = buildTool([
    response(200, {
      status: { indicator: "none", description: "All Systems Operational" },
    }),
  ]);

  const result = (await tool.invoke({})) as string;

  assert.equal(result, "GitHub: none — All Systems Operational");
  assert.equal(calls[0]?.url, PROVIDER_STATUS_ENDPOINTS.github);

  store.close();
});

test("check_provider_status resolves the requested cloudflare status", async () => {
  const { store, tool, calls } = buildTool([
    response(200, {
      status: { indicator: "major", description: "Major Service Outage" },
    }),
  ]);

  const result = (await tool.invoke({ provider: "cloudflare" })) as string;

  assert.equal(result, "Cloudflare: major — Major Service Outage");
  assert.equal(calls[0]?.url, PROVIDER_STATUS_ENDPOINTS.cloudflare);

  store.close();
});

test("check_provider_status rejects providers outside the enum before fetching", async () => {
  const { store, tool, calls } = buildTool([
    response(200, {
      status: { indicator: "none", description: "All Systems Operational" },
    }),
  ]);

  await assert.rejects(() => tool.invoke({ provider: "aws" }));
  assert.equal(calls.length, 0);

  store.close();
});

test("check_provider_status returns a readable timeout observation instead of throwing", async () => {
  const { store, tool } = buildTool([timeoutError(), timeoutError()]);

  const result = (await tool.invoke({})) as string;

  assert.equal(typeof result, "string");
  assert.match(result, /Não foi possível consultar o status do GitHub/);
  assert.match(result, /tempo esgotado \(5s\) após 2 tentativas/);
  assert.ok(!result.startsWith("{"));

  store.close();
});

test("check_provider_status returns a readable network observation instead of throwing", async () => {
  const { store, tool } = buildTool([new Error("ECONNRESET"), new Error("ENOTFOUND")]);

  const result = (await tool.invoke({ provider: "cloudflare" })) as string;

  assert.match(result, /Não foi possível consultar o status do Cloudflare/);
  assert.match(result, /falha de rede após 2 tentativas/);
  assert.ok(!result.includes('"ok":false'));

  store.close();
});

test("check_provider_status returns a readable HTTP observation for a 4xx", async () => {
  const { store, tool, calls } = buildTool([response(404, {})]);

  const result = (await tool.invoke({})) as string;

  assert.match(result, /Não foi possível consultar o status do GitHub: HTTP 404\./);
  assert.equal(calls.length, 1);

  store.close();
});

test("check_provider_status returns a readable observation for a persistent 5xx", async () => {
  const { store, tool, calls } = buildTool([response(503, {}), response(503, {})]);

  const result = (await tool.invoke({})) as string;

  assert.match(result, /Não foi possível consultar o status do GitHub: HTTP 503 após 2 tentativas\./);
  assert.equal(calls.length, 2);

  store.close();
});

test("check_provider_status returns a readable observation for an invalid response", async () => {
  const { store, tool, calls } = buildTool([response(200, { status: {} })]);

  const result = (await tool.invoke({})) as string;

  assert.match(result, /Não foi possível consultar o status do GitHub: resposta inválida\./);
  assert.equal(calls.length, 1);

  store.close();
});
