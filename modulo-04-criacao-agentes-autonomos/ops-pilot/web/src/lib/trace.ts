export type TraceEventType =
  | "thought"
  | "action"
  | "observation"
  | "plan"
  | "critique"
  | "route"
  | "fallback"
  | "answer";

export interface ThoughtTraceEvent {
  type: "thought";
  node: string;
  content: string;
}

export interface ActionTraceEvent {
  type: "action";
  node: string;
  tool: string;
  args: Record<string, unknown>;
  content?: string;
}

export interface ObservationTraceEvent {
  type: "observation";
  node: string;
  content: string;
  tool?: string;
}

export interface PlanTraceEvent {
  type: "plan";
  node: string;
  steps: string[];
  content?: string;
}

export interface CritiqueTraceEvent {
  type: "critique";
  node: string;
  content: string;
}

export interface RouteTraceEvent {
  type: "route";
  node: string;
  route: string;
  reason: string;
  source?: string;
}

export interface FallbackTraceEvent {
  type: "fallback";
  node: string;
  from: string;
  to: string;
}

export interface AnswerTraceEvent {
  type: "answer";
  node: string;
  content: string;
}

export interface UnknownTraceEvent {
  type: "unknown";
  node: string;
  rawType: string;
  fields: Record<string, unknown>;
}

export type KnownTraceEvent =
  | ThoughtTraceEvent
  | ActionTraceEvent
  | ObservationTraceEvent
  | PlanTraceEvent
  | CritiqueTraceEvent
  | RouteTraceEvent
  | FallbackTraceEvent
  | AnswerTraceEvent;

export type TraceEvent = KnownTraceEvent | UnknownTraceEvent;

export interface TraceField {
  label: string;
  value: string;
}

export interface TraceEventView {
  typeLabel: string;
  node: string;
  fields: TraceField[];
}

const TYPE_LABELS: Record<TraceEventType, string> = {
  thought: "Pensamento",
  action: "Ação",
  observation: "Observação",
  plan: "Plano",
  critique: "Crítica",
  route: "Rota",
  fallback: "Fallback",
  answer: "Resposta",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function asStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    return undefined;
  }

  return value;
}

export function safeStringify(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }

  try {
    const serialized = JSON.stringify(value);
    return serialized === undefined ? String(value) : serialized;
  } catch {
    return "[valor não serializável]";
  }
}

function unknownEvent(
  node: string,
  rawType: string,
  fields: Record<string, unknown>,
): UnknownTraceEvent {
  return { type: "unknown", node, rawType, fields };
}

export function parseTraceEvent(value: unknown): TraceEvent {
  if (!isRecord(value)) {
    return unknownEvent("", "desconhecido", { valor: value });
  }

  const rawType = asString(value.type) ?? "desconhecido";
  const node = asString(value.node) ?? "";

  switch (rawType) {
    case "thought":
    case "critique":
    case "answer": {
      const content = asString(value.content);

      if (!node || content === undefined) {
        return unknownEvent(node, rawType, value);
      }

      return { type: rawType, node, content };
    }
    case "action": {
      const tool = asString(value.tool);
      const args = isRecord(value.args) ? value.args : undefined;
      const content = asString(value.content);

      if (!node || tool === undefined || args === undefined) {
        return unknownEvent(node, rawType, value);
      }

      return {
        type: "action",
        node,
        tool,
        args,
        ...(content === undefined ? {} : { content }),
      };
    }
    case "observation": {
      const content = asString(value.content);
      const tool = asString(value.tool);

      if (!node || content === undefined) {
        return unknownEvent(node, rawType, value);
      }

      return {
        type: "observation",
        node,
        content,
        ...(tool === undefined ? {} : { tool }),
      };
    }
    case "plan": {
      const steps = asStringArray(value.steps);
      const content = asString(value.content);

      if (!node || steps === undefined) {
        return unknownEvent(node, rawType, value);
      }

      return {
        type: "plan",
        node,
        steps,
        ...(content === undefined ? {} : { content }),
      };
    }
    case "route": {
      const route = asString(value.route);
      const reason = asString(value.reason);
      const source = asString(value.source);

      if (!node || route === undefined || reason === undefined) {
        return unknownEvent(node, rawType, value);
      }

      return {
        type: "route",
        node,
        route,
        reason,
        ...(source === undefined ? {} : { source }),
      };
    }
    case "fallback": {
      const from = asString(value.from);
      const to = asString(value.to);

      if (!node || from === undefined || to === undefined) {
        return unknownEvent(node, rawType, value);
      }

      return { type: "fallback", node, from, to };
    }
    default:
      return unknownEvent(node, rawType, value);
  }
}

export function parseTraceEvents(value: unknown): TraceEvent[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.map(parseTraceEvent);
}

function field(label: string, value: string): TraceField {
  return { label, value };
}

export function formatTraceEvent(event: TraceEvent): TraceEventView {
  switch (event.type) {
    case "thought":
      return {
        typeLabel: TYPE_LABELS.thought,
        node: event.node,
        fields: [field("Raciocínio", event.content)],
      };
    case "action":
      return {
        typeLabel: TYPE_LABELS.action,
        node: event.node,
        fields: [
          field("Ferramenta", event.tool),
          field("Argumentos", safeStringify(event.args)),
          ...(event.content === undefined
            ? []
            : [field("Conteúdo", event.content)]),
        ],
      };
    case "observation":
      return {
        typeLabel: TYPE_LABELS.observation,
        node: event.node,
        fields: [
          field("Observação", event.content),
          ...(event.tool === undefined ? [] : [field("Ferramenta", event.tool)]),
        ],
      };
    case "plan":
      return {
        typeLabel: TYPE_LABELS.plan,
        node: event.node,
        fields: [
          field(
            "Passos",
            event.steps.map((step, index) => `${index + 1}. ${step}`).join("\n"),
          ),
          ...(event.content === undefined
            ? []
            : [field("Conteúdo", event.content)]),
        ],
      };
    case "critique":
      return {
        typeLabel: TYPE_LABELS.critique,
        node: event.node,
        fields: [field("Crítica", event.content)],
      };
    case "route":
      return {
        typeLabel: TYPE_LABELS.route,
        node: event.node,
        fields: [
          field("Rota", event.route),
          field("Motivo", event.reason),
          ...(event.source === undefined
            ? []
            : [field("Origem", event.source)]),
        ],
      };
    case "fallback":
      return {
        typeLabel: TYPE_LABELS.fallback,
        node: event.node,
        fields: [field("De", event.from), field("Para", event.to)],
      };
    case "answer":
      return {
        typeLabel: TYPE_LABELS.answer,
        node: event.node,
        fields: [field("Resposta", event.content)],
      };
    case "unknown": {
      const fields = Object.entries(event.fields)
        .filter(([key]) => key !== "type" && key !== "node")
        .map(([key, value]) => field(key, safeStringify(value)));

      return {
        typeLabel: "Evento não reconhecido",
        node: event.node,
        fields: [field("Tipo", event.rawType), ...fields],
      };
    }
  }
}
