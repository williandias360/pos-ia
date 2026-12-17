import { z } from "zod";

export const MAX_CHAT_MESSAGE_LENGTH = 4000;
export const MAX_USER_ID_LENGTH = 200;
export const MAX_REQUEST_ID_LENGTH = 128;
export const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]+$/;

export const chatRequestSchema = z.object({
  message: z
    .string({
      required_error: "message é obrigatório.",
      invalid_type_error: "message deve ser texto.",
    })
    .trim()
    .min(1, "message não pode ser vazio.")
    .max(
      MAX_CHAT_MESSAGE_LENGTH,
      `message deve ter no máximo ${MAX_CHAT_MESSAGE_LENGTH} caracteres.`,
    ),
  conversationId: z
    .string({ invalid_type_error: "conversationId deve ser texto." })
    .trim()
    .min(1, "conversationId não pode ser vazio.")
    .optional(),
  strategy: z
    .string({ invalid_type_error: "strategy deve ser texto." })
    .trim()
    .min(1, "strategy não pode ser vazio.")
    .optional(),
  reflect: z
    .boolean({ invalid_type_error: "reflect deve ser booleano." })
    .default(false),
  userId: z
    .string({ invalid_type_error: "userId deve ser texto." })
    .trim()
    .min(1, "userId não pode ser vazio.")
    .max(
      MAX_USER_ID_LENGTH,
      `userId deve ter no máximo ${MAX_USER_ID_LENGTH} caracteres.`,
    )
    .optional(),
  requestId: z
    .string({ invalid_type_error: "requestId deve ser texto." })
    .trim()
    .min(1, "requestId não pode ser vazio.")
    .max(
      MAX_REQUEST_ID_LENGTH,
      `requestId deve ter no máximo ${MAX_REQUEST_ID_LENGTH} caracteres.`,
    )
    .regex(
      REQUEST_ID_PATTERN,
      "requestId deve conter apenas letras, dígitos, hífens e underscores.",
    )
    .optional(),
});

export type ChatRequest = z.infer<typeof chatRequestSchema>;

export interface ValidationIssue {
  path: string;
  message: string;
  code: string;
}

/** Maps zod issues to the public, field-oriented validation payload. */
export function toValidationIssues(error: z.ZodError): ValidationIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.join(".") || "body",
    message: issue.message,
    code: issue.code,
  }));
}

export function invalidJsonIssue(message = "JSON inválido."): ValidationIssue {
  return { path: "body", message, code: "invalid_json" };
}

export function payloadTooLargeIssue(): ValidationIssue {
  return {
    path: "body",
    message: "Corpo da requisição excede o tamanho máximo.",
    code: "payload_too_large",
  };
}

export const requestIdParamSchema = z
  .string({ invalid_type_error: "requestId deve ser texto." })
  .trim()
  .min(1, "requestId não pode ser vazio.")
  .max(MAX_REQUEST_ID_LENGTH, `requestId deve ter no máximo ${MAX_REQUEST_ID_LENGTH} caracteres.`)
  .regex(
    REQUEST_ID_PATTERN,
    "requestId deve conter apenas letras, dígitos, hífens e underscores.",
  );

export type RequestIdParam = z.infer<typeof requestIdParamSchema>;

export const MAX_STATS_WINDOW_HOURS = 24 * 365;

export const statsQuerySchema = z.object({
  since: z.coerce
    .number({ invalid_type_error: "since deve ser um número." })
    .int("since deve ser um inteiro.")
    .positive("since deve ser maior que zero.")
    .max(
      MAX_STATS_WINDOW_HOURS,
      `since deve ser no máximo ${MAX_STATS_WINDOW_HOURS} horas.`,
    )
    .default(24),
});

export type StatsQuery = z.infer<typeof statsQuerySchema>;

export function validateRequestIdParam(
  value: unknown,
): { ok: true; requestId: string } | { ok: false; issue: ValidationIssue } {
  const parsed = requestIdParamSchema.safeParse(value);

  if (!parsed.success) {
    return {
      ok: false,
      issue: toValidationIssues(parsed.error)[0],
    };
  }

  return { ok: true, requestId: parsed.data };
}
