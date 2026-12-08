import assert from "node:assert/strict";
import { test } from "node:test";
import { ProviderStatusError } from "../agents/errors.js";
import {
  PROVIDER_STATUS_ENDPOINTS,
  fetchProviderStatus,
  providerStatusPayloadSchema,
  type FetchLike,
  type HttpStatusResponse,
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

function sequenceFetch(items: Array<HttpStatusResponse | Error>) {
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

  return { fetchImpl, calls };
}

test("fetches github status and formats a single line", async () => {
  const { fetchImpl, calls } = sequenceFetch([
    response(200, {
      status: { indicator: "none", description: "All Systems Operational" },
    }),
  ]);

  const line = await fetchProviderStatus("github", { fetchImpl });

  assert.equal(line, "GitHub: none — All Systems Operational");
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.url, PROVIDER_STATUS_ENDPOINTS.github);
  assert.ok(calls[0]?.signal instanceof AbortSignal);
});

test("fetches cloudflare status from its own endpoint", async () => {
  const { fetchImpl, calls } = sequenceFetch([
    response(200, {
      status: { indicator: "minor", description: "Partially Degraded Service" },
    }),
  ]);

  const line = await fetchProviderStatus("cloudflare", { fetchImpl });

  assert.equal(line, "Cloudflare: minor — Partially Degraded Service");
  assert.equal(calls[0]?.url, PROVIDER_STATUS_ENDPOINTS.cloudflare);
});

test("normalizes whitespace and caps a long description", async () => {
  const longDescription = `All\n  Systems\tOperational ${"x".repeat(240)}`;
  const { fetchImpl } = sequenceFetch([
    response(200, { status: { indicator: "none", description: longDescription } }),
  ]);

  const line = await fetchProviderStatus("github", { fetchImpl });
  const description = line.split(" — ")[1] ?? "";

  assert.ok(line.startsWith("GitHub: none — All Systems Operational x"));
  assert.ok(!/[\n\r\t]/.test(line));
  assert.equal(description.length, 200);
  assert.ok(description.endsWith("…"));
});

test("validates the payload shape and rejects empty required fields", () => {
  assert.throws(() =>
    providerStatusPayloadSchema.parse({
      status: { indicator: "", description: "All Systems Operational" },
    }),
  );
  assert.throws(() =>
    providerStatusPayloadSchema.parse({
      status: { indicator: "none" },
    }),
  );
  assert.deepEqual(
    providerStatusPayloadSchema.parse({
      status: {
        indicator: "none",
        description: "All Systems Operational",
        extra: "ignored",
      },
      extra: "ignored",
    }),
    { status: { indicator: "none", description: "All Systems Operational" } },
  );
});

test("retries a timeout exactly once before failing", async () => {
  const { fetchImpl, calls } = sequenceFetch([timeoutError(), timeoutError()]);

  await assert.rejects(
    () => fetchProviderStatus("github", { fetchImpl }),
    (error: unknown) => {
      assert.ok(error instanceof ProviderStatusError);
      assert.equal(error.code, "PROVIDER_STATUS_TIMEOUT");
      assert.equal(error.attempts, 2);
      assert.match(error.message, /tempo esgotado \(5s\) após 2 tentativas/);
      return true;
    },
  );
  assert.equal(calls.length, 2);
});

test("succeeds on the retry after a timeout", async () => {
  const { fetchImpl, calls } = sequenceFetch([
    timeoutError(),
    response(200, {
      status: { indicator: "none", description: "All Systems Operational" },
    }),
  ]);

  const line = await fetchProviderStatus("github", { fetchImpl });

  assert.equal(line, "GitHub: none — All Systems Operational");
  assert.equal(calls.length, 2);
});

test("retries a network failure exactly once and can succeed", async () => {
  const { fetchImpl, calls } = sequenceFetch([
    new Error("ECONNRESET"),
    response(200, {
      status: { indicator: "none", description: "All Systems Operational" },
    }),
  ]);

  const line = await fetchProviderStatus("github", { fetchImpl });

  assert.equal(line, "GitHub: none — All Systems Operational");
  assert.equal(calls.length, 2);
});

test("fails with a network observation after two attempts", async () => {
  const { fetchImpl, calls } = sequenceFetch([
    new Error("ECONNRESET"),
    new Error("ENOTFOUND"),
  ]);

  await assert.rejects(
    () => fetchProviderStatus("cloudflare", { fetchImpl }),
    (error: unknown) => {
      assert.ok(error instanceof ProviderStatusError);
      assert.equal(error.code, "PROVIDER_STATUS_NETWORK");
      assert.equal(error.attempts, 2);
      assert.match(error.message, /falha de rede após 2 tentativas/);
      return true;
    },
  );
  assert.equal(calls.length, 2);
});

test("retries a 5xx exactly once and can succeed", async () => {
  const { fetchImpl, calls } = sequenceFetch([
    response(503, {}),
    response(200, {
      status: { indicator: "minor", description: "Partially Degraded Service" },
    }),
  ]);

  const line = await fetchProviderStatus("github", { fetchImpl });

  assert.equal(line, "GitHub: minor — Partially Degraded Service");
  assert.equal(calls.length, 2);
});

test("fails with an HTTP observation after persistent 5xx", async () => {
  const { fetchImpl, calls } = sequenceFetch([
    response(503, {}),
    response(503, {}),
  ]);

  await assert.rejects(
    () => fetchProviderStatus("github", { fetchImpl }),
    (error: unknown) => {
      assert.ok(error instanceof ProviderStatusError);
      assert.equal(error.code, "PROVIDER_STATUS_HTTP");
      assert.equal(error.attempts, 2);
      assert.match(error.message, /HTTP 503 após 2 tentativas/);
      return true;
    },
  );
  assert.equal(calls.length, 2);
});

test("does not retry a 4xx and reports the status", async () => {
  const { fetchImpl, calls } = sequenceFetch([response(404, {})]);

  await assert.rejects(
    () => fetchProviderStatus("github", { fetchImpl }),
    (error: unknown) => {
      assert.ok(error instanceof ProviderStatusError);
      assert.equal(error.code, "PROVIDER_STATUS_HTTP");
      assert.equal(error.attempts, 1);
      assert.match(error.message, /HTTP 404\./);
      return true;
    },
  );
  assert.equal(calls.length, 1);
});

test("does not retry invalid JSON and reports an invalid response", async () => {
  let calls = 0;
  const fetchImpl: FetchLike = async () => {
    calls += 1;
    return {
      status: 200,
      ok: true,
      json: async () => {
        throw new SyntaxError("invalid json");
      },
    };
  };

  await assert.rejects(
    () => fetchProviderStatus("github", { fetchImpl }),
    (error: unknown) => {
      assert.ok(error instanceof ProviderStatusError);
      assert.equal(error.code, "PROVIDER_STATUS_INVALID_RESPONSE");
      assert.equal(error.attempts, 1);
      assert.match(error.message, /resposta inválida/);
      return true;
    },
  );
  assert.equal(calls, 1);
});

test("does not retry a payload outside the schema", async () => {
  const { fetchImpl, calls } = sequenceFetch([
    response(200, { status: { indicator: "none" } }),
  ]);

  await assert.rejects(
    () => fetchProviderStatus("github", { fetchImpl }),
    (error: unknown) => {
      assert.ok(error instanceof ProviderStatusError);
      assert.equal(error.code, "PROVIDER_STATUS_INVALID_RESPONSE");
      assert.equal(error.attempts, 1);
      return true;
    },
  );
  assert.equal(calls.length, 1);
});
