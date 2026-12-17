import type { Request, Response } from "express";
import {
  computeStats,
  readPricePerMillionTokens,
} from "../services/stats-service.js";
import type { SqliteTraceStore } from "../store/sqlite-trace-store.js";
import { invalidQueryPayload } from "./error-payloads.js";
import { statsQuerySchema, toValidationIssues } from "./schemas.js";

const MILLISECONDS_PER_HOUR = 60 * 60 * 1000;

export interface StatsControllerDependencies {
  traceStore: SqliteTraceStore;
  now?: () => Date;
  pricePerMillionTokens?: number;
  env?: NodeJS.ProcessEnv;
}

export function createStatsController(
  dependencies: StatsControllerDependencies,
) {
  return async function statsController(
    request: Request,
    response: Response,
  ): Promise<void> {
    const parsed = statsQuerySchema.safeParse(request.query);

    if (!parsed.success) {
      response.status(400).json(invalidQueryPayload(toValidationIssues(parsed.error)));
      return;
    }

    const { since } = parsed.data;
    const now = dependencies.now?.() ?? new Date();
    const sinceIso = new Date(
      now.getTime() - since * MILLISECONDS_PER_HOUR,
    ).toISOString();
    const price =
      dependencies.pricePerMillionTokens ??
      readPricePerMillionTokens(dependencies.env ?? process.env);
    const requests = dependencies.traceStore.listRequestStatsSince(sinceIso);

    response.status(200).json(
      computeStats(requests, {
        since: sinceIso,
        windowHours: since,
        pricePerMillionTokens: price,
      }),
    );
  };
}
