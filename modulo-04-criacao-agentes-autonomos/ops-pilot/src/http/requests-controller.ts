import type { Request, Response } from "express";
import { validateRequestIdParam } from "./schemas.js";
import { buildTraceQueryResult } from "../services/trace-service.js";
import type { SqliteTraceStore } from "../store/sqlite-trace-store.js";

export interface RequestsControllerDependencies {
  traceStore: SqliteTraceStore;
}

export interface RequestNotFoundPayload {
  code: "REQUEST_NOT_FOUND";
  message: string;
}

export function requestNotFoundPayload(requestId: string): RequestNotFoundPayload {
  return {
    code: "REQUEST_NOT_FOUND",
    message: `Nenhum registro encontrado para o requestId '${requestId}'.`,
  };
}

export function createRequestsController(
  dependencies: RequestsControllerDependencies,
) {
  return async function requestsController(
    request: Request,
    response: Response,
  ): Promise<void> {
    const validation = validateRequestIdParam(request.params.requestId);

    if (!validation.ok) {
      response.status(400).json({
        code: "INVALID_REQUEST_ID",
        message: validation.issue.message,
        issues: [validation.issue],
      });
      return;
    }

    const { requestId } = validation;

    const record = dependencies.traceStore.getRequest(requestId);

    if (!record) {
      response.status(404).json(requestNotFoundPayload(requestId));
      return;
    }

    const events = dependencies.traceStore.getTraceEvents(requestId);

    response.status(200).json(buildTraceQueryResult(record, events));
  };
}
