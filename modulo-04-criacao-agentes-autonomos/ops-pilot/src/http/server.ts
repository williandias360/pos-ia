import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import express from "express";
import type { Express, NextFunction, Request, Response } from "express";
import { createAgentRegistry, type StrategyRegistry } from "../agents/index.js";
import { createMemoryTools } from "../agents/memory-tools.js";
import { createChatModelFromEnv } from "../agents/model.js";
import { createAgentTools } from "../agents/tools.js";
import type { LearningScheduler } from "../learning/contracts.js";
import { createModelLearningEvaluator } from "../learning/evaluator.js";
import { createLearningService } from "../learning/service.js";
import { createSqliteMemoryStore } from "../memory/runtime.js";
import type { MemoryStore } from "../memory/memory-store.js";
import { DEFAULT_CHAT_TIMEOUT_MS } from "../services/chat-service.js";
import { createMemoryService } from "../services/memory-service.js";
import type { ConversationStore } from "../store/conversation-store.js";
import type { EventWriter, SummarizeEventCallback } from "../types/summarize-events.js";
import {
  createSqliteConversationStore,
  createSqliteOpsStore,
} from "../store/sqlite-runtime.js";
import { SqliteTraceStore } from "../store/sqlite-trace-store.js";
import { createChatController } from "./chat-controller.js";
import {
  CORS_ENV_VAR,
  createCorsMiddleware,
  parseCorsOrigins,
} from "./cors.js";
import {
  invalidBodyPayload,
  internalErrorPayload,
} from "./error-payloads.js";
import { createMemoryController } from "./memory-controller.js";
import { createRequestsController } from "./requests-controller.js";
import { createStatsController } from "./stats-controller.js";
import { createSummaryController } from "./summary-controller.js";
import { invalidJsonIssue, payloadTooLargeIssue } from "./schemas.js";

export interface AppDependencies {
  registry: StrategyRegistry;
  conversationStore: ConversationStore;
  memoryStore: MemoryStore;
  learning?: LearningScheduler;
  timeoutMs?: number;
  summarizationModel?: BaseChatModel;
  routerLlm?: BaseChatModel;
  onSummarize?: SummarizeEventCallback;
  writeSummarizeEvent?: EventWriter;
  env?: NodeJS.ProcessEnv;
  traceStore?: SqliteTraceStore;
  now?: () => Date;
}

export function createApp(dependencies: AppDependencies): Express {
  const app = express();
  const timeoutMs = dependencies.timeoutMs ?? DEFAULT_CHAT_TIMEOUT_MS;
  const memoryService = createMemoryService({
    memoryStore: dependencies.memoryStore,
  });
  const memoryController = createMemoryController({ memoryService });
  const traceStore = dependencies.traceStore;

  app.disable("x-powered-by");
  app.use(
    createCorsMiddleware(
      parseCorsOrigins(dependencies.env?.[CORS_ENV_VAR]),
    ),
  );
  app.use(express.json());
  app.post(
    "/chat",
    createChatController({
      registry: dependencies.registry,
      conversationStore: dependencies.conversationStore,
      memoryStore: dependencies.memoryStore,
      learning: dependencies.learning,
      timeoutMs,
      summarizationModel: dependencies.summarizationModel,
      routerLlm: dependencies.routerLlm,
      onSummarize: dependencies.onSummarize,
      writeSummarizeEvent: dependencies.writeSummarizeEvent,
      env: dependencies.env,
      traceStore,
    }),
  );
  app.post("/memories", memoryController.create);
  app.get("/memories", memoryController.list);
  app.delete("/memories/:memoryId?", memoryController.remove);
  app.get(
    "/conversations/:conversationId/summary",
    createSummaryController({ conversationStore: dependencies.conversationStore }),
  );

  if (traceStore) {
    app.get(
      "/requests/:requestId",
      createRequestsController({ traceStore }),
    );
    app.get(
      "/stats",
      createStatsController({
        traceStore,
        now: dependencies.now,
        env: dependencies.env,
      }),
    );
  }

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

export interface RuntimeRegistryOptions {
  llm?: BaseChatModel;
  memoryStore?: MemoryStore;
}

export function createRuntimeRegistry(
  options: RuntimeRegistryOptions = {},
): StrategyRegistry {
  const store = createSqliteOpsStore();
  const tools = [
    ...createAgentTools(store),
    ...(options.memoryStore ? createMemoryTools(options.memoryStore) : []),
  ];
  const llm = options.llm ?? createChatModelFromEnv();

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
  const llm = createChatModelFromEnv();
  const memoryStore = createSqliteMemoryStore();
  const learning = createLearningService({
    evaluator: createModelLearningEvaluator(llm),
    memoryStore,
  });
  const traceStore = new SqliteTraceStore();
  const app = createApp({
    registry: createRuntimeRegistry({ llm, memoryStore }),
    conversationStore: createSqliteConversationStore(),
    memoryStore,
    learning,
    summarizationModel: llm,
    routerLlm: llm,
    traceStore,
    env: process.env,
  });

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
