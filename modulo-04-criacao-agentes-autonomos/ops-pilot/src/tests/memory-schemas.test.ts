import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createMemoryRequestSchema,
  deleteMemoryQuerySchema,
  listMemoriesQuerySchema,
  memoryIdParamSchema,
} from "../http/memory-schemas.js";

test("create schema trims userId and fact", () => {
  const parsed = createMemoryRequestSchema.parse({
    userId: "  u-42  ",
    fact: "  Prefere alertas críticos.  ",
  });

  assert.deepEqual(parsed, {
    userId: "u-42",
    fact: "Prefere alertas críticos.",
  });
});

test("create schema rejects missing, empty and oversized userId", () => {
  for (const userId of [undefined, "", "   ", "u".repeat(201)]) {
    const result = createMemoryRequestSchema.safeParse({ userId, fact: "fato" });

    assert.equal(result.success, false, `userId inválido deveria falhar: ${String(userId)}`);
  }
});

test("create schema rejects missing, empty, multiline and oversized fact", () => {
  const facts = [
    undefined,
    "",
    "   ",
    "linha 1\nlinha 2",
    "linha 1\rlinha 2",
    "a".repeat(501),
  ];

  for (const fact of facts) {
    const result = createMemoryRequestSchema.safeParse({ userId: "u-42", fact });

    assert.equal(result.success, false, `fact inválido deveria falhar: ${String(fact)}`);
  }
});

test("create schema accepts exactly 500 characters and strips unknown fields", () => {
  const parsed = createMemoryRequestSchema.parse({
    userId: "u-42",
    fact: "a".repeat(500),
    id: "client-id",
    createdAt: "2026-01-01",
  });

  assert.equal(parsed.fact.length, 500);
  assert.deepEqual(Object.keys(parsed).sort(), ["fact", "userId"]);
});

test("list schema applies the default limit and coerces numeric strings", () => {
  assert.equal(listMemoriesQuerySchema.parse({ userId: "u-42" }).limit, 50);
  assert.equal(listMemoriesQuerySchema.parse({ userId: "u-42", limit: "20" }).limit, 20);
  assert.equal(listMemoriesQuerySchema.parse({ userId: "u-42", limit: 200 }).limit, 200);
});

test("list schema rejects missing userId and invalid limits", () => {
  const invalidLimits: unknown[] = [
    0,
    -1,
    1.5,
    201,
    "abc",
    Number.NaN,
    ["1", "2"],
    ["1"],
  ];

  assert.equal(listMemoriesQuerySchema.safeParse({}).success, false);

  for (const limit of invalidLimits) {
    const result = listMemoriesQuerySchema.safeParse({ userId: "u-42", limit });

    assert.equal(result.success, false, `limit inválido deveria falhar: ${String(limit)}`);
  }
});

test("delete schemas validate userId and memoryId", () => {
  assert.deepEqual(deleteMemoryQuerySchema.parse({ userId: "  u-42  " }), {
    userId: "u-42",
  });
  assert.deepEqual(memoryIdParamSchema.parse({ memoryId: "  mem-1  " }), {
    memoryId: "mem-1",
  });

  for (const userId of [undefined, "", "   ", "u".repeat(201)]) {
    assert.equal(deleteMemoryQuerySchema.safeParse({ userId }).success, false);
  }

  for (const memoryId of [undefined, "", "   ", "m".repeat(201)]) {
    assert.equal(memoryIdParamSchema.safeParse({ memoryId }).success, false);
  }
});
