import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT_PATH = fileURLToPath(
  new URL("../../scripts/conversa-longa.sh", import.meta.url),
);

interface StubResponse {
  status: number;
  body: string;
}

interface ScriptRun {
  code: number;
  stdout: string;
  stderr: string;
}

function runScript(env: Record<string, string>): Promise<ScriptRun> {
  return new Promise((resolve) => {
    execFile(
      "bash",
      [SCRIPT_PATH],
      { env: { PATH: process.env.PATH ?? "", ...env } },
      (error, stdout, stderr) => {
        const exitCode =
          error && typeof (error as { code?: unknown }).code === "number"
            ? (error as { code: number }).code
            : 0;

        resolve({ code: exitCode, stdout, stderr });
      },
    );
  });
}

async function withStub(
  respond: (
    call: number,
    body: Record<string, unknown>,
    response: ServerResponse,
  ) => StubResponse,
  run: (url: string, requests: Array<Record<string, unknown>>) => Promise<void>,
): Promise<void> {
  const requests: Array<Record<string, unknown>> = [];
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];

    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      let parsed: Record<string, unknown> = {};

      try {
        parsed = raw.length > 0 ? (JSON.parse(raw) as Record<string, unknown>) : {};
      } catch {
        parsed = {};
      }

      requests.push(parsed);
      const result = respond(requests.length, parsed, response);
      response.writeHead(result.status, { "content-type": "application/json" });
      response.end(result.body);
    });
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;

  try {
    await run(`http://127.0.0.1:${port}`, requests);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

function chatBody(promptTokens: number | null, conversationId = "conv-1"): string {
  return JSON.stringify({
    answer: "ok",
    trace: [{ type: "answer", content: "ok", node: "react" }],
    conversationId,
    metrics: {
      llmCalls: 1,
      latencyMs: 0,
      historyMessages: 0,
      promptTokens,
      contextBreakdown: {
        system: 0,
        history: 0,
        memories: 0,
        request: 1,
        total: 1,
      },
    },
  });
}

test("conversa-longa prints one promptTokens line per turn and reuses the conversation", async () => {
  await withStub(
    (call) => ({ status: 200, body: chatBody(call === 3 ? null : call * 100) }),
    async (url, requests) => {
      const result = await runScript({ BASE_URL: url, TURNS: "3" });

      assert.equal(result.code, 0);
      assert.deepEqual(result.stdout.trimEnd().split("\n"), [
        "turno 1: promptTokens=100",
        "turno 2: promptTokens=200",
        "turno 3: promptTokens=n/a",
      ]);
      assert.match(result.stderr, /conversa=conv-1/);

      assert.equal(requests.length, 3);
      assert.equal(requests[0]?.conversationId, undefined);
      assert.equal(requests[1]?.conversationId, "conv-1");
      assert.equal(requests[2]?.conversationId, "conv-1");
      assert.equal(requests[0]?.userId, "u-longa");
      assert.notEqual(requests[0]?.message, requests[1]?.message);
    },
  );
});

test("conversa-longa cycles messages when TURNS exceeds the message list", async () => {
  await withStub(
    () => ({ status: 200, body: chatBody(7) }),
    async (url, requests) => {
      const result = await runScript({ BASE_URL: url, TURNS: "12" });

      assert.equal(result.code, 0);
      assert.equal(result.stdout.trimEnd().split("\n").length, 12);
      assert.deepEqual(requests[0]?.message, requests[11]?.message);
    },
  );
});

test("conversa-longa fails with a non-zero exit on HTTP errors", async () => {
  await withStub(
    () => ({ status: 500, body: JSON.stringify({ code: "INTERNAL_ERROR" }) }),
    async (url) => {
      const result = await runScript({ BASE_URL: url, TURNS: "2" });

      assert.notEqual(result.code, 0);
      assert.equal(result.stdout, "");
      assert.match(result.stderr, /HTTP 500/);
    },
  );
});

test("conversa-longa fails with a non-zero exit on invalid JSON", async () => {
  await withStub(
    () => ({ status: 200, body: "não é json" }),
    async (url) => {
      const result = await runScript({ BASE_URL: url, TURNS: "1" });

      assert.notEqual(result.code, 0);
      assert.match(result.stderr, /JSON inválido/);
    },
  );
});

test("conversa-longa fails with a non-zero exit without conversationId", async () => {
  await withStub(
    () => ({
      status: 200,
      body: JSON.stringify({
        answer: "ok",
        metrics: { promptTokens: 10 },
      }),
    }),
    async (url) => {
      const result = await runScript({ BASE_URL: url, TURNS: "1" });

      assert.notEqual(result.code, 0);
      assert.match(result.stderr, /conversationId ausente/);
    },
  );
});

test("conversa-longa fails with a non-zero exit without metrics.promptTokens", async () => {
  await withStub(
    () => ({
      status: 200,
      body: JSON.stringify({
        answer: "ok",
        conversationId: "conv-1",
        metrics: { llmCalls: 1, latencyMs: 0, historyMessages: 0 },
      }),
    }),
    async (url) => {
      const result = await runScript({ BASE_URL: url, TURNS: "1" });

      assert.notEqual(result.code, 0);
      assert.match(result.stderr, /promptTokens ausente ou inválido/);
    },
  );
});

test("conversa-longa rejects an invalid TURNS before any request", async () => {
  await withStub(
    () => ({ status: 200, body: chatBody(10) }),
    async (url, requests) => {
      const zero = await runScript({ BASE_URL: url, TURNS: "0" });
      const text = await runScript({ BASE_URL: url, TURNS: "dois" });

      assert.notEqual(zero.code, 0);
      assert.notEqual(text.code, 0);
      assert.match(zero.stderr, /TURNS/);
      assert.equal(requests.length, 0);
    },
  );
});

test("conversa-longa fails with a non-zero exit when the server is unreachable", async () => {
  const result = await runScript({ BASE_URL: "http://127.0.0.1:1", TURNS: "1" });

  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /servidor inacessível/);
});
