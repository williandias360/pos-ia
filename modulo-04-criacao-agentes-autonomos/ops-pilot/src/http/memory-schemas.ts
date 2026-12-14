import { z } from "zod";
import { MAX_LEARNED_FACT_LENGTH } from "../learning/fact.js";
import { MAX_USER_ID_LENGTH } from "./schemas.js";

const userIdSchema = z
  .string({
    required_error: "userId é obrigatório.",
    invalid_type_error: "userId deve ser texto.",
  })
  .trim()
  .min(1, "userId não pode ser vazio.")
  .max(
    MAX_USER_ID_LENGTH,
    `userId deve ter no máximo ${MAX_USER_ID_LENGTH} caracteres.`,
  );

const factSchema = z
  .string({
    required_error: "fact é obrigatório.",
    invalid_type_error: "fact deve ser texto.",
  })
  .trim()
  .min(1, "fact não pode ser vazio.")
  .max(
    MAX_LEARNED_FACT_LENGTH,
    `fact deve ter no máximo ${MAX_LEARNED_FACT_LENGTH} caracteres.`,
  )
  .refine(
    (value) => !value.includes("\n") && !value.includes("\r"),
    "fact deve conter uma única linha.",
  );

const memoryIdSchema = z
  .string({
    required_error: "memoryId é obrigatório.",
    invalid_type_error: "memoryId deve ser texto.",
  })
  .trim()
  .min(1, "memoryId não pode ser vazio.")
  .max(200, "memoryId deve ter no máximo 200 caracteres.");

const limitSchema = z.preprocess(
  (value) => (Array.isArray(value) ? Number.NaN : value),
  z.coerce
    .number({
      invalid_type_error: "limit deve ser um número.",
    })
    .int("limit deve ser um inteiro.")
    .min(1, "limit deve ser no mínimo 1.")
    .max(200, "limit deve ser no máximo 200."),
);

export const createMemoryRequestSchema = z.object({
  userId: userIdSchema,
  fact: factSchema,
});

export const listMemoriesQuerySchema = z.object({
  userId: userIdSchema,
  limit: limitSchema.optional().default(50),
});

export const deleteMemoryQuerySchema = z.object({
  userId: userIdSchema,
});

export const memoryIdParamSchema = z.object({
  memoryId: memoryIdSchema,
});

export type CreateMemoryRequest = z.infer<typeof createMemoryRequestSchema>;
export type ListMemoriesQueryInput = z.infer<typeof listMemoriesQuerySchema>;
export type DeleteMemoryQueryInput = z.infer<typeof deleteMemoryQuerySchema>;
export type MemoryIdParam = z.infer<typeof memoryIdParamSchema>;
