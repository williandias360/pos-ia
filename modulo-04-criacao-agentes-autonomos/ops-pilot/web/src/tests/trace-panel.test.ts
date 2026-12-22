import { mount } from "@vue/test-utils";
import { defineComponent, nextTick, ref, type PropType } from "vue";
import { describe, expect, test } from "vitest";
import MessageItem from "../components/MessageItem.vue";
import type { AssistantChatItem } from "../lib/chat-state.js";
import type { TraceEvent } from "../lib/trace.js";

const htmlPayload = '<script>alert("x")</script><img src=x onerror=alert(1)>';

const fullTrace: TraceEvent[] = [
  { type: "thought", node: "react", content: "Vou listar os alertas." },
  {
    type: "action",
    node: "react",
    tool: "list_alerts",
    args: { status: "open" },
    content: "chamando ferramenta",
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
  { type: "answer", node: "resposta", content: htmlPayload },
  {
    type: "unknown",
    node: "router",
    rawType: "metric",
    fields: { type: "metric", node: "router", value: 42 },
  },
];

const Harness = defineComponent({
  components: { MessageItem },
  props: {
    initial: {
      type: Object as PropType<AssistantChatItem>,
      required: true,
    },
  },
  setup(props) {
    const item = ref<AssistantChatItem>({ ...props.initial });

    function toggle(): void {
      item.value = { ...item.value, traceOpen: !item.value.traceOpen };
    }

    return { item, toggle };
  },
  template: `<MessageItem :item="item" @toggle-trace="toggle" />`,
});

function assistantItem(trace: TraceEvent[]): AssistantChatItem {
  return {
    role: "assistant",
    id: "assistant-1",
    content: "Existem 2 incidentes abertos.",
    requestId: "req-1",
    trace,
    traceOpen: false,
  };
}

describe("US2 — Ver raciocínio e trace tipado", () => {
  test("abre e recolhe o trace em ordem com todos os tipos e fallback seguro", async () => {
    const wrapper = mount(Harness, {
      props: { initial: assistantItem(fullTrace) },
    });
    const button = wrapper.get(".message__actions button");

    expect(button.text()).toBe("Ver raciocínio");
    expect(button.attributes("aria-expanded")).toBe("false");
    expect(button.attributes("aria-controls")).toBe("trace-assistant-1");
    expect(wrapper.find(".trace-panel").exists()).toBe(false);

    await button.trigger("click");
    await nextTick();

    expect(button.text()).toBe("Ocultar raciocínio");
    expect(button.attributes("aria-expanded")).toBe("true");
    expect(wrapper.find("#trace-assistant-1").exists()).toBe(true);

    const events = wrapper.findAll(".trace-event");
    expect(events).toHaveLength(fullTrace.length);
    expect(
      events.map((event) => event.get(".trace-event__type").text()),
    ).toEqual([
      "Pensamento",
      "Ação",
      "Observação",
      "Plano",
      "Crítica",
      "Rota",
      "Fallback",
      "Resposta",
      "Evento não reconhecido",
    ]);

    const action = events[1];
    expect(action.text()).toContain("Ferramenta");
    expect(action.text()).toContain("list_alerts");
    expect(action.text()).toContain('{"status":"open"}');
    expect(action.text()).toContain("chamando ferramenta");

    expect(events[2].text()).toContain("Observação");
    expect(events[3].text()).toContain("1. investigar");
    expect(events[3].text()).toContain("2. resolver");
    expect(events[5].text()).toContain("pergunta simples");
    expect(events[5].text()).toContain("heuristica");
    expect(events[6].text()).toContain("modelo-a");
    expect(events[6].text()).toContain("modelo-b");
    expect(events[8].text()).toContain("metric");
    expect(events[8].text()).toContain("42");
    expect(events[8].get(".trace-event__node").text()).toContain("router");

    expect(wrapper.text()).toContain(htmlPayload);
    expect(wrapper.find("script").exists()).toBe(false);
    expect(wrapper.find("img").exists()).toBe(false);
    expect(wrapper.html()).toContain("&lt;script&gt;");

    await button.trigger("keydown.enter");
    await nextTick();

    expect(button.attributes("aria-expanded")).toBe("false");
    expect(wrapper.find(".trace-panel").exists()).toBe(false);
    expect(wrapper.text()).toContain("Existem 2 incidentes abertos.");
  });

  test("teclado (Space) abre o trace e botão continua operável", async () => {
    const wrapper = mount(Harness, {
      props: { initial: assistantItem([fullTrace[0]]) },
    });
    const button = wrapper.get(".message__actions button");

    await button.trigger("keydown.space");
    await nextTick();

    expect(button.attributes("aria-expanded")).toBe("true");
    expect(wrapper.findAll(".trace-event")).toHaveLength(1);
  });

  test("trace vazio exibe estado vazio explicativo", async () => {
    const wrapper = mount(Harness, {
      props: { initial: assistantItem([]) },
    });

    await wrapper.get(".message__actions button").trigger("click");
    await nextTick();

    const panel = wrapper.get(".trace-panel");
    expect(panel.text()).toContain(
      "Nenhum evento de raciocínio registrado para esta resposta.",
    );
    expect(panel.find("ol").exists()).toBe(false);
  });
});
