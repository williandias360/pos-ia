import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createLearningService,
  type LearningServiceOptions,
} from "../learning/service.js";
import { FakeLearningEvaluator } from "./helpers/learning.js";
import { FakeMemoryStore } from "./helpers/memory-store.js";

// Contract: data-model.md -> LearningRequest.userId, LearningRequest.message,
// LearningResult.status, LearningResult.created, LearnedFact.userId,
// LearnedFact.fact, LearnedFact.createdAt, Memory.userId, Memory.fact

function build(options: {
  decision?: { hasLearning: boolean; fact: string };
  evaluator?: FakeLearningEvaluator;
  memoryStore?: FakeMemoryStore;
}) {
  const evaluator =
    options.evaluator ??
    new FakeLearningEvaluator({
      decisions: [options.decision ?? { hasLearning: false, fact: "" }],
    });
  const memoryStore = options.memoryStore ?? new FakeMemoryStore();
  const service = createLearningService({ evaluator, memoryStore });

  return { evaluator, memoryStore, service };
}

test("valid durable fact is remembered once as learned", async () => {
  const { memoryStore, service } = build({
    decision: { hasLearning: true, fact: "  Trabalho no time de checkout.  " },
  });

  const result = await service.evaluate({
    userId: "user-a",
    message: "Trabalho no time de checkout.",
  });

  assert.deepEqual(result, { status: "learned", created: true });
  assert.deepEqual(memoryStore.rememberCalls, [
    { userId: "user-a", fact: "Trabalho no time de checkout." },
  ]);
  assert.equal(memoryStore.memories.at(-1)?.userId, "user-a");
  assert.equal(memoryStore.memories.at(-1)?.fact, "Trabalho no time de checkout.");
  assert.equal(typeof memoryStore.memories.at(-1)?.createdAt, "string");
});

test("hasLearning false produces not_learned without writing", async () => {
  const { memoryStore, service } = build({
    decision: { hasLearning: false, fact: "Trabalho no time de checkout." },
  });

  const result = await service.evaluate({
    userId: "user-a",
    message: "Qual time cuida dos pagamentos?",
  });

  assert.deepEqual(result, { status: "not_learned", created: false });
  assert.equal(memoryStore.rememberCalls.length, 0);
});

test("blank, multiline and oversized facts produce not_learned without writing", async () => {
  const facts = ["   ", "linha 1\nlinha 2", "a".repeat(501)];

  for (const fact of facts) {
    const { memoryStore, service } = build({
      decision: { hasLearning: true, fact },
    });

    const result = await service.evaluate({ userId: "user-a", message: "x" });

    assert.deepEqual(result, { status: "not_learned", created: false });
    assert.equal(memoryStore.rememberCalls.length, 0);
  }
});

test("a store duplicate produces duplicate without a new memory", async () => {
  const memoryStore = new FakeMemoryStore({
    facts: { "user-a": ["Prefiro alertas por serviço."] },
  });
  const { service } = build({
    decision: { hasLearning: true, fact: "Prefiro alertas por serviço." },
    memoryStore,
  });

  const result = await service.evaluate({
    userId: "user-a",
    message: "Prefiro alertas por serviço.",
  });

  assert.deepEqual(result, { status: "duplicate", created: false });
  assert.equal(memoryStore.rememberCalls.length, 1);
  assert.equal(memoryStore.memories.length, 1);
});

test("evaluator failure produces failed and never rejects", async () => {
  const evaluator = new FakeLearningEvaluator({
    error: new Error("segredo interno do avaliador"),
  });
  const { memoryStore, service } = build({ evaluator });

  const result = await service.evaluate({
    userId: "user-a",
    message: "Minha senha é hunter2",
  });

  assert.deepEqual(result, { status: "failed", created: false });
  assert.equal(memoryStore.rememberCalls.length, 0);
  assert.doesNotMatch(JSON.stringify(result), /hunter2|segredo interno|senha/i);
});

test("memory failure produces failed and never rejects", async () => {
  const memoryStore = new FakeMemoryStore({
    rememberFailure: new Error("segredo interno da memória"),
  });
  const { service } = build({
    decision: { hasLearning: true, fact: "Trabalho no time de checkout." },
    memoryStore,
  });

  const result = await service.evaluate({
    userId: "user-a",
    message: "Trabalho no time de checkout.",
  });

  assert.deepEqual(result, { status: "failed", created: false });
  assert.doesNotMatch(JSON.stringify(result), /segredo interno|checkout/i);
});

