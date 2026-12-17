import {
  AIMessage,
  type BaseMessage,
  ToolMessage,
} from "@langchain/core/messages";
import type { GraphNode, ToolName, TraceEvent } from "./strategy.js";

function contentToText(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }

  if (Array.isArray(content)) {
    return content
      .map((block) => {
        if (typeof block === "string") {
          return block;
        }

        if (
          block !== null &&
          typeof block === "object" &&
          "text" in block &&
          typeof block.text === "string"
        ) {
          return block.text;
        }

        return "";
      })
      .join("");
  }

  if (content === null || content === undefined) {
    return "";
  }

  return String(content);
}

function normalizeText(value: string): string {
  return value.replace(/\r\n/g, "\n").trim();
}

function sortForJson(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortForJson);
  }

  if (value !== null && typeof value === "object") {
    return Object.keys(value as Record<string, unknown>)
      .sort()
      .reduce<Record<string, unknown>>((accumulator, key) => {
        accumulator[key] = sortForJson((value as Record<string, unknown>)[key]);
        return accumulator;
      }, {});
  }

  return value;
}

export function stableStringify(value: unknown): string {
  return JSON.stringify(sortForJson(value));
}

function indentContinuation(value: string, spaces: number): string {
  const indentation = " ".repeat(spaces);
  return value.replace(/\n/g, `\n${indentation}`);
}

export function messagesToTrace(messages: BaseMessage[], node: GraphNode): TraceEvent[] {
  const trace: TraceEvent[] = [];

  for (const message of messages) {
    if (message instanceof AIMessage) {
      const content = normalizeText(contentToText(message.content));
      const toolCalls = message.tool_calls ?? [];

      if (toolCalls.length > 0) {
        if (content.length > 0) {
          trace.push({ type: "thought", content, node });
        }

        for (const toolCall of toolCalls) {
          trace.push({
            type: "action",
            tool: toolCall.name as ToolName,
            args: toolCall.args ?? {},
            node,
          });
        }

        continue;
      }

      if (content.length > 0) {
        trace.push({ type: "answer", content, node });
      }

      continue;
    }

    if (message instanceof ToolMessage) {
      const toolName = typeof message.name === "string" ? (message.name as ToolName) : undefined;
      trace.push({
        type: "observation",
        content: normalizeText(contentToText(message.content)),
        ...(toolName ? { tool: toolName } : {}),
        node,
      });
    }
  }

  return trace;
}

function formatEvent(event: TraceEvent, index: number): string {
  const prefix = `${index}. [${event.node}]`;

  switch (event.type) {
    case "thought":
      return `${prefix} thought: ${indentContinuation(normalizeText(event.content), 3)}`;
    case "action": {
      const content = event.content ? ` ${indentContinuation(normalizeText(event.content), 3)}` : "";
      return `${prefix} action: ${event.tool}(${stableStringify(event.args)})${content}`;
    }
    case "observation": {
      const tool = event.tool ? ` [${event.tool}]` : "";
      return `${prefix} observation${tool}: ${indentContinuation(normalizeText(event.content), 3)}`;
    }
    case "plan":
      return `${prefix} plan: ${event.steps.map((step, stepIndex) => `${stepIndex + 1}) ${step}`).join("; ")}`;
    case "critique":
      return `${prefix} critique: ${indentContinuation(normalizeText(event.content), 3)}`;
    case "route": {
      const source = event.source ? ` (${event.source})` : "";
      return `${prefix} route: ${event.route}${source} — ${indentContinuation(normalizeText(event.reason), 3)}`;
    }
    case "fallback":
      return `${prefix} fallback: ${event.from} → ${event.to}`;
    case "answer":
      return `${prefix} answer: ${indentContinuation(normalizeText(event.content), 3)}`;
  }
}

export function formatTrace(events: TraceEvent[]): string {
  if (events.length === 0) {
    return "(trace vazio)";
  }

  return events.map((event, index) => formatEvent(event, index + 1)).join("\n");
}
