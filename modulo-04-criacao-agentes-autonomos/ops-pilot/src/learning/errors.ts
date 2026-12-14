import { DomainError } from "../agents/errors.js";

export const DEFAULT_LEARNING_OUTPUT_ERROR_MESSAGE =
  "O avaliador não produziu uma decisão válida.";

/** Raised when the structured evaluator output is missing or invalid. */
export class LearningOutputError extends DomainError {
  constructor(
    message = DEFAULT_LEARNING_OUTPUT_ERROR_MESSAGE,
    options?: { cause?: unknown },
  ) {
    super("LEARNING_OUTPUT_ERROR", message, options);
  }
}
