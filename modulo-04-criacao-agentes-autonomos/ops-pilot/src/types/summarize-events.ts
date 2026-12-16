export interface SummarizeEvent {
  readonly type: "summarize";
  readonly conversationId: string;
  readonly messageCount: number;
  readonly tokenEstimate: number;
  readonly createdAt: string;
}

export type SummarizeEventCallback = (event: SummarizeEvent) => void;
export type EventWriter = (chunk: string) => unknown;

/** Emits metadata only; no summary or conversation content is included. */
export function emitSummarize(
  event: SummarizeEvent,
  onEmit?: SummarizeEventCallback,
  write: EventWriter = (chunk) => process.stdout.write(chunk),
): void {
  const immutableEvent = Object.freeze({ ...event });
  write(`${JSON.stringify(immutableEvent)}\n`);
  onEmit?.(immutableEvent);
}
