import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../http/server.js";
import { FakeConversationStore } from "./helpers/conversation-store.js";
import { FakeRegistry, startTestServer } from "./helpers/http-chat.js";
import { FakeMemoryStore } from "./helpers/memory-store.js";

test("summary read endpoint returns the latest summary without raw history", async () => {
  const store = new FakeConversationStore();
  const conversation = await store.create();
  await store.append(conversation.id, [{ role: "user", content: "raw secret phrase" }]);
  const summary = {
    conversationId: conversation.id,
    text: "- Fato: checkout em observação.",
    createdAt: "2026-12-14T10:22:00.000Z",
    tokenEstimate: 8,
    throughSequence: 1,
  };
  await store.setSummary(summary);

  const server = await startTestServer(createApp({
    registry: new FakeRegistry({}),
    conversationStore: store,
    memoryStore: new FakeMemoryStore(),
  }));

  try {
    const response = await fetch(`${server.url}/conversations/${conversation.id}/summary`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      text: summary.text,
      createdAt: summary.createdAt,
      tokenEstimate: summary.tokenEstimate,
    });
    const second = await fetch(`${server.url}/conversations/${conversation.id}/summary`);
    assert.doesNotMatch(JSON.stringify(await second.json()), /raw secret phrase/);
  } finally {
    await server.close();
  }
});

test("summary read endpoint returns null for missing or unsummarized conversations", async () => {
  const store = new FakeConversationStore();
  const conversation = await store.create();
  const server = await startTestServer(createApp({
    registry: new FakeRegistry({}),
    conversationStore: store,
    memoryStore: new FakeMemoryStore(),
  }));

  try {
    const empty = await fetch(`${server.url}/conversations/${conversation.id}/summary`);
    assert.equal(empty.status, 200);
    assert.equal(await empty.json(), null);
    const missing = await fetch(`${server.url}/conversations/not-found/summary`);
    assert.equal(missing.status, 200);
    assert.equal(await missing.json(), null);
    const blank = await fetch(`${server.url}/conversations/%20/summary`);
    assert.equal(blank.status, 400);
  } finally {
    await server.close();
  }
});
