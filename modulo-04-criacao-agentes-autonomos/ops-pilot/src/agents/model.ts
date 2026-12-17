import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { ChatOpenAI } from "@langchain/openai";
import { z } from "zod";
import { ModelConfigError } from "./errors.js";
import { ResilientChatModel } from "./model-resilience.js";

export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

const envSchema = z.object({
  OPENROUTER_API_KEY: z.string().trim().min(1, "OPENROUTER_API_KEY é obrigatória."),
  OPENROUTER_MODEL: z.string().trim().min(1, "OPENROUTER_MODEL é obrigatório."),
  OPENROUTER_MODEL_FALLBACK: z.string().trim().optional(),
});

export interface ModelConfig {
  apiKey: string;
  primaryModel: string;
  fallbackModel?: string;
}

export function readModelConfig(env: NodeJS.ProcessEnv = process.env): ModelConfig {
  const parsed = envSchema.safeParse(env);

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "config"}: ${issue.message}`)
      .join(" ");
    throw new ModelConfigError(
      `Configuração do OpenRouter ausente ou inválida. ${details}`,
    );
  }

  const primaryModel = parsed.data.OPENROUTER_MODEL;
  const candidateFallback = parsed.data.OPENROUTER_MODEL_FALLBACK;
  const fallbackModel =
    candidateFallback && candidateFallback.length > 0 && candidateFallback !== primaryModel
      ? candidateFallback
      : undefined;

  return {
    apiKey: parsed.data.OPENROUTER_API_KEY,
    primaryModel,
    ...(fallbackModel ? { fallbackModel } : {}),
  };
}

function baseModel(config: ModelConfig, model: string): ChatOpenAI {
  return new ChatOpenAI({
    model,
    apiKey: config.apiKey,
    temperature: 0,
    configuration: {
      baseURL: OPENROUTER_BASE_URL,
    },
  });
}

export function createChatModelFromEnv(env: NodeJS.ProcessEnv = process.env): BaseChatModel {
  const config = readModelConfig(env);
  const primary = baseModel(config, config.primaryModel);
  const fallback = config.fallbackModel
    ? baseModel(config, config.fallbackModel)
    : undefined;

  return new ResilientChatModel({
    primary,
    ...(fallback ? { fallback } : {}),
    primaryModelName: config.primaryModel,
    ...(config.fallbackModel ? { fallbackModelName: config.fallbackModel } : {}),
  });
}

export function createModel(): BaseChatModel {
  return createChatModelFromEnv();
}
