import assert from "node:assert/strict";
import { test } from "node:test";
import { AIMessage } from "@langchain/core/messages";
import { SummarizationFailedError } from "../agents/errors.js";
import {
  buildSummarizerPrompt,
  capSummary,
  summarizeDisplacedMessages,
} from "../services/summarization-service.js";
import { ScriptedChatModel } from "./helpers/scripted-chat-model.js";
import { FakeConversationStore, seedWithTurns } from "./helpers/conversation-store.js";

test("summarizer prompt follows the supplied instructions and redacts detected secrets", async () => {
  const store = new FakeConversationStore();
  const conversationId = await seedWithTurns(store, 4, [
    "A senha do banco é hunter2",
    "A decisão foi manter checkout em observação.",
  ]);
  const messages = await store.messagesThrough(conversationId, 8);
  const prompt = buildSummarizerPrompt(messages, "- Fato: serviço checkout.");

  assert.match(prompt, /no máximo 150 tokens/);
  assert.match(prompt, /decisões tomadas/);
  assert.match(prompt, /Resumo anterior/);
  assert.match(prompt, /tópicos telegráficos/);
  assert.doesNotMatch(prompt, /hunter2/);
  assert.match(prompt, /conteúdo sensível omitido/);
});

test("capSummary enforces the approximate 150-token chars-over-four limit", () => {
  const capped = capSummary("x".repeat(1000));
  assert.ok(Array.from(capped).length <= 600);
});

test("persisted summary removes detected credentials and email addresses", async () => {
  const store = new FakeConversationStore();
  const conversationId = await seedWithTurns(store, 8);
  const llm = new ScriptedChatModel([
    new AIMessage("- Fato: checkout estável.\n- Contato: pessoa@example.com\n- Credencial: password hunter2"),
  ]);

  const summary = await summarizeDisplacedMessages({
    store, conversationId, llm, writeEvent: () => {},
  });

  assert.match(summary?.text ?? "", /checkout estável/);
  assert.match(summary?.text ?? "", /email omitido/);
  assert.doesNotMatch(summary?.text ?? "", /pessoa@example.com|hunter2|password/);
});

test("summarization waits for eight displaced messages and summarizes exactly that batch", async () => {
  const store = new FakeConversationStore();
  const conversationId = await seedWithTurns(store, 4);
  const llm = new ScriptedChatModel([new AIMessage("- Decisão: manter checkout em observação.\n- Pendente: confirmar com infra.")]);
  const emitted: unknown[] = [];
  const output: string[] = [];

  const early = await summarizeDisplacedMessages({
    store, conversationId, llm,
    onEmit: (event) => emitted.push(event),
    writeEvent: (chunk) => output.push(chunk),
  });
  assert.equal(early, null);
  assert.equal(llm.calls, 0);

  await seedWithTurnsOnExisting(store, conversationId, 4);
  const summary = await summarizeDisplacedMessages({
    store, conversationId, llm,
    onEmit: (event) => emitted.push(event),
    writeEvent: (chunk) => output.push(chunk),
  });

  assert.equal(llm.calls, 1);
  assert.equal(summary?.throughSequence, 8);
  assert.equal(summary?.tokenEstimate, 19);
  assert.match(String(llm.received[0]?.[0]?.content), /decisões tomadas/);
  assert.match(String(llm.received[0]?.[0]?.content), /pergunta 1/);
  assert.equal(emitted.length, 1);
  assert.equal(output.length, 1);
  assert.deepEqual(JSON.parse(output[0]!), emitted[0]);
});

test("summary is merged with the prior summary after another eight messages leave the window", async () => {
  const store = new FakeConversationStore();
  const conversationId = await seedWithTurns(store, 8);
  const llm = new ScriptedChatModel([
    new AIMessage("- Fato: serviço checkout.\n- Pendente: confirmar rollback."),
    new AIMessage("- Fato: serviço checkout.\n- Decisão: rollback adiado.\n- Pendente: confirmar com infra."),
  ]);
  const events: unknown[] = [];

  const first = await summarizeDisplacedMessages({
    store, conversationId, llm, writeEvent: () => {}, onEmit: (event) => events.push(event),
  });
  assert.equal(first?.throughSequence, 8);
  const noNewBatch = await summarizeDisplacedMessages({
    store, conversationId, llm, writeEvent: () => {}, onEmit: (event) => events.push(event),
  });
  assert.equal(noNewBatch?.throughSequence, 8);
  assert.equal(llm.calls, 1);
  assert.equal(events.length, 1);

  await seedWithTurnsOnExisting(store, conversationId, 2);
  const afterFour = await summarizeDisplacedMessages({
    store, conversationId, llm, writeEvent: () => {}, onEmit: (event) => events.push(event),
  });
  assert.equal(afterFour?.throughSequence, 8);
  assert.equal(llm.calls, 1);
  assert.equal(events.length, 1);

  await seedWithTurnsOnExisting(store, conversationId, 2);
  const second = await summarizeDisplacedMessages({
    store, conversationId, llm, writeEvent: () => {}, onEmit: (event) => events.push(event),
  });
  assert.equal(second?.throughSequence, 16);
  assert.match(second?.text ?? "", /rollback adiado/);
  assert.match(second?.text ?? "", /confirmar com infra/);
  assert.equal(llm.calls, 2);
  assert.equal(events.length, 2);
});

