import { describe, expect, test } from "vitest";
import {
  approvalDecisionRequestSchema,
  approvalDecisionResponseSchema,
  chatPendingSchema,
  chatRequestSchema,
  chatSuccessSchema,
  errorPayloadSchema,
} from "../lib/api-schemas.js";
import {
  approvalDecisionFixture,
  chatPendingFixture,
  chatSuccessFixture,
} from "./helpers/fakes.js";

describe("chatRequestSchema", () => {
  test("aceita mensagem com trim e conversationId opcional", () => {
    expect(chatRequestSchema.parse({ message: "  oi  " })).toEqual({
      message: "oi",
    });
    expect(
      chatRequestSchema.parse({ message: "oi", conversationId: " conv-1 " }),
    ).toEqual({ message: "oi", conversationId: "conv-1" });
  });

  test("rejeita vazio, só espaços e acima do limite", () => {
    expect(chatRequestSchema.safeParse({ message: "   " }).success).toBe(false);
    expect(chatRequestSchema.safeParse({}).success).toBe(false);
    expect(
      chatRequestSchema.safeParse({ message: "a".repeat(4001) }).success,
    ).toBe(false);
    expect(
      chatRequestSchema.safeParse({ message: "oi", conversationId: " " })
        .success,
    ).toBe(false);
  });
});

describe("chatSuccessSchema", () => {
  test("valida resposta 200 e transforma trace em eventos tipados", () => {
    const parsed = chatSuccessSchema.safeParse({
      ...chatSuccessFixture,
      trace: [
        { type: "answer", node: "resposta", content: "ok" },
        { type: "futuro", node: "x", extra: 1 },
      ],
    });

    expect(parsed.success).toBe(true);

    if (!parsed.success) {
      return;
    }

    expect(parsed.data.trace[0]).toEqual({
      type: "answer",
      node: "resposta",
      content: "ok",
    });
    expect(parsed.data.trace[1].type).toBe("unknown");
    expect(parsed.data.conversationId).toBe("conv-123");
  });

  test("rejeita ausência de requestId/answer/trace ou trace inválido", () => {
    const { requestId: _requestId, ...withoutRequestId } = chatSuccessFixture;
    expect(chatSuccessSchema.safeParse(withoutRequestId).success).toBe(false);
    expect(
      chatSuccessSchema.safeParse({ ...chatSuccessFixture, trace: "x" })
        .success,
    ).toBe(false);
    expect(
      chatSuccessSchema.safeParse({ ...chatSuccessFixture, answer: 1 }).success,
    ).toBe(false);
  });
});

describe("chatPendingSchema", () => {
  test("valida 202 com approval completo", () => {
    const parsed = chatPendingSchema.safeParse(chatPendingFixture);
    expect(parsed.success).toBe(true);

    if (parsed.success) {
      expect(parsed.data.approval.id).toBe("apr-9");
      expect(parsed.data.trace?.[0].type).toBe("action");
    }
  });

  test("rejeita 202 sem id ou descrição de aprovação", () => {
    expect(
      chatPendingSchema.safeParse({
        approval: { id: "apr-1", description: " " },
      }).success,
    ).toBe(false);
    expect(
      chatPendingSchema.safeParse({ approval: { description: "x" } }).success,
    ).toBe(false);
    expect(chatPendingSchema.safeParse({}).success).toBe(false);
    expect(chatPendingSchema.safeParse({ approval: null }).success).toBe(false);
  });

  test("aceita 202 mínimo com requestId/trace/metrics opcionais", () => {
    expect(
      chatPendingSchema.safeParse({
        approval: { id: "apr-1", description: "Ação" },
      }).success,
    ).toBe(true);
  });
});

describe("decisão de aprovação", () => {
  test("request aceita apenas approve/deny", () => {
    expect(
      approvalDecisionRequestSchema.safeParse({ decision: "approve" }).success,
    ).toBe(true);
    expect(
      approvalDecisionRequestSchema.safeParse({ decision: "deny" }).success,
    ).toBe(true);
    expect(
      approvalDecisionRequestSchema.safeParse({ decision: "cancel" }).success,
    ).toBe(false);
    expect(approvalDecisionRequestSchema.safeParse({}).success).toBe(false);
  });

  test("response aceita campos opcionais e objeto vazio", () => {
    expect(approvalDecisionResponseSchema.safeParse({}).success).toBe(true);

    const parsed = approvalDecisionResponseSchema.safeParse(
      approvalDecisionFixture,
    );
    expect(parsed.success).toBe(true);

    if (parsed.success) {
      expect(parsed.data.answer).toBe("Incidente inc-123 resolvido.");
      expect(parsed.data.trace?.[0].type).toBe("answer");
      expect(parsed.data.status).toBe("approved");
    }
  });

  test("response rejeita tipos inválidos", () => {
    expect(
      approvalDecisionResponseSchema.safeParse({ answer: 42 }).success,
    ).toBe(false);
    expect(
      approvalDecisionResponseSchema.safeParse({ trace: "x" }).success,
    ).toBe(false);
  });
});

describe("errorPayloadSchema", () => {
  test("aceita payload do backend e campos desconhecidos", () => {
    const parsed = errorPayloadSchema.safeParse({
      code: "INVALID_BODY",
      message: "message não pode ser vazio.",
      issues: [{ path: "message", message: "x", code: "too_small" }],
      validStrategies: ["react"],
    });

    expect(parsed.success).toBe(true);

    if (parsed.success) {
      expect(parsed.data.code).toBe("INVALID_BODY");
      expect(parsed.data.issues?.[0].code).toBe("too_small");
    }
  });

  test("aceita objeto vazio ou só message e rejeita tipos errados", () => {
    expect(errorPayloadSchema.safeParse({}).success).toBe(true);
    expect(errorPayloadSchema.safeParse({ message: "erro" }).success).toBe(
      true,
    );
    expect(errorPayloadSchema.safeParse({ message: 12 }).success).toBe(false);
    expect(errorPayloadSchema.safeParse({ issues: "x" }).success).toBe(false);
  });
});
