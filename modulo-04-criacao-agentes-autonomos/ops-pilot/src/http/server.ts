import express from "express";
import type { Express, NextFunction, Request, Response } from "express";
import { createAgentRegistry, type StrategyRegistry } from "../agents/index.js";
import { createChatModelFromEnv } from "../agents/model.js";
import { createAgentTools } from "../agents/tools.js";
import { DEFAULT_CHAT_TIMEOUT_MS } from "../services/chat-service.js";
import { InMemoryOpsStore } from "../store/in-memory.js";
import { DEFAULT_SEED_FILE } from "../store/seed-file.js";
import { createChatController } from "./chat-controller.js";
import {
  invalidBodyPayload,
  internalErrorPayload,
} from "./chat-controller.js";
import { invalidJsonIssue, payloadTooLargeIssue } from "./schemas.js";

export interface AppDependencies {
  registry: StrategyRegistry;
  timeoutMs?: number;
}

export function createApp(dependencies: AppDependencies): Express {
  const app = express();
  const timeoutMs = dependencies.timeoutMs ?? DEFAULT_CHAT_TIMEOUT_MS;

  app.disable("x-powered-by");
  app.use(express.json());
  app.post(
    "/chat",
    createChatController({ registry: dependencies.registry, timeoutMs }),
  );

  app.use(
    (error: unknown, _request: Request, response: Response, _next: NextFunction): void => {
      const parserError = bodyParserErrorType(error);

      if (parserError === "entity.parse.failed") {
        response.status(400).json(invalidBodyPayload([invalidJsonIssue()]));
        return;
      }

      if (parserError === "entity.too.large") {
        response.status(400).json(invalidBodyPayload([payloadTooLargeIssue()]));
        return;
      }

      response.status(500).json(internalErrorPayload());
    },
  );

  return app;
}

export function createRuntimeRegistry(): StrategyRegistry {
  const store = new InMemoryOpsStore({ filePath: DEFAULT_SEED_FILE });
  const tools = createAgentTools(store);
  const llm = createChatModelFromEnv();

  return createAgentRegistry({ llm, tools });
}

export function parsePort(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") {
    return 3000;
  }

  const port = Number(raw);

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PORT inválida: '${raw}'.`);
  }

  return port;
}

export async function startServer(): Promise<void> {
  const port = parsePort(process.env.PORT);
  const app = createApp({ registry: createRuntimeRegistry() });

  await new Promise<void>((resolve, reject) => {
    const server = app.listen(port);

    server.once("listening", () => {
      console.log(`OpsPilot HTTP em http://localhost:${port}`);
      resolve();
    });

    server.once("error", reject);
  });
}

function bodyParserErrorType(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("type" in error)) {
    return undefined;
  }

  const type = (error as { type?: unknown }).type;
  return typeof type === "string" ? type : undefined;
}
