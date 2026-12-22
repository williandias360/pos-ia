import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, test, vi } from "vitest";
import MessageItem from "../components/MessageItem.vue";
import type {
  AssistantChatItem,
  UserChatItem,
} from "../lib/chat-state.js";
import {
  approvalDecisionFixture,
  chatPendingFixture,
  chatSuccessFixture,
  jsonResponse,
} from "./helpers/fakes.js";
import {
  findButton,
  flushUi,
  mountApp,
  sendMessage,
} from "./helpers/mount-app.js";

afterEach(() => {
  document.body.innerHTML = "";
  localStorage.clear();
  vi.unstubAllGlobals();
});

const markdownAnswer = [
  "## Resumo do incidente",
  "",
  "**Status**: aberto",
  "",
  "- item um",
  "- item dois",
].join("\n");

function assistantItem(content: string): AssistantChatItem {
  return {
    role: "assistant",
    id: "assistant-1",
    content,
    requestId: "req-1",
    trace: [],
    traceOpen: false,
  };
}

function userItem(content: string): UserChatItem {
  return {
    role: "user",
    id: "user-1",
    content,
  };
}

describe("US1 — Markdown nas respostas da API", () => {
  test("MessageItem renderiza Markdown do assistente dentro de .markdown-content", () => {
    const item = assistantItem(markdownAnswer);
    const wrapper = mount(MessageItem, { props: { item } });

    expect(wrapper.get("article").attributes("aria-label")).toBe(
      "Resposta do copiloto",
    );
    expect(wrapper.find(".markdown-content").exists()).toBe(true);
    expect(wrapper.get(".markdown-content strong").text()).toBe("Status");
    expect(
      wrapper
        .findAll(".markdown-content li")
        .map((element) => element.text()),
    ).toEqual(["item um", "item dois"]);
    expect(wrapper.get(".message__actions button").text()).toBe(
      "Ver raciocínio",
    );
    expect(wrapper.text()).not.toContain("**Status**");
    expect(item.content).toBe(markdownAnswer);
  });

  test("mensagem do operador permanece em texto puro com sintaxe literal", () => {
    const content = "# título\n\n**negrito**";
    const wrapper = mount(MessageItem, {
      props: { item: userItem(content) },
    });

    expect(wrapper.get(".message__content").text()).toBe(content);
    expect(wrapper.find(".markdown-content").exists()).toBe(false);
    expect(wrapper.find("strong").exists()).toBe(false);
    expect(wrapper.find("h1").exists()).toBe(false);
    expect(wrapper.find("h2").exists()).toBe(false);
    expect(wrapper.find("h3").exists()).toBe(false);
  });

  test("resposta direta do chat renderiza Markdown e mantém a mensagem do operador literal", async () => {
    const { wrapper } = await mountApp(() =>
      jsonResponse({ ...chatSuccessFixture, answer: markdownAnswer }),
    );

    await sendMessage(wrapper, "**listar** incidentes");
    await flushUi();

    expect(wrapper.get(".message--user .message__content").text()).toBe(
      "**listar** incidentes",
    );
    expect(wrapper.find(".message--user strong").exists()).toBe(false);

    const assistant = wrapper.get(".message--assistant");
    expect(assistant.find(".markdown-content").exists()).toBe(true);
    expect(assistant.get(".markdown-content strong").text()).toBe("Status");
    expect(assistant.findAll(".markdown-content li")).toHaveLength(2);
    expect(assistant.text()).not.toContain("**Status**");
  });

  test("resposta final após aprovação também é renderizada como Markdown", async () => {
    const approvalAnswer = [
      "## Ação concluída",
      "",
      "O **incidente** foi resolvido.",
      "",
      "[Relatório](https://exemplo.com/relatorio)",
    ].join("\n");

    const { wrapper } = await mountApp((url) => {
      if (url.endsWith("/chat")) {
        return jsonResponse(chatPendingFixture, 202);
      }

      if (url.includes("/approvals/")) {
        return jsonResponse({
          ...approvalDecisionFixture,
          answer: approvalAnswer,
        });
      }

      throw new Error(`URL inesperada: ${url}`);
    });

    await sendMessage(wrapper, "resolva inc-123");
    await flushUi();
    await findButton(wrapper, "Aprovar").trigger("click");
    await flushUi();

    const assistantMessages = wrapper.findAll(".message--assistant");
    expect(assistantMessages).toHaveLength(1);
    const assistant = assistantMessages[0];
    expect(assistant.find(".markdown-content").exists()).toBe(true);
    expect(assistant.get(".markdown-content strong").text()).toBe("incidente");
    expect(assistant.get(".markdown-content a").attributes("href")).toBe(
      "https://exemplo.com/relatorio",
    );
    expect(assistant.text()).not.toContain("**incidente**");
  });

  test("resposta vazia ou só espaços não gera erro nem placeholder", () => {
    const wrapper = mount(MessageItem, {
      props: { item: assistantItem("   \n\t  ") },
    });

    expect(wrapper.find(".markdown-content").exists()).toBe(false);
    expect(wrapper.find(".error-message").exists()).toBe(false);
    expect(wrapper.text()).not.toContain("undefined");
    expect(wrapper.get(".message__actions button").text()).toBe(
      "Ver raciocínio",
    );
  });
});

describe("US2 — conteúdo não confiável na war room", () => {
  test("HTML, scripts, eventos e links perigosos permanecem inertes no DOM", () => {
    const payload = [
      "<script>window.__xss = 1</script>",
      '<img src="https://exemplo.com/tracker.png" onerror="window.__xss = 2">',
      "[perigoso](javascript:alert(1))",
      "[dados](data:text/html,alert(1))",
      "[seguro](https://exemplo.com/runbook)",
    ].join("\n\n");

    const wrapper = mount(MessageItem, {
      props: { item: assistantItem(payload) },
    });

    expect(wrapper.find("script").exists()).toBe(false);
    expect(wrapper.find("img").exists()).toBe(false);
    expect(wrapper.find("[src]").exists()).toBe(false);
    expect(wrapper.find('a[href^="javascript:"]').exists()).toBe(false);

    const anchors = wrapper.findAll(".markdown-content a");
    expect(anchors).toHaveLength(1);
    expect(anchors[0].attributes("href")).toBe(
      "https://exemplo.com/runbook",
    );
    expect(anchors[0].attributes("target")).toBe("_blank");
    expect(anchors[0].attributes("rel")).toBe("noopener noreferrer");

    const elements = [
      wrapper.element,
      ...Array.from(wrapper.element.querySelectorAll("*")),
    ];
    for (const element of elements) {
      for (const attributeName of element.getAttributeNames()) {
        expect(attributeName.startsWith("on")).toBe(false);
        expect(attributeName).not.toBe("style");
      }
    }

    expect(wrapper.text()).toContain("perigoso");
    expect(wrapper.text()).toContain("seguro");
    expect(
      (window as unknown as { __xss?: unknown }).__xss,
    ).toBeUndefined();
  });

  test("imagem remota vira referência textual sem img nem src", () => {
    const wrapper = mount(MessageItem, {
      props: {
        item: assistantItem(
          "![Gráfico de erro](https://exemplo.com/tracker.png)",
        ),
      },
    });

    expect(wrapper.find("img").exists()).toBe(false);
    expect(wrapper.find("[src]").exists()).toBe(false);
    expect(wrapper.text()).toContain("Gráfico de erro");
    expect(wrapper.text()).toContain("https://exemplo.com/tracker.png");
  });
});
