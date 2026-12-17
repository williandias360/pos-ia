import type { TraceEvent } from "../agents/strategy.js";

export interface TraceLogEvent {
  level: string;
  requestId: string;
  node: string;
  type: string;
  timestamp: string;
}

/**
 * Emite exatamente uma linha JSON por evento de rastreio, contendo apenas
 * metadados (nível, requestId, nó, tipo, carimbo). Nunca inclui payloads de
 * requisição ou resposta, que ficam armazenados somente no banco de rastreio.
 */
export function logTraceEvent(event: TraceLogEvent): void {
  const line = {
    level: event.level,
    requestId: event.requestId,
    node: event.node,
    type: event.type,
    timestamp: event.timestamp,
  };

  process.stdout.write(`${JSON.stringify(line)}\n`);
}

/**
 * Emite uma linha de log para cada evento de um trace, preservando a ordem.
 * Cada evento produz exatamente uma linha JSON com metadados apenas.
 */
export function logTrace(events: TraceEvent[], input: {
  level: string;
  requestId: string;
  timestamp: string;
}): void {
  for (const event of events) {
    logTraceEvent({
      level: input.level,
      requestId: input.requestId,
      node: event.node,
      type: event.type,
      timestamp: input.timestamp,
    });
  }
}
