import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  factsMatch,
  normalizeFactForComparison,
} from "../memory/fact.js";
import { SqliteMemoryStore } from "../memory/sqlite-memory-store.js";
import {
  FakeEmbeddingProvider,
  axisEmbedding,
} from "./helpers/memory-store.js";

// Contract: data-model.md -> Memory.fact, ForgetPreferenceInput.fact,
// MemoryStore.forgetByFact, ForgetByFactResult.removed,
// ForgetByFactResult.removedCount, Memory.userId

test("normalizeFactForComparison trims, removes one bullet, collapses spaces and lowercases", () => {
  assert.equal(
    normalizeFactForComparison("  - PREFIRO   alertas\tpor serviço.  "),
    "prefiro alertas por serviço.",
  );
  assert.equal(
    normalizeFactForComparison("* prefiro alertas"),
    "prefiro alertas",
  );
  assert.equal(
    normalizeFactForComparison("• prefiro alertas"),
    "prefiro alertas",
  );
  assert.equal(
    normalizeFactForComparison("Prefiro alertas"),
    "prefiro alertas",
  );
});

test("factsMatch requires exact equality after normalization", () => {
  assert.equal(
    factsMatch("Prefiro alertas por serviço.", "- PREFIRO   ALERTAS POR SERVIÇO."),
    true,
  );
  assert.equal(
    factsMatch("Prefiro alertas por serviço.", "Prefiro alertas agrupados."),
    false,
  );
  assert.equal(factsMatch("   ", "   "), false);
  assert.equal(factsMatch("", "prefiro alertas"), false);
});

function createStore(): SqliteMemoryStore {
  return new SqliteMemoryStore({
    connection: new DatabaseSync(":memory:"),
    embeddings: new FakeEmbeddingProvider(() => axisEmbedding(0)),
  });
}

test("forgetByFact removes an exact normalized match of the user", async () => {
  const store = createStore();

  try {
    await store.remember("user-a", "Prefiro alertas por serviço.");

    const result = await store.forgetByFact(
      "user-a",
      "- PREFIRO   ALERTAS POR SERVIÇO.",
    );

    assert.deepEqual(result, { removed: true, removedCount: 1 });
    assert.deepEqual(await store.recall("user-a", "alertas"), []);
  } finally {
    store.close();
  }
});

test("forgetByFact removes all duplicate matches of the user", async () => {
  let call = 0;
  const store = new SqliteMemoryStore({
    connection: new DatabaseSync(":memory:"),
    embeddings: new FakeEmbeddingProvider(() => axisEmbedding(call++)),
  });

  try {
    await store.remember("user-a", "Prefiro alertas por serviço.");
    await store.remember("user-a", "Prefiro alertas por serviço.");

    const result = await store.forgetByFact("user-a", "prefiro alertas por serviço.");

    assert.deepEqual(result, { removed: true, removedCount: 2 });
    assert.deepEqual(await store.recall("user-a", "alertas"), []);
  } finally {
    store.close();
  }
});

test("forgetByFact never crosses users", async () => {
  const store = new SqliteMemoryStore({
    connection: new DatabaseSync(":memory:"),
    embeddings: new FakeEmbeddingProvider(() => axisEmbedding(0)),
  });

  try {
    await store.remember("user-a", "Prefiro alertas por serviço.");
    await store.remember("user-b", "Prefiro alertas por serviço.");

    const result = await store.forgetByFact("user-a", "Prefiro alertas por serviço.");

    assert.deepEqual(result, { removed: true, removedCount: 1 });
    assert.deepEqual(await store.recall("user-a", "alertas"), []);

    const remaining = await store.recall("user-b", "alertas");
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0]?.memory.userId, "user-b");
  } finally {
    store.close();
  }
});

test("forgetByFact is idempotent and reports no match", async () => {
  const store = createStore();

  try {
    await store.remember("user-a", "Prefiro alertas por serviço.");

    assert.deepEqual(
      await store.forgetByFact("user-a", "Prefiro alertas por serviço."),
      { removed: true, removedCount: 1 },
    );
    assert.deepEqual(
      await store.forgetByFact("user-a", "Prefiro alertas por serviço."),
      { removed: false, removedCount: 0 },
    );
    assert.deepEqual(
      await store.forgetByFact("user-a", "Prefiro alertas agrupados."),
      { removed: false, removedCount: 0 },
    );
  } finally {
    store.close();
  }
});

test("forgetByFact rejects blank input with the domain error", async () => {
  const store = createStore();

  try {
    await assert.rejects(
      () => store.forgetByFact("user-a", "   "),
      (error: unknown) => {
        assert.equal((error as { code?: string }).code, "INVALID_MEMORY_INPUT");
        return true;
      },
    );
  } finally {
    store.close();
  }
});
