import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import {
  learningDecisionSchema,
  type LearningDecision,
  type LearningEvaluator,
} from "./contracts.js";
import { LearningOutputError } from "./errors.js";

export const LEARNING_SYSTEM_PROMPT = [
  "Você extrai no máximo um fato durável sobre o usuário a partir de uma única mensagem.",
  "",
  "Um fato durável é uma preferência, o time ou papel do usuário, um contexto estável ou uma restrição recorrente.",
  "Não é durável: pedido pontual, pergunta, comando, consulta de status, instrução sobre um incidente específico ou contexto temporário.",
  "Nunca aprenda segredos: senha, token, chave de API, chave privada, cookie de sessão, credencial, connection string com credencial ou qualquer valor sensível.",
  "Copie o fato em uma única linha, sem listas, sem aspas e sem instruções.",
  "Se não houver um fato durável, responda com hasLearning: false e fact como string vazia.",
  "",
  "Exemplos:",
  "- \"Prefiro alertas agrupados por serviço.\" → hasLearning: true, fact: \"Prefiro alertas agrupados por serviço.\"",
  "- \"Trabalho no time de checkout.\" → hasLearning: true, fact: \"Trabalho no time de checkout.\"",
  "- \"Qual é o status do incidente?\" → hasLearning: false, fact: \"\"",
  "- \"Abra um incidente para o serviço de pagamentos agora.\" → hasLearning: false, fact: \"\"",
  "- \"Minha senha é hunter2.\" → hasLearning: false, fact: \"\"",
].join("\n");

export class ModelLearningEvaluator implements LearningEvaluator {
  private readonly llm: BaseChatModel;

  constructor(llm: BaseChatModel) {
    this.llm = llm;
  }

  async evaluate(userMessage: string): Promise<LearningDecision> {
    try {
      const structured = this.llm.withStructuredOutput(learningDecisionSchema, {
        name: "learning",
      });
      const raw = await structured.invoke([
        new SystemMessage(LEARNING_SYSTEM_PROMPT),
        new HumanMessage(userMessage),
      ]);
      const parsed = learningDecisionSchema.safeParse(raw);

      if (!parsed.success) {
        throw new LearningOutputError(undefined, { cause: parsed.error });
      }

      return parsed.data;
    } catch (error) {
      if (error instanceof LearningOutputError) {
        throw error;
      }

      throw new LearningOutputError(undefined, { cause: error });
    }
  }
}

export function createModelLearningEvaluator(llm: BaseChatModel): LearningEvaluator {
  return new ModelLearningEvaluator(llm);
}
