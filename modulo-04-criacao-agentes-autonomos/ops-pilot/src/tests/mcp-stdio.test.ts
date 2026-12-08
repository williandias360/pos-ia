import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const SERVER_PATH = fileURLToPath(new URL("../mcp/server.ts", import.meta.url));
const MCP_DIR = fileURLToPath(new URL("../mcp", import.meta.url));

function serverEnv(overrides: Record<string, string> = {}): Record<string, string> {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  );

  return { ...env, OPSPILOT_DB: ":memory:", ...overrides };
}

function runServer(
  env: Record<string, string>,
  timeoutMs = 15000,
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ["--import", "tsx", SERVER_PATH],
      {
        cwd: process.cwd(),
        env,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("server did not exit in time"));
    }, timeoutMs);

    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

test(
  "the real stdio server initializes, lists exactly three tools and serves a call",
  { timeout: 30000 },
  async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ["--import", "tsx", SERVER_PATH],
      cwd: process.cwd(),
      env: serverEnv(),
      stderr: "pipe",
    });
    const client = new Client({ name: "opspilot-stdio-test", version: "1.0.0" });

    try {
      await client.connect(transport);

      const { tools } = await client.listTools();
      assert.deepEqual(
        tools.map((tool) => tool.name).sort(),
        ["list_alerts", "open_incident", "resolve_incident"],
      );

      const result = await client.callTool({
        name: "list_alerts",
        arguments: { status: "firing" },
      });
      assert.notEqual(result.isError, true);

      const content = (result as { content?: Array<{ type: string; text?: string }> })
        .content;
      assert.ok(content?.[0]);
      assert.equal(content[0].type, "text");
      const payload = JSON.parse(content[0].text ?? "{}") as {
        ok: boolean;
        alerts: unknown[];
      };
      assert.equal(payload.ok, true);
      assert.equal(payload.alerts.length, 3);
    } finally {
      await client.close();
    }
  },
);

test(
  "the server process writes no diagnostics to stdout and fails cleanly on startup errors",
  { timeout: 30000 },
  async () => {
    const failed = await runServer(
      serverEnv({ OPSPILOT_DB: "/dev/null/opspilot/invalid.db" }),
    );

    assert.notEqual(failed.code, 0);
    assert.equal(failed.stdout, "");
    assert.match(failed.stderr, /\[opspilot-mcp\] falha ao iniciar:/);
  },
);

test("src/mcp sources never write to stdout", async () => {
  const entries = await readdir(MCP_DIR, { recursive: true, withFileTypes: true });
  const sources = entries.filter(
    (entry) => entry.isFile() && entry.name.endsWith(".ts"),
  );

  assert.ok(sources.length > 0);

  for (const entry of sources) {
    const filePath = join(entry.parentPath, entry.name);
    const source = await readFile(filePath, "utf8");

    assert.doesNotMatch(
      source,
      /console\.(log|info)\s*\(/,
      `${filePath} must not use console.log/info`,
    );
    assert.doesNotMatch(
      source,
      /process\.stdout\.write/,
      `${filePath} must not write to stdout`,
    );
  }
});
