import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { SqliteMemoryStore } from "../memory/sqlite-memory-store.js";
import {
  FakeEmbeddingProvider,
  axisEmbedding,
  embeddingAtScore,
} from "./helpers/memory-store.js";

function createSeededStore(vectors: Record<string, Float32Array>) {
  const provider = new FakeEmbeddingProvider(
    (text) => vectors[text] ?? axisEmbedding(300),
  );
  let counter = 0;

  const store = new SqliteMemoryStore({
    connection: new DatabaseSync(":memory:"),
    embeddings: provider,
    idGenerator: () => `id-${++counter}`,
    now: () => `2026-01-01T00:00:${String(counter).padStart(2, "0")}.000Z`,
  });

  return { store, provider };
}

function words(text: string): Set<string> {
  return new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
}

test("recall returns the top three facts ordered by descending score", async () => {
  const facts = [
    ["fato 95", 0.95],
    ["fato 90", 0.9],
    ["fato 85", 0.85],
    ["fato 80", 0.8],
  ] as const;
  const vectors: Record<string, Float32Array> = { consulta: axisEmbedding(0) };

  for (const [fact, score] of facts) {
    vectors[fact] = embeddingAtScore(score, facts.findIndex(([text]) => text === fact) + 1);
  }

  const { store } = createSeededStore(vectors);

  for (const [fact] of facts) {
    await store.remember("user-a", fact);
  }

  const recalled = await store.recall("user-a", "consulta");

  assert.equal(recalled.length, 3);
  assert.deepEqual(
    recalled.map((item) => item.memory.fact),
    ["fato 95", "fato 90", "fato 85"],
  );
  assert.ok(recalled[0]!.score >= recalled[1]!.score);
  assert.ok(recalled[1]!.score >= recalled[2]!.score);
  assert.ok(recalled.every((item) => item.score >= 0.3));
});

test("recall uses an inclusive 0.3 minimum and never fills the limit below it", async () => {
  const vectors = {
    "fato no limite": embeddingAtScore(0.3, 1),
    "fato abaixo": embeddingAtScore(0.299, 2),
    consulta: axisEmbedding(0),
  };
  const { store } = createSeededStore(vectors);

  await store.remember("user-a", "fato no limite");
  await store.remember("user-a", "fato abaixo");

  const recalled = await store.recall("user-a", "consulta");

  assert.deepEqual(
    recalled.map((item) => item.memory.fact),
    ["fato no limite"],
  );
  assert.ok(recalled[0]!.score >= 0.3);
});

test("recall never returns facts from another user", async () => {
  const vectors = {
    "fato do usuário A": axisEmbedding(0),
    "fato do usuário B": embeddingAtScore(0.9, 1),
    consulta: axisEmbedding(0),
  };
  const { store } = createSeededStore(vectors);

  await store.remember("user-a", "fato do usuário A");
  await store.remember("user-b", "fato do usuário B");

  const recalled = await store.recall("user-a", "consulta");

  assert.deepEqual(
    recalled.map((item) => item.memory.fact),
    ["fato do usuário A"],
  );
});

test("recall short-circuits users with no memories without generating an embedding", async () => {
  const provider = new FakeEmbeddingProvider(() => axisEmbedding(0));
  const store = new SqliteMemoryStore({
    connection: new DatabaseSync(":memory:"),
    embeddings: provider,
  });

  const recalled = await store.recall("usuario-novo", "consulta");

  assert.deepEqual(recalled, []);
  assert.equal(provider.calls.length, 0);
});

test("recall finds a fact that shares no words with the query", async () => {
  const semantic = axisEmbedding(0);
  const unrelated = axisEmbedding(5);
  const provider = new FakeEmbeddingProvider((text) =>
    /checkout|pagamentos/i.test(text) ? semantic : unrelated,
  );
  const store = new SqliteMemoryStore({
    connection: new DatabaseSync(":memory:"),
    embeddings: provider,
  });
  const fact = "Trabalho no checkout da empresa.";
  const query = "Qual equipe cuida dos pagamentos?";

  const shared = [...words(fact)].filter((word) => words(query).has(word));

  assert.deepEqual(shared, []);

  await store.remember("user-a", fact);

  const recalled = await store.recall("user-a", query);

  assert.equal(recalled.length, 1);
  assert.equal(recalled[0]?.memory.fact, fact);
});

test("recall resolves ties by createdAt ascending", async () => {
  const vectors = {
    "fato antigo": embeddingAtScore(0.5, 1),
    "fato recente": embeddingAtScore(0.5, 2),
    consulta: axisEmbedding(0),
  };
  const { store } = createSeededStore(vectors);

  await store.remember("user-a", "fato antigo");
  await store.remember("user-a", "fato recente");

  const recalled = await store.recall("user-a", "consulta");

  assert.deepEqual(
    recalled.map((item) => item.memory.fact),
    ["fato antigo", "fato recente"],
  );
});
