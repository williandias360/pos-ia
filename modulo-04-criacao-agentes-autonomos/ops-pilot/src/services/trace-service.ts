import type { TraceEvent } from "../agents/strategy.js";
import type { ChatMetrics } from "./chat-service.js";

export interface TraceRequestIdResult {
  requestId: string;
  source: "header" | "body" | "generated";
}

export interface PersistTraceInput {
  requestId: string;
  status: "completed" | "failed" | "in_progress";
  metrics: ChatMetrics;
  trace: TraceEvent[];
  requestIdHeader: string | null;
  requestIdBody: string | null;
}

export interface TraceQueryResult {
  requestId: string;
  createdAt: string;
  status: string;
  metrics: unknown;
  trace: Array<{
    id: number;
    node: string;
    type: string;
    payload: unknown | null;
    createdAt: string;
    sequence: number;
  }>;
}

/**
 * Extrai o identificador de correlação da requisição.
 *
 * Regra de canonicidade: o cabeçalho `X-Request-Id` é a fonte canônica quando
 * informado, mesmo que o corpo também envie um `requestId` diferente. Quando
 * nenhum dos dois está presente, um identificador é gerado automaticamente.
 */
export function extractRequestId(
  bodyRequestId: string | undefined,
  headerRequestId: string | undefined,
): TraceRequestIdResult {
  if (typeof headerRequestId === "string" && headerRequestId.trim().length > 0) {
    return { requestId: headerRequestId.trim(), source: "header" };
  }

  if (typeof bodyRequestId === "string" && bodyRequestId.trim().length > 0) {
    return { requestId: bodyRequestId.trim(), source: "body" };
  }

  return { requestId: crypto.randomUUID(), source: "generated" };
}

/**
 * Monta uma linha de log JSON contendo apenas metadados do evento de rastreio.
 * Nunca inclui payloads de requisição ou resposta.
 */
export function formatTraceLogLine(input: {
  level: string;
  requestId: string;
  node: string;
  type: string;
  timestamp: string;
}): string {
  const line = {
    level: input.level,
    requestId: input.requestId,
    node: input.node,
    type: input.type,
    timestamp: input.timestamp,
  };

  return JSON.stringify(line);
}

/**
 * Constrói o payload de resposta de `GET /requests/:id` a partir do registro
 * de métricas e dos eventos de trace ordenados.
 */
export function buildTraceQueryResult(
  record: { id: string; createdAt: string; status: string; metrics: unknown },
  events: Array<{
    id: number;
    node: string;
    type: string;
    payload: unknown | null;
    createdAt: string;
    sequence: number;
  }>,
): TraceQueryResult {
  return {
    requestId: record.id,
    createdAt: record.createdAt,
    status: record.status,
    metrics: record.metrics,
    trace: events.map((event) => ({
      id: event.id,
      node: event.node,
      type: event.type,
      payload: event.payload,
      createdAt: event.createdAt,
      sequence: event.sequence,
    })),
  };
}

/**
 * Separa as métricas do turno em um valor serializável para persistência.
 */
export function serializeMetrics(metrics: ChatMetrics): unknown {
  return {
    llmCalls: metrics.llmCalls,
    latencyMs: metrics.latencyMs,
    modelUsed: metrics.modelUsed,
    historyMessages: metrics.historyMessages,
    promptTokens: metrics.promptTokens,
    contextBreakdown: metrics.contextBreakdown,
  };
}
