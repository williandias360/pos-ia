import assert from "node:assert/strict";
import { test } from "node:test";
import type { TraceEvent } from "../agents/strategy.js";
import { logTraceEvent, logTrace } from "../obs/logger.js";

function captureLines(run: () => void): string[] {
  const lines: string[] = [];
  const originalWrite = process.stdout.write.bind(process.stdout);
  process.stdout.write = (chunk: unknown): boolean => {
    lines.push(String(chunk));
    return true;
  };
  try {
    run();
  } finally {
    process.stdout.write = originalWrite;
  }
  return lines.filter((line) => line.length > 0);
}

const trace: TraceEvent[] = [
  { type: "route", route: "react", reason: "escolhido", node: "roteador" },
  { type: "answer", content: "resposta", node: "react" },
];

test("obs-logger: exactly one JSON line per trace event", () => {
  const lines = captureLines(() =>
    logTrace(trace, { level: "info", requestId: "req-1", timestamp: "2026-01-01T00:00:00.000Z" }),
  );

  assert.equal(lines.length, trace.length);
});

test("obs-logger: each line is valid JSON with metadata only and no payload", () => {
  const lines = captureLines(() =>
    logTrace(trace, { level: "info", requestId: "req-1", timestamp: "2026-01-01T00:00:00.000Z" }),
  );

  for (const line of lines) {
    const parsed = JSON.parse(line);
    assert.equal(parsed.requestId, "req-1");
    assert.equal(parsed.level, "info");
    assert.equal(parsed.timestamp, "2026-01-01T00:00:00.000Z");
    assert.ok(typeof parsed.node === "string");
    assert.ok(typeof parsed.type === "string");
    // Payloads must NOT appear in log lines.
    assert.equal(parsed.payload, undefined);
  }

  // The answer event carries content; confirm it's not leaked as a payload field.
  const answerLine = JSON.parse(lines[1]);
  assert.equal(answerLine.type, "answer");
  assert.equal(answerLine.node, "react");
  assert.equal(answerLine.payload, undefined);
});

test("obs-logger: logTraceEvent emits a single metadata-only line", () => {
  const lines = captureLines(() =>
    logTraceEvent({
      level: "info",
      requestId: "req-2",
      node: "roteador",
      type: "route",
      timestamp: "2026-01-01T00:00:00.000Z",
    }),
  );

  assert.equal(lines.length, 1);
  const parsed = JSON.parse(lines[0]);
  assert.deepEqual(parsed, {
    level: "info",
    requestId: "req-2",
    node: "roteador",
    type: "route",
    timestamp: "2026-01-01T00:00:00.000Z",
  });
});
