import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  ConversationNotFoundError,
  InvalidHistoryLimitError,
} from "../agents/errors.js";
import { HISTORY_WINDOW } from "../store/conversation-store.js";
import { SqliteConversationStore } from "../store/sqlite-conversation-store.js";

function makeStore() {
  let id = 0;
  let tick = 0;

  return new SqliteConversationStore({
    path: ":memory:",
    idGenerator: () => `id-${++id}`,
    now: () => `2026-12-08T12:00:${String(tick++).padStart(2, "0")}.000Z`,
  });
}

test("create returns a conversation with id and timestamps", async () => {
  const store = makeStore();

  const conversation = await store.create();

  assert.equal(conversation.id, "id-1");
  assert.equal(conversation.createdAt, "2026-12-08T12:00:00.000Z");
  assert.equal(conversation.updatedAt, "2026-12-08T12:00:00.000Z");
});

test("append stores messages with ordered sequences and updates the conversation", async () => {
  const store = makeStore();
  const conversation = await store.create();

  const messages = await store.append(conversation.id, [
    { role: "user", content: "primeira" },
    { role: "assistant", content: "resposta" },
  ]);

  assert.deepEqual(
    messages.map((message) => [message.sequence, message.role, message.content]),
    [
      [1, "user", "primeira"],
      [2, "assistant", "resposta"],
    ],
  );
  assert.equal(messages[0]?.conversationId, conversation.id);
  assert.equal(messages[0]?.id, "id-2");
  assert.equal(messages[1]?.id, "id-3");

  const history = await store.lastMessages(conversation.id);
  assert.deepEqual(
    history.map((message) => message.content),
    ["primeira", "resposta"],
  );
});

test("lastMessages returns an empty list for an existing empty conversation", async () => {
  const store = makeStore();
  const conversation = await store.create();

  assert.deepEqual(await store.lastMessages(conversation.id), []);
});

test("lastMessages throws CONVERSATION_NOT_FOUND for an unknown conversation", async () => {
  const store = makeStore();

  await assert.rejects(
    store.lastMessages("missing"),
    (error: unknown) =>
      error instanceof ConversationNotFoundError && error.code === "CONVERSATION_NOT_FOUND",
  );

  await assert.rejects(
    store.append("missing", [{ role: "user", content: "x" }]),
    (error: unknown) =>
      error instanceof ConversationNotFoundError && error.code === "CONVERSATION_NOT_FOUND",
  );
});

test("lastMessages isolates conversations", async () => {
  const store = makeStore();
  const first = await store.create();
  const second = await store.create();

  await store.append(first.id, [{ role: "user", content: "da primeira" }]);
  await store.append(second.id, [{ role: "user", content: "da segunda" }]);

  assert.deepEqual(
    (await store.lastMessages(first.id)).map((message) => message.content),
    ["da primeira"],
  );
  assert.deepEqual(
    (await store.lastMessages(second.id)).map((message) => message.content),
    ["da segunda"],
  );
});

test("lastMessages returns the default window of 8 most recent messages in order", async () => {
  const store = makeStore();
  const conversation = await store.create();
  const messages = Array.from({ length: 16 }, (_, index) => ({
    role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
    content: `m${index + 1}`,
  }));

  await store.append(conversation.id, messages);

  const history = await store.lastMessages(conversation.id);

  assert.equal(HISTORY_WINDOW, 8);
  assert.equal(history.length, 8);
  assert.deepEqual(
    history.map((message) => message.content),
    messages.slice(-8).map((message) => message.content),
  );
  assert.deepEqual(
    history.map((message) => message.sequence),
    Array.from({ length: 8 }, (_, index) => index + 9),
  );
});

test("summary rows persist the merge watermark and displaced message lookup is ordered", async () => {
  const store = makeStore();
  const conversation = await store.create();
  await store.append(conversation.id, Array.from({ length: 12 }, (_, index) => ({
    role: index % 2 === 0 ? "user" as const : "assistant" as const,
    content: `m${index + 1}`,
  })));

  assert.equal(await store.countMessages(conversation.id), 12);
  assert.deepEqual(
    (await store.messagesThrough(conversation.id, 8)).map((message) => message.sequence),
    [1, 2, 3, 4, 5, 6, 7, 8],
  );
  assert.equal(await store.getSummary(conversation.id), null);

  const summary = {
    conversationId: conversation.id,
    text: "- Fato: checkout em observação.",
    createdAt: "2026-12-08T12:00:00.000Z",
    tokenEstimate: 8,
    throughSequence: 8,
  };
  await store.setSummary(summary);
  assert.deepEqual(await store.getSummary(conversation.id), summary);

  await store.setSummary({ ...summary, text: "- Decisão: manter observação.", throughSequence: 8 });
  assert.equal((await store.getSummary(conversation.id))?.throughSequence, 8);
  assert.equal((await store.getSummary(conversation.id))?.text, "- Decisão: manter observação.");
  store.close();
});

