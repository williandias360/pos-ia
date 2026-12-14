import { z } from "zod";

/** Structured decision produced by the learning evaluator for one turn. */
export const learningDecisionSchema = z.object({
  hasLearning: z
    .boolean()
    .describe(
      "true somente para fatos duráveis sobre o usuário; false para pedidos pontuais, perguntas, comandos, status, incidentes e segredos.",
    ),
  fact: z
    .string()
    .describe(
      "Fato durável em uma linha, sem segredos; string vazia quando hasLearning for false.",
    ),
});

export type LearningDecision = z.infer<typeof learningDecisionSchema>;

/** Evaluator contract: receives only the last user message of the turn. */
export interface LearningEvaluator {
  evaluate(userMessage: string): Promise<LearningDecision>;
}

/** Input of the learning service. */
export interface LearningRequest {
  userId: string;
  message: string;
}

export type LearningStatus =
  | "learned"
  | "duplicate"
  | "not_learned"
  | "invalid"
  | "secret"
  | "failed";

/** Internal result of an evaluation; never contains the fact or the message. */
export interface LearningResult {
  status: LearningStatus;
  created: boolean;
}

/** Minimal interface used by the chat to schedule background learning. */
export interface LearningScheduler {
  schedule(request: LearningRequest): void;
}

export interface LearningService extends LearningScheduler {
  evaluate(request: LearningRequest): Promise<LearningResult>;
}
