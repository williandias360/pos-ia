export class DomainError extends Error {
  readonly code: string;

  constructor(code: string, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = new.target.name;
    this.code = code;
  }
}

export class ModelConfigError extends DomainError {
  constructor(message: string, options?: { cause?: unknown }) {
    super("MODEL_CONFIG_ERROR", message, options);
  }
}

export class InvalidIterationLimitError extends DomainError {
  constructor(message: string) {
    super("INVALID_ITERATION_LIMIT", message);
  }
}

export class InvalidAlertStatusError extends DomainError {
  constructor(message: string) {
    super("INVALID_ALERT_STATUS", message);
  }
}

export class InvalidIncidentInputError extends DomainError {
  constructor(message: string) {
    super("INVALID_INCIDENT_INPUT", message);
  }
}

export class InvalidSeverityError extends DomainError {
  constructor(message: string) {
    super("INVALID_SEVERITY", message);
  }
}

export class ServiceNotFoundError extends DomainError {
  constructor(service: string) {
    super("SERVICE_NOT_FOUND", `Serviço '${service}' não encontrado.`);
  }
}

export class IncidentNotFoundError extends DomainError {
  constructor(id: string) {
    super("INCIDENT_NOT_FOUND", `Incidente '${id}' não encontrado.`);
  }
}

export class IncidentAlreadyResolvedError extends DomainError {
  constructor(id: string) {
    super("INCIDENT_ALREADY_RESOLVED", `Incidente '${id}' já está resolvido.`);
  }
}

export class InvalidPlanError extends DomainError {
  constructor(message: string) {
    super("INVALID_PLAN", message);
  }
}

export class IterationLimitError extends DomainError {
  constructor(limit: number) {
    super("ITERATION_LIMIT", `Limite de iterações (${limit}) atingido.`);
  }
}

export class UnknownStrategyError extends DomainError {
  constructor(name: string, validNames: string[]) {
    super(
      "UNKNOWN_STRATEGY",
      `Estratégia '${name}' desconhecida. Estratégias válidas: ${validNames.join(", ")}.`,
    );
  }
}

export class UnknownScenarioError extends DomainError {
  constructor(name: string, validNames: string[]) {
    super(
      "UNKNOWN_SCENARIO",
      `Cenário '${name}' desconhecido. Cenários válidos: ${validNames.join(", ")}.`,
    );
  }
}

export class InvalidReflectionLimitError extends DomainError {
  constructor(message: string) {
    super("INVALID_REFLECTION_LIMIT", message);
  }
}

export class CriticOutputError extends DomainError {
  constructor(message: string, options?: { cause?: unknown }) {
    super("CRITIC_OUTPUT_ERROR", message, options);
  }
}

export class ChatTimeoutError extends DomainError {
  constructor(limitMs: number) {
    const limit =
      limitMs >= 1000 && limitMs % 1000 === 0 ? `${limitMs / 1000} segundos` : `${limitMs} ms`;
    super("CHAT_TIMEOUT", `A execução excedeu o limite de ${limit}.`);
  }
}

export class DatabaseConfigError extends DomainError {
  constructor(message: string) {
    super("DATABASE_CONFIG_ERROR", message);
  }
}

export class SeedGuardError extends DomainError {
  constructor(message: string) {
    super("SEED_GUARD_ERROR", message);
  }
}

export class ToolExecutionError extends DomainError {
  constructor(message: string, options?: { cause?: unknown }) {
    super("TOOL_EXECUTION_ERROR", message, options);
  }
}

export function toErrorPayload(error: unknown): { code: string; message: string } {
  if (error instanceof DomainError) {
    return { code: error.code, message: error.message };
  }

  if (error instanceof Error) {
    return { code: "TOOL_EXECUTION_ERROR", message: error.message };
  }

  return { code: "TOOL_EXECUTION_ERROR", message: "Erro inesperado ao executar a ferramenta." };
}
