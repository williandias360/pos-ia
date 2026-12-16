import type { Request, Response } from "express";
import { z } from "zod";
import { ConversationNotFoundError } from "../agents/errors.js";
import type { ConversationStore } from "../store/conversation-store.js";
import { internalErrorPayload, invalidBodyPayload } from "./error-payloads.js";

const summaryPathSchema = z.object({
  conversationId: z.string().trim().min(1),
});

export function createSummaryController(dependencies: {
  conversationStore: ConversationStore;
}) {
  return async (request: Request, response: Response): Promise<void> => {
    const parsed = summaryPathSchema.safeParse(request.params);
    if (!parsed.success) {
      response.status(400).json(
        invalidBodyPayload([
          {
            path: "conversationId",
            message: "conversationId é obrigatório.",
            code: "required",
          },
        ]),
      );
      return;
    }

    try {
      const summary = await dependencies.conversationStore.getSummary(
        parsed.data.conversationId,
      );
      if (!summary) {
        response.status(200).json(null);
        return;
      }
      response.status(200).json({
        text: summary.text,
        createdAt: summary.createdAt,
        tokenEstimate: summary.tokenEstimate,
      });
    } catch (error) {
      if (error instanceof ConversationNotFoundError) {
        response.status(200).json(null);
        return;
      }
      response.status(500).json(internalErrorPayload());
    }
  };
}
