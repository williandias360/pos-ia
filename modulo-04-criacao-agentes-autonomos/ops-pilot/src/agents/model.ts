import { ChatOpenAI } from "@langchain/openai";
import { z } from "zod";
import { ModelConfigError } from "./errors.js";

export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

const envSchema = z.object({
  OPENROUTER_API_KEY: z.string().trim().min(1, "OPENROUTER_API_KEY é obrigatória."),
  OPENROUTER_MODEL: z.string().trim().min(1, "OPENROUTER_MODEL é obrigatório."),
});

export function createChatModelFromEnv(env: NodeJS.ProcessEnv = process.env): ChatOpenAI {
  const parsed = envSchema.safeParse(env);

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "config"}: ${issue.message}`)
      .join(" ");
    throw new ModelConfigError(
      `Configuração do OpenRouter ausente ou inválida. ${details}`,
    );
  }

  return new ChatOpenAI({
    model: parsed.data.OPENROUTER_MODEL,
    apiKey: parsed.data.OPENROUTER_API_KEY,
    temperature: 0,
    configuration: {
      baseURL: OPENROUTER_BASE_URL,
    },
  });
}

export function createModel(): ChatOpenAI {
  return createChatModelFromEnv();
}
