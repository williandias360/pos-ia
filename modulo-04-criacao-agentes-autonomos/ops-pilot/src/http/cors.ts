export const CORS_ENV_VAR = "OPSPILOT_CORS_ORIGINS";

export const DEFAULT_CORS_ORIGINS: readonly string[] = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:4173",
  "http://127.0.0.1:4173",
];

export const CORS_METHODS = "GET, POST, DELETE, OPTIONS";
export const CORS_ALLOWED_HEADERS = "Content-Type, X-Request-Id";
export const CORS_EXPOSED_HEADERS = "X-Request-Id";
export const CORS_MAX_AGE = "600";

export type CorsHeaders = Record<string, string>;

function normalizeOrigin(raw: string): string {
  const trimmed = raw.trim();

  if (trimmed === "*") {
    return "*";
  }

  return trimmed.replace(/\/+$/, "");
}

export function parseCorsOrigins(raw: string | undefined): string[] {
  if (raw === undefined) {
    return [...DEFAULT_CORS_ORIGINS];
  }

  const seen = new Set<string>();
  const origins: string[] = [];

  for (const part of raw.split(",")) {
    const origin = normalizeOrigin(part);

    if (origin === "" || seen.has(origin)) {
      continue;
    }

    seen.add(origin);
    origins.push(origin);
  }

  return origins;
}

export function resolveCorsHeaders(
  origin: string | undefined,
  allowedOrigins: readonly string[],
): CorsHeaders {
  if (origin === undefined || origin.trim() === "") {
    return {};
  }

  const normalizedOrigin = normalizeOrigin(origin);
  const wildcard = allowedOrigins.includes("*");
  const allowed = wildcard || allowedOrigins.includes(normalizedOrigin);
  const headers: CorsHeaders = { Vary: "Origin" };

  if (allowed) {
    headers["Access-Control-Allow-Origin"] = wildcard
      ? "*"
      : normalizedOrigin;
    headers["Access-Control-Expose-Headers"] = CORS_EXPOSED_HEADERS;
  }

  return headers;
}

import type { NextFunction, Request, Response } from "express";

export type CorsMiddleware = (
  request: Request,
  response: Response,
  next: NextFunction,
) => void;

export function createCorsMiddleware(
  allowedOrigins: readonly string[],
): CorsMiddleware {
  return (request, response, next) => {
    const rawOrigin = request.headers.origin;
    const origin = Array.isArray(rawOrigin) ? rawOrigin[0] : rawOrigin;
    const headers = resolveCorsHeaders(origin, allowedOrigins);

    for (const [name, value] of Object.entries(headers)) {
      response.setHeader(name, value);
    }

    if (request.method === "OPTIONS") {
      if (headers["Access-Control-Allow-Origin"] !== undefined) {
        response.setHeader("Access-Control-Allow-Methods", CORS_METHODS);
        response.setHeader(
          "Access-Control-Allow-Headers",
          CORS_ALLOWED_HEADERS,
        );
        response.setHeader("Access-Control-Max-Age", CORS_MAX_AGE);

        const rawPrivateNetwork =
          request.headers["access-control-request-private-network"];
        const privateNetwork = Array.isArray(rawPrivateNetwork)
          ? rawPrivateNetwork[0]
          : rawPrivateNetwork;

        if (privateNetwork === "true") {
          response.setHeader("Access-Control-Allow-Private-Network", "true");
        }
      }

      response.status(204).end();
      return;
    }

    next();
  };
}
