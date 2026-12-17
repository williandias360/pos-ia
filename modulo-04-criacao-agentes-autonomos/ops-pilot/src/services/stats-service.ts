/**
 * Agregação pura das requisições persistidas em `requests`.
 *
 * Nenhuma função deste módulo acessa o banco: o store entrega as linhas e o
 * serviço apenas calcula totais, custos e percentis. Métricas ausentes ou
 * inválidas são tratadas como `0` para nunca quebrar a resposta.
 */

export const UNKNOWN_GROUP = "unknown";
export const FREE_MODEL_SUFFIX = ":free";
export const DEFAULT_PRICE_PER_MILLION_TOKENS = 0.5;

export interface StatsRequestInput {
  status: string;
  metrics: unknown;
  route: string | null;
}

export interface StatsLatency {
  p50: number;
  p95: number;
}

export interface StatsBucket {
  total: number;
  errors: number;
  tokens: number;
  cost: number;
  latencyMs: StatsLatency;
}

export interface StatsRouteBucket extends StatsBucket {
  route: string;
}

export interface StatsModelBucket extends StatsBucket {
  model: string;
}

export interface StatsResult extends StatsBucket {
  since: string;
  windowHours: number;
  byRoute: StatsRouteBucket[];
  byModel: StatsModelBucket[];
}

export interface StatsOptions {
  since: string;
  windowHours: number;
  pricePerMillionTokens?: number;
}

interface MetricsSnapshot {
  latencyMs: number;
  tokens: number;
  model: string | null;
}

interface Accumulator {
  total: number;
  errors: number;
  tokens: number;
  cost: number;
  latencies: number[];
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function round(value: number, digits = 6): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function isFreeModel(model: string | null | undefined): boolean {
  return (
    typeof model === "string" &&
    model.trim().toLowerCase().endsWith(FREE_MODEL_SUFFIX)
  );
}

/**
 * Percentil nearest-rank determinístico. Conjunto vazio resulta em `0`.
 */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) {
    return 0;
  }

  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil(p * sorted.length);
  const index = Math.min(Math.max(rank - 1, 0), sorted.length - 1);

  return sorted[index] ?? 0;
}

function readMetrics(metrics: unknown): MetricsSnapshot {
  if (
    typeof metrics !== "object" ||
    metrics === null ||
    Array.isArray(metrics)
  ) {
    return { latencyMs: 0, tokens: 0, model: null };
  }

  const record = metrics as Record<string, unknown>;
  const latencyMs = isNonNegativeNumber(record.latencyMs)
    ? record.latencyMs
    : 0;
  const tokens = isNonNegativeNumber(record.promptTokens)
    ? record.promptTokens
    : 0;
  const model =
    typeof record.modelUsed === "string" && record.modelUsed.trim().length > 0
      ? record.modelUsed.trim()
      : null;

  return { latencyMs, tokens, model };
}

function createAccumulator(): Accumulator {
  return { total: 0, errors: 0, tokens: 0, cost: 0, latencies: [] };
}

function accumulate(
  accumulator: Accumulator,
  input: {
    isError: boolean;
    latencyMs: number;
    tokens: number;
    cost: number;
  },
): void {
  accumulator.total += 1;
  accumulator.errors += input.isError ? 1 : 0;
  accumulator.tokens += input.tokens;
  accumulator.cost += input.cost;
  accumulator.latencies.push(input.latencyMs);
}

function finalize(accumulator: Accumulator): StatsBucket {
  return {
    total: accumulator.total,
    errors: accumulator.errors,
    tokens: accumulator.tokens,
    cost: round(accumulator.cost),
    latencyMs: {
      p50: percentile(accumulator.latencies, 0.5),
      p95: percentile(accumulator.latencies, 0.95),
    },
  };
}

function groupAccumulator(
  groups: Map<string, Accumulator>,
  key: string,
): Accumulator {
  const existing = groups.get(key);

  if (existing) {
    return existing;
  }

  const created = createAccumulator();
  groups.set(key, created);

  return created;
}

function compareBuckets<T extends StatsBucket>(
  a: T,
  b: T,
  key: (bucket: T) => string,
): number {
  if (a.total !== b.total) {
    return b.total - a.total;
  }

  const left = key(a);
  const right = key(b);

  if (left === right) {
    return 0;
  }

  return left < right ? -1 : 1;
}

export function computeStats(
  requests: readonly StatsRequestInput[],
  options: StatsOptions,
): StatsResult {
  const price = options.pricePerMillionTokens ?? DEFAULT_PRICE_PER_MILLION_TOKENS;
  const totals = createAccumulator();
  const routes = new Map<string, Accumulator>();
  const models = new Map<string, Accumulator>();

  for (const request of requests) {
    const { latencyMs, tokens, model } = readMetrics(request.metrics);
    const cost = isFreeModel(model) ? 0 : (tokens / 1_000_000) * price;
    const isError = request.status === "failed";
    const route =
      typeof request.route === "string" && request.route.trim().length > 0
        ? request.route.trim()
        : UNKNOWN_GROUP;
    const modelKey = model ?? UNKNOWN_GROUP;

    accumulate(totals, { isError, latencyMs, tokens, cost });
    accumulate(groupAccumulator(routes, route), {
      isError,
      latencyMs,
      tokens,
      cost,
    });
    accumulate(groupAccumulator(models, modelKey), {
      isError,
      latencyMs,
      tokens,
      cost,
    });
  }

  const byRoute: StatsRouteBucket[] = [...routes.entries()]
    .map(([route, accumulator]) => ({
      route,
      ...finalize(accumulator),
    }))
    .sort((a, b) => compareBuckets(a, b, (bucket) => bucket.route));

  const byModel: StatsModelBucket[] = [...models.entries()]
    .map(([model, accumulator]) => ({
      model,
      ...finalize(accumulator),
    }))
    .sort((a, b) => compareBuckets(a, b, (bucket) => bucket.model));

  return {
    since: options.since,
    windowHours: options.windowHours,
    ...finalize(totals),
    byRoute,
    byModel,
  };
}

/**
 * Lê a taxa de preço por milhão de tokens de prompt. Valores ausentes ou
 * inválidos caem no padrão; modelos `:free` são sempre custo zero.
 */
export function readPricePerMillionTokens(
  env: NodeJS.ProcessEnv = process.env,
): number {
  const raw = env.OPSPILOT_PRICE_PER_1M_TOKENS?.trim();

  if (!raw) {
    return DEFAULT_PRICE_PER_MILLION_TOKENS;
  }

  const value = Number(raw);

  return Number.isFinite(value) && value >= 0
    ? value
    : DEFAULT_PRICE_PER_MILLION_TOKENS;
}
