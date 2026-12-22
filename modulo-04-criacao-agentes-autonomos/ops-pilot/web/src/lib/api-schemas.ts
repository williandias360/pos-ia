import { z } from "zod";
import { parseTraceEvents, type TraceEvent } from "./trace.js";

export const MAX_CHAT_MESSAGE_LENGTH = 4000;

export const traceEventsSchema = z
  .array(z.unknown())
  .transform((value): TraceEvent[] => parseTraceEvents(value));

export const chatRequestSchema = z.object({
  message: z
    .string({ invalid_type_error: "message deve ser texto." })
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
});

export type ChatRequest = z.infer<typeof chatRequestSchema>;

const metricsSchema = z.record(z.unknown());

export const chatSuccessSchema = z.object({
  requestId: z.string().min(1, "requestId é obrigatório."),
  answer: z.string(),
  trace: traceEventsSchema,
  metrics: metricsSchema.optional(),
  conversationId: z.string().min(1).optional(),
});

export type ChatSuccess = z.infer<typeof chatSuccessSchema>;

export const approvalSchema = z.object({
  id: z.string().trim().min(1, "approval.id é obrigatório."),
  description: z.string().trim().min(1, "approval.description é obrigatória."),
});

export const chatPendingSchema = z.object({
  requestId: z.string().min(1).optional(),
  approval: approvalSchema,
  trace: traceEventsSchema.optional(),
  metrics: metricsSchema.optional(),
});

export type ChatPending = z.infer<typeof chatPendingSchema>;

export const approvalDecisionSchema = z.enum(["approve", "deny"]);

export type ApprovalDecision = z.infer<typeof approvalDecisionSchema>;

export const approvalDecisionRequestSchema = z.object({
  decision: approvalDecisionSchema,
});

export type ApprovalDecisionRequest = z.infer<
  typeof approvalDecisionRequestSchema
>;

export const approvalDecisionResponseSchema = z.object({
  requestId: z.string().min(1).optional(),
  status: z.string().min(1).optional(),
  answer: z.string().optional(),
  trace: traceEventsSchema.optional(),
  metrics: metricsSchema.optional(),
});

export type ApprovalDecisionResponse = z.infer<
  typeof approvalDecisionResponseSchema
>;

export const errorPayloadSchema = z.object({
  code: z.string().optional(),
  message: z.string().optional(),
  issues: z
    .array(
      z.object({
        path: z.string().optional(),
        message: z.string().optional(),
        code: z.string().optional(),
      }),
    )
    .optional(),
});

export type ErrorPayload = z.infer<typeof errorPayloadSchema>;
