import { DomainError } from "../agents/errors.js";

/** Raised when a memory operation receives an empty or otherwise invalid input. */
export class InvalidMemoryError extends DomainError {
  constructor(message: string) {
    super("INVALID_MEMORY_INPUT", message);
  }
}

/** Raised when a persisted embedding does not match the expected shape. */
export class MemoryIntegrityError extends DomainError {
  constructor(message: string, options?: { cause?: unknown }) {
    super("MEMORY_INTEGRITY_ERROR", message, options);
  }
}

/** Raised when the embedding provider cannot load or produce a vector. */
export class EmbeddingError extends DomainError {
  constructor(message: string, options?: { cause?: unknown }) {
    super("EMBEDDING_FAILED", message, options);
  }
}

/** Raised when a manual memory creation contains sensitive content. */
export class SensitiveMemoryError extends DomainError {
  constructor() {
    super("SENSITIVE_MEMORY_FACT", "O fato informado não pode ser armazenado.");
  }
}

/** Raised when a memory identifier does not exist for the supplied user. */
export class MemoryNotFoundError extends DomainError {
  constructor() {
    super("MEMORY_NOT_FOUND", "Memória não encontrada.");
  }
}
