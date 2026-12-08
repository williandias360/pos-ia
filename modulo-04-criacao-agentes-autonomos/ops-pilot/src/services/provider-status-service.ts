import { z } from "zod";
import {
  ProviderStatusError,
  type ProviderStatusFailureReason,
} from "../agents/errors.js";

export const PROVIDER_STATUS_ENDPOINTS = {
  github: "https://www.githubstatus.com/api/v2/status.json",
  cloudflare: "https://www.cloudflarestatus.com/api/v2/status.json",
} as const;

export type Provider = keyof typeof PROVIDER_STATUS_ENDPOINTS;

export const PROVIDER_LABELS: Record<Provider, string> = {
  github: "GitHub",
  cloudflare: "Cloudflare",
};

export interface HttpStatusResponse {
  status: number;
  ok: boolean;
  json(): Promise<unknown>;
}

export type FetchLike = (
  url: string,
  init: { signal: AbortSignal },
) => Promise<HttpStatusResponse>;

export interface ProviderStatusPayload {
  status: {
    indicator: string;
    description: string;
  };
}

export const providerStatusPayloadSchema: z.ZodType<ProviderStatusPayload> =
  z.object({
    status: z.object({
      indicator: z.string().trim().min(1),
      description: z.string().trim().min(1),
    }),
  });

export interface ProviderStatusDeps {
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  maxAttempts?: number;
}

const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_MAX_ATTEMPTS = 2;
const MAX_DESCRIPTION_LENGTH = 200;

function normalizeDescription(description: string): string {
  const normalized = description.replace(/\s+/g, " ").trim();

  if (normalized.length <= MAX_DESCRIPTION_LENGTH) {
    return normalized;
  }

  return `${normalized.slice(0, MAX_DESCRIPTION_LENGTH - 1).trimEnd()}…`;
}

function formatTimeout(timeoutMs: number): string {
  return timeoutMs >= 1000 && timeoutMs % 1000 === 0
    ? `${timeoutMs / 1000}s`
    : `${timeoutMs}ms`;
}

function isTimeoutError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    ((error as { name?: unknown }).name === "TimeoutError" ||
      (error as { name?: unknown }).name === "AbortError")
  );
}

function failure(
  provider: Provider,
  reason: ProviderStatusFailureReason,
  attempts: number,
  detail?: string,
): ProviderStatusError {
  const label = PROVIDER_LABELS[provider];
  const attemptsSuffix = attempts > 1 ? ` após ${attempts} tentativas` : "";

  switch (reason) {
    case "timeout":
      return new ProviderStatusError(
        reason,
        `Não foi possível consultar o status do ${label}: ${detail ?? "tempo esgotado"}${attemptsSuffix}.`,
        attempts,
        detail,
      );
    case "network":
      return new ProviderStatusError(
        reason,
        `Não foi possível consultar o status do ${label}: falha de rede${attemptsSuffix}.`,
        attempts,
        detail,
      );
    case "http":
      return new ProviderStatusError(
        reason,
        `Não foi possível consultar o status do ${label}: ${detail ?? "erro HTTP"}${attemptsSuffix}.`,
        attempts,
        detail,
      );
    case "invalid-response":
      return new ProviderStatusError(
        reason,
        `Não foi possível consultar o status do ${label}: resposta inválida.`,
        attempts,
        detail,
      );
  }
}

export function formatProviderStatus(
  provider: Provider,
  payload: ProviderStatusPayload,
): string {
  return `${PROVIDER_LABELS[provider]}: ${payload.status.indicator} — ${normalizeDescription(payload.status.description)}`;
}

export function formatProviderStatusFailure(error: ProviderStatusError): string {
  return error.message;
}

export async function fetchProviderStatus(
  provider: Provider,
  deps: ProviderStatusDeps = {},
): Promise<string> {
  const fetchImpl = deps.fetchImpl ?? (globalThis.fetch as FetchLike);
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxAttempts = Math.max(1, deps.maxAttempts ?? DEFAULT_MAX_ATTEMPTS);

  let lastReason: ProviderStatusFailureReason = "network";
  let lastDetail: string | undefined;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    let response: HttpStatusResponse;

    try {
      response = await fetchImpl(PROVIDER_STATUS_ENDPOINTS[provider], {
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      lastReason = isTimeoutError(error) ? "timeout" : "network";
      lastDetail =
        lastReason === "timeout"
          ? `tempo esgotado (${formatTimeout(timeoutMs)})`
          : undefined;

      if (attempt < maxAttempts) {
        continue;
      }

      throw failure(provider, lastReason, attempt, lastDetail);
    }

    if (response.status >= 500 && response.status <= 599) {
      lastReason = "http";
      lastDetail = `HTTP ${response.status}`;

      if (attempt < maxAttempts) {
        continue;
      }

      throw failure(provider, "http", attempt, lastDetail);
    }

    if (!response.ok) {
      throw failure(provider, "http", attempt, `HTTP ${response.status}`);
    }

    let payload: ProviderStatusPayload;

    try {
      payload = providerStatusPayloadSchema.parse(await response.json());
    } catch {
      throw failure(provider, "invalid-response", attempt);
    }

    return formatProviderStatus(provider, payload);
  }

  throw failure(provider, lastReason, maxAttempts, lastDetail);
}
