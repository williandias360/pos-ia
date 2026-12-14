import type { Request, Response } from "express";
import {
  InvalidMemoryError,
  MemoryNotFoundError,
  SensitiveMemoryError,
} from "../memory/errors.js";
import type { MemoryService } from "../services/memory-service.js";
import {
  invalidBodyPayload,
  internalErrorPayload,
  invalidMemoryInputPayload,
  memoryNotFoundPayload,
  sensitiveFactPayload,
} from "./error-payloads.js";
import {
  createMemoryRequestSchema,
  deleteMemoryQuerySchema,
  listMemoriesQuerySchema,
  memoryIdParamSchema,
} from "./memory-schemas.js";
import { toValidationIssues, type ValidationIssue } from "./schemas.js";

export interface MemoryControllerDependencies {
  memoryService: MemoryService;
}

export interface MemoryController {
  create(request: Request, response: Response): Promise<void>;
  list(request: Request, response: Response): Promise<void>;
  remove(request: Request, response: Response): Promise<void>;
}

function respondWithError(response: Response, error: unknown): void {
  if (error instanceof InvalidMemoryError) {
    response.status(400).json(invalidMemoryInputPayload());
    return;
  }

  if (error instanceof SensitiveMemoryError) {
    response.status(422).json(sensitiveFactPayload());
    return;
  }

  if (error instanceof MemoryNotFoundError) {
    response.status(404).json(memoryNotFoundPayload());
    return;
  }

  response.status(500).json(internalErrorPayload());
}

export function createMemoryController(
  dependencies: MemoryControllerDependencies,
): MemoryController {
  const { memoryService } = dependencies;

  return {
    async create(request: Request, response: Response): Promise<void> {
      try {
        const parsed = createMemoryRequestSchema.safeParse(request.body);

        if (!parsed.success) {
          response.status(400).json(invalidBodyPayload(toValidationIssues(parsed.error)));
          return;
        }

        const result = await memoryService.create(parsed.data);

        response.status(result.created ? 201 : 200).json(result);
      } catch (error) {
        respondWithError(response, error);
      }
    },

    async list(request: Request, response: Response): Promise<void> {
      try {
        const parsed = listMemoriesQuerySchema.safeParse(request.query);

        if (!parsed.success) {
          response.status(400).json(invalidBodyPayload(toValidationIssues(parsed.error)));
          return;
        }

        const memories = await memoryService.list(parsed.data);

        response.status(200).json({ memories });
      } catch (error) {
        respondWithError(response, error);
      }
    },

    async remove(request: Request, response: Response): Promise<void> {
      try {
        const params = memoryIdParamSchema.safeParse(request.params);
        const query = deleteMemoryQuerySchema.safeParse(request.query);

        if (!params.success || !query.success) {
          const issues: ValidationIssue[] = [];

          if (!params.success) {
            issues.push(...toValidationIssues(params.error));
          }

          if (!query.success) {
            issues.push(...toValidationIssues(query.error));
          }

          response.status(400).json(invalidBodyPayload(issues));
          return;
        }

        await memoryService.remove({ ...params.data, ...query.data });

        response.status(200).json({ removed: true });
      } catch (error) {
        respondWithError(response, error);
      }
    },
  };
}