test("blank userId or message produces invalid without evaluating", async () => {
  const { evaluator, memoryStore, service } = build({
    decision: { hasLearning: true, fact: "Trabalho no time de checkout." },
  });

  assert.deepEqual(
    await service.evaluate({ userId: "   ", message: "x" }),
    { status: "invalid", created: false },
  );
  assert.deepEqual(
    await service.evaluate({ userId: "user-a", message: "   " }),
    { status: "invalid", created: false },
  );
  assert.equal(evaluator.calls.length, 0);
  assert.equal(memoryStore.rememberCalls.length, 0);
});

test("evaluate passes only the last user message to the evaluator", async () => {
  const { evaluator, service } = build({
    decision: { hasLearning: false, fact: "" },
  });

  await service.evaluate({
    userId: "user-a",
    message: "  Prefiro alertas por serviço.  ",
  });

  assert.deepEqual(evaluator.calls, ["Prefiro alertas por serviço."]);
});

test("schedule returns immediately and runs evaluate in the background", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const evaluator = new FakeLearningEvaluator({
    handler: async () => {
      await gate;
      return { hasLearning: true, fact: "Trabalho no time de checkout." };
    },
  });
  const memoryStore = new FakeMemoryStore();
  const service = createLearningService({ evaluator, memoryStore });

  const returned = service.schedule({
    userId: "user-a",
    message: "Trabalho no time de checkout.",
  });

  assert.equal(returned, undefined);
  assert.equal(evaluator.calls.length, 0);

  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(evaluator.calls, ["Trabalho no time de checkout."]);
  assert.equal(memoryStore.rememberCalls.length, 0);

  release();
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(memoryStore.rememberCalls.length, 1);
});

test("schedule contains evaluator and memory failures", async () => {
  const evaluator = new FakeLearningEvaluator({
    error: new Error("falha do avaliador"),
  });
  const memoryStore = new FakeMemoryStore({
    rememberFailure: new Error("falha da memória"),
  });
  const service = createLearningService({ evaluator, memoryStore });

  service.schedule({ userId: "user-a", message: "x" });
  await new Promise<void>((resolve) => setImmediate(resolve));

  assert.equal(evaluator.calls.length, 1);
  assert.equal(memoryStore.rememberCalls.length, 0);
});

test("the service keeps using the request userId", async () => {
  const { memoryStore, service } = build({
    decision: { hasLearning: true, fact: "Prefiro alertas agrupados." },
  });

  await service.evaluate({ userId: "user-b", message: "prefiro alertas agrupados" });

  assert.deepEqual(memoryStore.rememberCalls, [
    { userId: "user-b", fact: "Prefiro alertas agrupados." },
  ]);
});

test("secret facts never reach remember even with hasLearning true", async () => {
  const cases = [
    "Minha senha é hunter2",
    "token: abc123",
    "postgres://user:password@localhost:5432/opspilot",
    "Authorization: Bearer abc123def456",
    "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc123def456",
  ];

  for (const fact of cases) {
    const { memoryStore, service } = build({
      decision: { hasLearning: true, fact },
    });

    const result = await service.evaluate({ userId: "user-a", message: fact });

    assert.deepEqual(result, { status: "secret", created: false });
    assert.equal(memoryStore.rememberCalls.length, 0);
    assert.doesNotMatch(JSON.stringify(result), /hunter2|abc123|password/i);
  }
});

test("an invalid evaluator decision is contained as failed", async () => {
  const evaluator = new FakeLearningEvaluator({
    error: new Error("O avaliador não produziu uma decisão válida."),
  });
  const { memoryStore, service } = build({ evaluator });

  const result = await service.evaluate({
    userId: "user-a",
    message: "Trabalho no time de checkout.",
  });

  assert.deepEqual(result, { status: "failed", created: false });
  assert.equal(memoryStore.rememberCalls.length, 0);
});

test("LearningServiceOptions requires an evaluator and a memory store", () => {
  const options: LearningServiceOptions = {
    evaluator: new FakeLearningEvaluator({
      decisions: [{ hasLearning: false, fact: "" }],
    }),
    memoryStore: new FakeMemoryStore(),
  };

  assert.equal(typeof createLearningService(options).evaluate, "function");
});
