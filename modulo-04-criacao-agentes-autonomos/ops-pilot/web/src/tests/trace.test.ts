import { describe, expect, test } from "vitest";
import {
  formatTraceEvent,
  parseTraceEvent,
  parseTraceEvents,
  safeStringify,
  type TraceEvent,
} from "../lib/trace.js";

const allTypes: TraceEvent[] = [
  { type: "thought", node: "react", content: "Vou listar os alertas." },
  {
    type: "action",
    node: "react",
    tool: "list_alerts",
    args: { status: "open" },
  },
  {
    type: "observation",
    node: "react",
    tool: "list_alerts",
    content: "[]",
  },
  {
    type: "plan",
    node: "planExecute",
    steps: ["investigar", "resolver"],
    content: "Plano inicial",
  },
  { type: "critique", node: "reflect", content: "Resposta sustentada." },
  {
    type: "route",
    node: "router",
    route: "react",
    reason: "pergunta simples",
    source: "heuristica",
  },
  { type: "fallback", node: "router", from: "modelo-a", to: "modelo-b" },
  { type: "answer", node: "resposta", content: "Feito." },
];

describe("parseTraceEvents", () => {
  test("interpreta todos os tipos conhecidos preservando a ordem", () => {
    const parsed = parseTraceEvents(allTypes);

    expect(parsed).toEqual(allTypes);
    expect(parsed.map((event) => event.type)).toEqual([
      "thought",
      "action",
      "observation",
      "plan",
      "critique",
      "route",
      "fallback",
      "answer",
    ]);
  });

  test("preserva tipo desconhecido como evento genérico", () => {
    const parsed = parseTraceEvents([
      {
        type: "metric",
        node: "router",
        value: 42,
        nested: { ok: true },
      },
      { type: "answer", node: "resposta", content: "ok" },
    ]);

    expect(parsed[0]).toEqual({
      type: "unknown",
      node: "router",
      rawType: "metric",
      fields: {
        type: "metric",
        node: "router",
        value: 42,
        nested: { ok: true },
      },
    });
    expect(parsed[1].type).toBe("answer");
  });

  test("evento sem node ou com campo obrigatório inválido vira genérico", () => {
    const parsed = parseTraceEvents([
      { type: "thought", content: "sem nó" },
      { type: "action", node: "react", tool: "x" },
      { type: "plan", node: "plan", steps: "não é lista" },
      { type: "fallback", node: "router", from: "a" },
      "texto solto",
      null,
    ]);

    for (const event of parsed) {
      expect(event.type).toBe("unknown");
    }

    expect(parsed[0].type === "unknown" && parsed[0].node).toBe("");
    expect(parsed[1].type === "unknown" && parsed[1].rawType).toBe("action");
  });

  test("valor não-array resulta em trace vazio", () => {
    expect(parseTraceEvents(undefined)).toEqual([]);
    expect(parseTraceEvents({})).toEqual([]);
  });

  test("parseTraceEvent expõe campos opcionais quando presentes", () => {
    expect(
      parseTraceEvent({
        type: "action",
        node: "react",
        tool: "x",
        args: { a: 1 },
        content: "chamando",
      }),
    ).toEqual({
      type: "action",
      node: "react",
      tool: "x",
      args: { a: 1 },
      content: "chamando",
    });

    expect(
      parseTraceEvent({
        type: "route",
        node: "r",
        route: "react",
        reason: "simples",
      }),
    ).toEqual({
      type: "route",
      node: "r",
      route: "react",
      reason: "simples",
    });
  });
});

describe("formatTraceEvent", () => {
  test("formata campos por tipo de evento", () => {
    const labels = allTypes.map((event) => {
      const view = formatTraceEvent(event);
      return [view.typeLabel, view.node, view.fields.map((f) => f.label)];
    });

    expect(labels).toEqual([
      ["Pensamento", "react", ["Raciocínio"]],
      ["Ação", "react", ["Ferramenta", "Argumentos"]],
      ["Observação", "react", ["Observação", "Ferramenta"]],
      ["Plano", "planExecute", ["Passos", "Conteúdo"]],
      ["Crítica", "reflect", ["Crítica"]],
      ["Rota", "router", ["Rota", "Motivo", "Origem"]],
      ["Fallback", "router", ["De", "Para"]],
      ["Resposta", "resposta", ["Resposta"]],
    ]);
  });

  test("formata argumentos e passos como texto legível", () => {
    const action = formatTraceEvent(allTypes[1]);
    expect(action.fields[1].value).toBe('{"status":"open"}');

    const plan = formatTraceEvent(allTypes[3]);
    expect(plan.fields[0].value).toBe("1. investigar\n2. resolver");
  });

  test("formata evento desconhecido com tipo bruto e campos textuais", () => {
    const view = formatTraceEvent({
      type: "unknown",
      node: "router",
      rawType: "metric",
      fields: {
        type: "metric",
        node: "router",
        value: 42,
        nested: { ok: true },
      },
    });

    expect(view.typeLabel).toBe("Evento não reconhecido");
    expect(view.node).toBe("router");
    expect(view.fields).toEqual([
      { label: "Tipo", value: "metric" },
      { label: "value", value: "42" },
      { label: "nested", value: '{"ok":true}' },
    ]);
  });

  test("mantém HTML e script como texto literal", () => {
    const html = '<script>alert("x")</script><img src=x onerror=alert(1)>';
    const view = formatTraceEvent({
      type: "answer",
      node: "resposta",
      content: html,
    });

    expect(view.fields[0].value).toBe(html);
  });

  test("safeStringify não lança com estrutura circular", () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;

    expect(safeStringify(circular)).toBe("[valor não serializável]");
    expect(safeStringify("texto")).toBe("texto");
    expect(safeStringify(undefined)).toBe("undefined");
  });
});
