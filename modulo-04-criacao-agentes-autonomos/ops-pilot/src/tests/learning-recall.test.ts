import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createLearningService } from "../learning/service.js";
import { SqliteMemoryStore } from "../memory/sqlite-memory-store.js";
import { FakeLearningEvaluator } from "./helpers/learning.js";
import { FakeEmbeddingProvider, axisEmbedding } from "./helpers/memory-store.js";

// Contract: data-model.md -> LearnedFact.fact, Memory.fact

test("a learned fact is recovered by a later recall", async () => {
  const store = new SqliteMemoryStore({
    connection: new DatabaseSync(":memory:"),
    embeddings: new FakeEmbeddingProvider(() => axisEmbedding(0)),
  });
  const evaluator = new FakeLearningEvaluator({
    decisions: [
      { hasLearning: true, fact: "Trabalho no time de checkout." },
    ],
  });
  const service = createLearningService({ evaluator, memoryStore: store });

  try {
    const result = await service.evaluate({
      userId: "user-a",
      message: "Trabalho no time de checkout.",
    });

    assert.deepEqual(result, { status: "learned", created: true });

    const recalled = await store.recall("user-a", "Qual time cuida dos pagamentos?");

    assert.equal(recalled.length, 1);
    assert.equal(recalled[0]?.memory.userId, "user-a");
    assert.equal(recalled[0]?.memory.fact, "Trabalho no time de checkout.");
    assert.ok((recalled[0]?.score ?? 0) >= 0.3);
  } finally {
    store.close();
  }
});

test("the learned fact stays isolated to the requesting user", async () => {
  const store = new SqliteMemoryStore({
    connection: new DatabaseSync(":memory:"),
    embeddings: new FakeEmbeddingProvider(() => axisEmbedding(0)),
  });
  const service = createLearningService({
    evaluator: new FakeLearningEvaluator({
      decisions: [{ hasLearning: true, fact: "Prefiro alertas por serviço." }],
    }),
    memoryStore: store,
  });

  try {
    await service.evaluate({
      userId: "user-a",
      message: "Prefiro alertas por serviço.",
    });

    assert.deepEqual(await store.recall("user-b", "alertas"), []);
  } finally {
    store.close();
  }
});
