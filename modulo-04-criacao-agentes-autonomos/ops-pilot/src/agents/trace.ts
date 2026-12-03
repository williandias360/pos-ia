import {
  AIMessage,
  type BaseMessage,
  ToolMessage,
} from "@langchain/core/messages";
import type { ToolName, TraceEvent } from "./strategy.js";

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

export function messagesToTrace(messages: BaseMessage[]): TraceEvent[] {
  const trace: TraceEvent[] = [];

  for (const message of messages) {
    if (message instanceof AIMessage) {
      const content = normalizeText(contentToText(message.content));
      const toolCalls = message.tool_calls ?? [];

      if (toolCalls.length > 0) {
        if (content.length > 0) {
          trace.push({ type: "thought", content });
        }

        for (const toolCall of toolCalls) {
          trace.push({
            type: "action",
            tool: toolCall.name as ToolName,
            args: toolCall.args ?? {},
          });
        }

        continue;
      }

      if (content.length > 0) {
        trace.push({ type: "answer", content });
      }

      continue;
    }

    if (message instanceof ToolMessage) {
      const toolName = typeof message.name === "string" ? (message.name as ToolName) : undefined;
      trace.push({
        type: "observation",
        content: normalizeText(contentToText(message.content)),
        ...(toolName ? { tool: toolName } : {}),
      });
    }
  }

  return trace;
}

function formatEvent(event: TraceEvent, index: number): string {
  switch (event.type) {
    case "thought":
      return `${index}. thought: ${indentContinuation(normalizeText(event.content), 3)}`;
    case "action": {
      const content = event.content ? ` ${indentContinuation(normalizeText(event.content), 3)}` : "";
      return `${index}. action: ${event.tool}(${stableStringify(event.args)})${content}`;
    }
    case "observation": {
      const tool = event.tool ? ` [${event.tool}]` : "";
      return `${index}. observation${tool}: ${indentContinuation(normalizeText(event.content), 3)}`;
    }
    case "plan":
      return `${index}. plan: ${event.steps.map((step, stepIndex) => `${stepIndex + 1}) ${step}`).join("; ")}`;
    case "critique":
      return `${index}. critique: ${indentContinuation(normalizeText(event.content), 3)}`;
    case "answer":
      return `${index}. answer: ${indentContinuation(normalizeText(event.content), 3)}`;
  }
}

export function formatTrace(events: TraceEvent[]): string {
  if (events.length === 0) {
    return "(trace vazio)";
  }

  return events.map((event, index) => formatEvent(event, index + 1)).join("\n");
}