test("lastMessages honors a custom positive limit", async () => {
  const store = makeStore();
  const conversation = await store.create();

  await store.append(conversation.id, [
    { role: "user", content: "a" },
    { role: "assistant", content: "b" },
    { role: "user", content: "c" },
  ]);

  assert.deepEqual(
    (await store.lastMessages(conversation.id, 2)).map((message) => message.content),
    ["b", "c"],
  );
});

test("lastMessages rejects invalid limits", async () => {
  const store = makeStore();
  const conversation = await store.create();

  for (const limit of [0, -1, 1.5, Number.NaN]) {
    await assert.rejects(
      store.lastMessages(conversation.id, limit),
      (error: unknown) =>
        error instanceof InvalidHistoryLimitError && error.code === "INVALID_HISTORY_LIMIT",
    );
  }
});

test("DDL is idempotent when the same connection is reused", async () => {
  const db = new DatabaseSync(":memory:");
  const first = new SqliteConversationStore({ connection: db });
  const conversation = await first.create();
  await first.append(conversation.id, [{ role: "user", content: "persistente" }]);

  const second = new SqliteConversationStore({ connection: db });

  assert.deepEqual(
    (await second.lastMessages(conversation.id)).map((message) => message.content),
    ["persistente"],
  );
});

test("SQLite rejects invalid role, empty content, invalid sequence and orphan messages", () => {
  const db = new DatabaseSync(":memory:");
  const store = new SqliteConversationStore({ connection: db });

  db.prepare("INSERT INTO conversations (id, created_at, updated_at) VALUES (?, ?, ?)").run(
    "conv",
    "2026-12-08T12:00:00.000Z",
    "2026-12-08T12:00:00.000Z",
  );

  assert.throws(
    () =>
      db
        .prepare(
          "INSERT INTO messages (id, conversation_id, role, content, sequence, created_at) VALUES (?,?,?,?,?,?)",
        )
        .run("m1", "conv", "system", "x", 1, "2026-12-08T12:00:00.000Z"),
    /CHECK constraint failed/,
  );
  assert.throws(
    () =>
      db
        .prepare(
          "INSERT INTO messages (id, conversation_id, role, content, sequence, created_at) VALUES (?,?,?,?,?,?)",
        )
        .run("m2", "conv", "user", "   ", 2, "2026-12-08T12:00:00.000Z"),
    /CHECK constraint failed/,
  );
  assert.throws(
    () =>
      db
        .prepare(
          "INSERT INTO messages (id, conversation_id, role, content, sequence, created_at) VALUES (?,?,?,?,?,?)",
        )
        .run("m3", "conv", "user", "x", 0, "2026-12-08T12:00:00.000Z"),
    /CHECK constraint failed/,
  );
  assert.throws(
    () =>
      db
        .prepare(
          "INSERT INTO messages (id, conversation_id, role, content, sequence, created_at) VALUES (?,?,?,?,?,?)",
        )
        .run("m4", "missing", "user", "x", 1, "2026-12-08T12:00:00.000Z"),
    /FOREIGN KEY constraint failed/,
  );

  store.close();
});

test("conversation history persists across store instances on a file", async () => {
  const directory = mkdtempSync(join(tmpdir(), "opspilot-conversation-"));
  const path = join(directory, "opspilot.db");

  try {
    const first = new SqliteConversationStore({ path });
    const conversation = await first.create();
    await first.append(conversation.id, [
      { role: "user", content: "antes" },
      { role: "assistant", content: "depois" },
    ]);
    first.close();

    const second = new SqliteConversationStore({ path });

    assert.deepEqual(
      (await second.lastMessages(conversation.id)).map((message) => message.content),
      ["antes", "depois"],
    );

    second.close();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
