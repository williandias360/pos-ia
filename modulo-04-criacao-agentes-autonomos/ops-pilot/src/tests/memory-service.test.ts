import assert from "node:assert/strict";
import { test } from "node:test";
import {
  InvalidMemoryError,
  MemoryNotFoundError,
  SensitiveMemoryError,
} from "../memory/errors.js";
import { createMemoryService } from "../services/memory-service.js";
import { FakeMemoryStore } from "./helpers/memory-store.js";

test("create trims the fact and delegates to remember", async () => {
  const store = new FakeMemoryStore();
  const service = createMemoryService({ memoryStore: store });

  const result = await service.create({
    userId: "u-42",
    fact: "  Prefere alertas críticos.  ",
  });

  assert.equal(result.created, true);
  assert.equal(result.memory.fact, "Prefere alertas críticos.");
  assert.deepEqual(store.rememberCalls, [
    { userId: "u-42", fact: "Prefere alertas críticos." },
  ]);
});

test("create rejects empty, multiline and oversized facts before remember", async () => {
  const store = new FakeMemoryStore();
  const service = createMemoryService({ memoryStore: store });

  for (const fact of ["", "   ", "linha 1\nlinha 2", "a".repeat(501)]) {
    await assert.rejects(
      service.create({ userId: "u-42", fact }),
      InvalidMemoryError,
      `deveria rejeitar: ${String(fact)}`,
    );
  }

  assert.equal(store.rememberCalls.length, 0);
});

test("create rejects secrets before remember", async () => {
  const store = new FakeMemoryStore();
  const service = createMemoryService({ memoryStore: store });

  await assert.rejects(
    service.create({ userId: "u-42", fact: "Minha senha é hunter2" }),
    SensitiveMemoryError,
  );
  await assert.rejects(
    service.create({ userId: "u-42", fact: "token sk-abcdefghijklmnop" }),
    SensitiveMemoryError,
  );

  assert.equal(store.rememberCalls.length, 0);
});

test("create returns the existing memory when the fact is a duplicate", async () => {
  const store = new FakeMemoryStore({
    facts: { "u-42": ["Prefere alertas críticos."] },
  });
  const service = createMemoryService({ memoryStore: store });

  const result = await service.create({
    userId: "u-42",
    fact: "Prefere alertas críticos.",
  });

  assert.equal(result.created, false);
  assert.equal(result.memory.fact, "Prefere alertas críticos.");
  assert.equal(store.memories.length, 1);
});

test("create propagates store failures unchanged", async () => {
  const failure = new Error("falha da memória");
  const store = new FakeMemoryStore({ rememberFailure: failure });
  const service = createMemoryService({ memoryStore: store });

  await assert.rejects(
    service.create({ userId: "u-42", fact: "fato válido" }),
    (error) => error === failure,
  );
});

test("list applies the default limit and delegates to the store", async () => {
  const store = new FakeMemoryStore({
    facts: { "u-42": ["primeiro", "segundo"] },
  });
  const service = createMemoryService({ memoryStore: store });

  const memories = await service.list({ userId: "u-42" });

  assert.equal(memories.length, 2);
  assert.deepEqual(store.listCalls, [{ userId: "u-42", limit: 50 }]);
});

test("list passes an explicit limit and propagates failures", async () => {
  const store = new FakeMemoryStore({ listFailure: new Error("falha da lista") });
  const service = createMemoryService({ memoryStore: store });

  await assert.rejects(service.list({ userId: "u-42", limit: 10 }), /falha da lista/);
  assert.deepEqual(store.listCalls, [{ userId: "u-42", limit: 10 }]);
});

test("remove deletes the memory when it belongs to the user", async () => {
  const store = new FakeMemoryStore({
    facts: { "u-42": ["fato do usuário"] },
  });
  const memoryId = store.memories[0]!.id;
  const service = createMemoryService({ memoryStore: store });

  await service.remove({ userId: "u-42", memoryId });

  assert.equal(store.memories.length, 0);
  assert.deepEqual(store.forgetCalls, [{ userId: "u-42", memoryId }]);
});

test("remove throws MemoryNotFoundError for unknown and cross-user ids", async () => {
  const store = new FakeMemoryStore({
    facts: { "u-99": ["fato de outro usuário"] },
  });
  const memoryId = store.memories[0]!.id;
  const service = createMemoryService({ memoryStore: store });

  await assert.rejects(
    service.remove({ userId: "u-42", memoryId }),
    MemoryNotFoundError,
  );
  await assert.rejects(
    service.remove({ userId: "u-42", memoryId: "desconhecido" }),
    MemoryNotFoundError,
  );
  assert.equal(store.memories.length, 1);
});

test("remove propagates store failures unchanged", async () => {
  const failure = new Error("falha ao remover");
  const store = new FakeMemoryStore({ forgetFailure: failure });
  const service = createMemoryService({ memoryStore: store });

  await assert.rejects(
    service.remove({ userId: "u-42", memoryId: "mem-1" }),
    (error) => error === failure,
  );
});
