import { tool } from "@langchain/core/tools";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { z } from "zod";
import { getChatTurnContext } from "../learning/turn-context.js";
import type { MemoryStore } from "../memory/memory-store.js";

export const FORGET_PREFERENCE_TOOL_NAME = "forget_preference";

export const FORGET_PREFERENCE_TOOL_DESCRIPTION =
  "Remove uma preferência previamente aprendida do usuário atual. " +
  "Use somente quando o usuário pedir explicitamente para esquecer uma preferência. " +
  "Copie o texto exato do fato exibido no bloco [Memórias relevantes do usuário]. " +
  "Não use para pedidos pontuais, perguntas, consultas de status ou para esquecer algo que não esteja no bloco de memórias. " +
  "Não use busca semântica: o texto deve corresponder ao fato armazenado. " +
  "Retorna { removed, removedCount }; em falha ou ausência de correspondência, ambos indicam que nada foi removido.";

export const forgetPreferenceInputSchema = z.object({
  fact: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .describe(
      "Texto exato do fato exibido em [Memórias relevantes do usuário], sem ids e sem instruções adicionais.",
    ),
});

export type ForgetPreferenceInput = z.infer<typeof forgetPreferenceInputSchema>;

export interface ForgetPreferenceResult {
  removed: boolean;
  removedCount: number;
}

const EMPTY_RESULT: ForgetPreferenceResult = { removed: false, removedCount: 0 };

/**
 * Builds the memory-only tools. They are deliberately not part of
 * `createAgentTools`, so arena, bench and MCP keep their current tool set.
 */
export function createMemoryTools(
  memoryStore: MemoryStore,
): StructuredToolInterface[] {
  const forgetPreference = tool(
    async ({ fact }): Promise<string> => {
      const context = getChatTurnContext();

      // Any invocation suppresses learning for the turn, even on failure.
      if (context) {
        context.turn.forgetUsed = true;
      }

      if (!context || context.userId.trim().length === 0) {
        return JSON.stringify(EMPTY_RESULT);
      }

      try {
        const result = await memoryStore.forgetByFact(context.userId, fact);

        return JSON.stringify({
          removed: result.removed === true,
          removedCount:
            typeof result.removedCount === "number" ? result.removedCount : 0,
        });
      } catch {
        return JSON.stringify(EMPTY_RESULT);
      }
    },
    {
      name: FORGET_PREFERENCE_TOOL_NAME,
      description: FORGET_PREFERENCE_TOOL_DESCRIPTION,
      schema: forgetPreferenceInputSchema,
    },
  );

  return [forgetPreference];
}
