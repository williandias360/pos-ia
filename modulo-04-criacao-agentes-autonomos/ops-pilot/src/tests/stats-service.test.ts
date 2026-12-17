import assert from "node:assert/strict";
import { test } from "node:test";
import {
  computeStats,
  isFreeModel,
  percentile,
  readPricePerMillionTokens,
  DEFAULT_PRICE_PER_MILLION_TOKENS,
  UNKNOWN_GROUP,
  type StatsRequestInput,
} from "../services/stats-service.js";

const SINCE = "2026-12-16T12:00:00.000Z";

function options(pricePerMillionTokens = 1) {
  return { since: SINCE, windowHours: 24, pricePerMillionTokens };
}

test("stats-service: isFreeModel reconhece o sufixo :free", () => {
  assert.equal(isFreeModel("meta/llama-3:free"), true);
  assert.equal(isFreeModel("Meta/Llama:FREE"), true);
  assert.equal(isFreeModel("paid/model"), false);
  assert.equal(isFreeModel("free"), false);
  assert.equal(isFreeModel(null), false);
  assert.equal(isFreeModel(undefined), false);
});

test("stats-service: percentile usa nearest-rank e trata conjunto vazio", () => {
  assert.equal(percentile([], 0.5), 0);
  assert.equal(percentile([10], 0.5), 10);
  assert.equal(percentile([10, 20], 0.5), 10);
  assert.equal(percentile([10, 20, 30, 40], 0.5), 20);
  assert.equal(percentile([10, 20, 30, 40], 0.95), 40);
});

test("stats-service: janela vazia retorna agregados zerados", () => {
  const result = computeStats([], options());

  assert.equal(result.since, SINCE);
  assert.equal(result.windowHours, 24);
  assert.equal(result.total, 0);
  assert.equal(result.errors, 0);
  assert.equal(result.tokens, 0);
  assert.equal(result.cost, 0);
  assert.deepEqual(result.latencyMs, { p50: 0, p95: 0 });
  assert.deepEqual(result.byRoute, []);
  assert.deepEqual(result.byModel, []);
});

test("stats-service: agrega total, erros, tokens, custo e p50/p95", () => {
  const requests: StatsRequestInput[] = [
    {
      status: "completed",
      metrics: { latencyMs: 10, promptTokens: 1000, modelUsed: "free/model:free" },
      route: "react",
    },
    {
      status: "completed",
      metrics: { latencyMs: 20, promptTokens: 2000, modelUsed: "paid/model" },
      route: "react",
    },
    {
      status: "failed",
      metrics: { latencyMs: 30, promptTokens: 3000, modelUsed: "paid/model" },
      route: "reflect",
    },
    {
      status: "completed",
      metrics: { latencyMs: 40, promptTokens: 4000, modelUsed: "paid/model" },
      route: null,
    },
  ];

  const result = computeStats(requests, options());

  assert.equal(result.total, 4);
  assert.equal(result.errors, 1);
  assert.equal(result.tokens, 10_000);
  assert.equal(result.cost, 0.009);
  assert.deepEqual(result.latencyMs, { p50: 20, p95: 40 });
});

test("stats-service: quebra por rota e modelo, com unknown", () => {
  const requests: StatsRequestInput[] = [
    {
      status: "completed",
      metrics: { latencyMs: 10, promptTokens: 1000, modelUsed: "free/model:free" },
      route: "react",
    },
    {
      status: "completed",
      metrics: { latencyMs: 20, promptTokens: 2000, modelUsed: "paid/model" },
      route: "react",
    },
    {
      status: "failed",
      metrics: { latencyMs: 30, promptTokens: 3000, modelUsed: "paid/model" },
      route: "reflect",
    },
    {
      status: "completed",
      metrics: { latencyMs: 40, promptTokens: 4000, modelUsed: "paid/model" },
      route: null,
    },
  ];

  const result = computeStats(requests, options());

  assert.deepEqual(result.byRoute, [
    {
      route: "react",
      total: 2,
      errors: 0,
      tokens: 3000,
      cost: 0.002,
      latencyMs: { p50: 10, p95: 20 },
    },
    {
      route: "reflect",
      total: 1,
      errors: 1,
      tokens: 3000,
      cost: 0.003,
      latencyMs: { p50: 30, p95: 30 },
    },
    {
      route: UNKNOWN_GROUP,
      total: 1,
      errors: 0,
      tokens: 4000,
      cost: 0.004,
      latencyMs: { p50: 40, p95: 40 },
    },
  ]);

  assert.deepEqual(result.byModel, [
    {
      model: "paid/model",
      total: 3,
      errors: 1,
      tokens: 9000,
      cost: 0.009,
      latencyMs: { p50: 30, p95: 40 },
    },
    {
      model: "free/model:free",
      total: 1,
      errors: 0,
      tokens: 1000,
      cost: 0,
      latencyMs: { p50: 10, p95: 10 },
    },
  ]);
});

test("stats-service: modelo :free custa zero e modelo pago usa a taxa", () => {
  const requests: StatsRequestInput[] = [
    {
      status: "completed",
      metrics: { latencyMs: 1, promptTokens: 1_000_000, modelUsed: "x:free" },
      route: "react",
    },
    {
      status: "completed",
      metrics: { latencyMs: 1, promptTokens: 1_000_000, modelUsed: "x" },
      route: "react",
    },
  ];

  const result = computeStats(requests, options(10));

  assert.equal(result.tokens, 2_000_000);
  assert.equal(result.cost, 10);

  const free = result.byModel.find((bucket) => bucket.model === "x:free");
  const paid = result.byModel.find((bucket) => bucket.model === "x");

  assert.equal(free?.cost, 0);
  assert.equal(paid?.cost, 10);
});

test("stats-service: métricas inválidas não quebram a agregação", () => {
  const requests: StatsRequestInput[] = [
    { status: "completed", metrics: null, route: null },
    {
      status: "completed",
      metrics: { latencyMs: -5, promptTokens: "x", modelUsed: 42 },
      route: "",
    },
  ];

  const result = computeStats(requests, options());

  assert.equal(result.total, 2);
  assert.equal(result.errors, 0);
  assert.equal(result.tokens, 0);
  assert.equal(result.cost, 0);
  assert.deepEqual(result.latencyMs, { p50: 0, p95: 0 });
  assert.deepEqual(result.byRoute, [
    {
      route: UNKNOWN_GROUP,
      total: 2,
      errors: 0,
      tokens: 0,
      cost: 0,
      latencyMs: { p50: 0, p95: 0 },
    },
  ]);
  assert.deepEqual(result.byModel, [
    {
      model: UNKNOWN_GROUP,
      total: 2,
      errors: 0,
      tokens: 0,
      cost: 0,
      latencyMs: { p50: 0, p95: 0 },
    },
  ]);
});

test("stats-service: readPricePerMillionTokens usa padrão e valida a env", () => {
  assert.equal(readPricePerMillionTokens({}), DEFAULT_PRICE_PER_MILLION_TOKENS);
  assert.equal(
    readPricePerMillionTokens({ OPSPILOT_PRICE_PER_1M_TOKENS: "2.5" }),
    2.5,
  );
  assert.equal(
    readPricePerMillionTokens({ OPSPILOT_PRICE_PER_1M_TOKENS: "abc" }),
    DEFAULT_PRICE_PER_MILLION_TOKENS,
  );
  assert.equal(
    readPricePerMillionTokens({ OPSPILOT_PRICE_PER_1M_TOKENS: "-1" }),
    DEFAULT_PRICE_PER_MILLION_TOKENS,
  );
});