test("first summary includes every displaced message when more than eight already left the window", async () => {
  const store = new FakeConversationStore();
  const conversationId = await seedWithTurns(store, 10);
  const llm = new ScriptedChatModel([new AIMessage("- Fato: resumo dos tópicos antigos." )]);
  const events: Array<{ messageCount: number }> = [];

  const summary = await summarizeDisplacedMessages({
    store,
    conversationId,
    llm,
    onEmit: (event) => events.push(event),
    writeEvent: () => {},
  });

  assert.equal(summary?.throughSequence, 12);
  assert.equal(events[0]?.messageCount, 12);
  assert.equal(llm.calls, 1);
});

test("failed summarization leaves the previous persisted summary untouched", async () => {
  const store = new FakeConversationStore();
  const conversationId = await seedWithTurns(store, 8);
  await store.setSummary({
    conversationId,
    text: "- Fato: checkout em observação.",
    createdAt: "2026-01-01T00:00:00.000Z",
    tokenEstimate: 8,
    throughSequence: 8,
  });
  await seedWithTurnsOnExisting(store, conversationId, 8);
  const llm = { invoke: async () => { throw new Error("offline"); } } as never;

  await assert.rejects(() => summarizeDisplacedMessages({ store, conversationId, llm, writeEvent: () => {} }));
  assert.equal((await store.getSummary(conversationId))?.throughSequence, 8);
  assert.match((await store.getSummary(conversationId))?.text ?? "", /checkout/);
});

test("failed summarization is not retried on every request without a new batch", async () => {
  const store = new FakeConversationStore();
  const conversationId = await seedWithTurns(store, 8);
  let calls = 0;
  const llm = { invoke: async () => { calls += 1; throw new Error("offline"); } } as never;

  await assert.rejects(() => summarizeDisplacedMessages({ store, conversationId, llm, writeEvent: () => {} }));
  assert.equal(await summarizeDisplacedMessages({ store, conversationId, llm, writeEvent: () => {} }), null);
  assert.equal(calls, 1);

  await seedWithTurnsOnExisting(store, conversationId, 4);
  await assert.rejects(() => summarizeDisplacedMessages({ store, conversationId, llm, writeEvent: () => {} }));
  assert.equal(calls, 2);
});

test("summarizer timeout is reported as a domain failure", async () => {
  const store = new FakeConversationStore();
  const conversationId = await seedWithTurns(store, 8);
  const llm = { invoke: async () => new Promise(() => {}) } as never;

  await assert.rejects(
    () => summarizeDisplacedMessages({ store, conversationId, llm, timeoutMs: 1, writeEvent: () => {} }),
    SummarizationFailedError,
  );
});

test("concurrent requests for one conversation emit and persist one summary batch", async () => {
  const store = new FakeConversationStore();
  const conversationId = await seedWithTurns(store, 8);
  const llm = new ScriptedChatModel([new AIMessage("- Fato: checkout estável.")]);
  const events: unknown[] = [];

  const results = await Promise.all([
    summarizeDisplacedMessages({
      store, conversationId, llm,
      onEmit: (event) => events.push(event),
      writeEvent: () => {},
    }),
    summarizeDisplacedMessages({
      store, conversationId, llm,
      onEmit: (event) => events.push(event),
      writeEvent: () => {},
    }),
  ]);

  assert.equal(llm.calls, 1);
  assert.equal(events.length, 1);
  assert.equal(results.filter(Boolean).length, 2);
  assert.equal((await store.getSummary(conversationId))?.throughSequence, 8);
});

async function seedWithTurnsOnExisting(
  store: FakeConversationStore,
  conversationId: string,
  turns: number,
): Promise<void> {
  for (let turn = 0; turn < turns; turn += 1) {
    const next = store.getConversationTotalMessages(conversationId) / 2 + 1;
    await store.append(conversationId, [
      { role: "user", content: `pergunta ${next}` },
      { role: "assistant", content: `resposta ${next}` },
    ]);
  }
}
