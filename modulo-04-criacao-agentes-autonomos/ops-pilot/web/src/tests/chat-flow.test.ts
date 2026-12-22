import { afterEach, describe, expect, test, vi } from "vitest";
import type { FetchResponseLike } from "../lib/api-client.js";
import { chatPendingFixture, chatSuccessFixture, jsonResponse } from "./helpers/fakes.js";
import {
  findButton,
  flushUi,
  mountApp,
  requestBody,
  sendMessage,
} from "./helpers/mount-app.js";

afterEach(() => {
  document.body.innerHTML = "";
  localStorage.clear();
  vi.unstubAllGlobals();
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe("US1 — chat na war room", () => {
  test("mostra estado vazio, loading e resposta de sucesso preservando layout", async () => {
    const pending = deferred<FetchResponseLike>();
    const { wrapper, stub } = await mountApp(() => pending.promise);

    expect(wrapper.text()).toContain(
      "Envie uma mensagem para conversar com o copiloto do plantão.",
    );

    await sendMessage(wrapper, "  liste os incidentes  ");

    expect(stub.calls).toHaveLength(1);
    expect(stub.calls[0].url).toBe("http://localhost:3000/chat");
    expect(requestBody(stub.calls[0].init)).toEqual({
      message: "liste os incidentes",
    });

    expect(wrapper.get(".chat-panel__messages").attributes("aria-busy")).toBe(
      "true",
    );
    expect(wrapper.text()).toContain("O copiloto está pensando…");
    expect(wrapper.get("#chat-message").attributes("disabled")).toBeDefined();
    expect(findButton(wrapper, "Enviando…").attributes("disabled")).toBeDefined();
    expect(findButton(wrapper, "Nova conversa").attributes("disabled")).toBeDefined();

    await wrapper.get("form.composer").trigger("submit");
    expect(stub.calls).toHaveLength(1);

    pending.resolve(jsonResponse(chatSuccessFixture));
    await flushUi();

    const items = wrapper.findAll(".chat-panel__list > li");
    expect(items).toHaveLength(2);
    expect(items[0].text()).toContain("liste os incidentes");
    expect(items[1].text()).toContain("Existem 2 incidentes abertos.");
    expect(wrapper.find(".status-message").exists()).toBe(false);
    expect(wrapper.get(".chat-panel__messages").attributes("aria-busy")).toBe(
      "false",
    );
    expect(
      (wrapper.get("#chat-message").element as HTMLTextAreaElement).value,
    ).toBe("");
    expect(wrapper.text()).not.toContain(
      "Envie uma mensagem para conversar com o copiloto do plantão.",
    );
  });

  test("reutiliza conversationId no turno seguinte e nova conversa não envia id antigo", async () => {
    const { wrapper, stub } = await mountApp(() =>
      jsonResponse(chatSuccessFixture),
    );

    await sendMessage(wrapper, "primeira");
    await flushUi();
    await sendMessage(wrapper, "segunda");
    await flushUi();

    expect(stub.calls).toHaveLength(2);
    expect(requestBody(stub.calls[0].init)).toEqual({ message: "primeira" });
    expect(requestBody(stub.calls[1].init)).toEqual({
      message: "segunda",
      conversationId: "conv-123",
    });

    await findButton(wrapper, "Nova conversa").trigger("click");
    await flushUi();

    expect(wrapper.findAll(".chat-panel__list > li")).toHaveLength(0);
    expect(wrapper.text()).toContain(
      "Envie uma mensagem para conversar com o copiloto do plantão.",
    );

    await sendMessage(wrapper, "terceira");
    await flushUi();

    const third = requestBody(stub.calls[2].init) as Record<string, unknown>;
    expect(third).toEqual({ message: "terceira" });
    expect("conversationId" in third).toBe(false);
  });

  test("mensagem vazia ou só espaços não gera requisição e indica erro no campo", async () => {
    const { wrapper, stub } = await mountApp(() =>
      jsonResponse(chatSuccessFixture),
    );

    await sendMessage(wrapper, "   ");

    expect(stub.calls).toHaveLength(0);
    const field = wrapper.get("#chat-message");
    expect(field.attributes("aria-invalid")).toBe("true");
    expect(field.attributes("aria-describedby")).toBe("chat-message-error");
    expect(wrapper.get("#chat-message-error").text()).toBe(
      "Digite uma mensagem para enviar.",
    );

    await field.setValue("oi");
    await flushUi();

    expect(wrapper.find("#chat-message-error").exists()).toBe(false);
    expect(field.attributes("aria-invalid")).toBe("false");
  });

  test("erro de rede preserva rascunho e retry reenvia a mesma mensagem", async () => {
    let attempts = 0;
    const { wrapper, stub } = await mountApp(() => {
      attempts += 1;

      if (attempts === 1) {
        throw new Error("Failed to fetch");
      }

      return jsonResponse(chatSuccessFixture);
    });

    await sendMessage(wrapper, "oi");
    await flushUi();

    const alert = wrapper.get(".error-message");
    expect(alert.attributes("role")).toBe("alert");
    expect(alert.text()).toContain("Não foi possível conectar à API");
    expect(alert.text()).not.toContain("Failed to fetch");
    expect(
      (wrapper.get("#chat-message").element as HTMLTextAreaElement).value,
    ).toBe("oi");
    expect(wrapper.findAll(".chat-panel__list > li")).toHaveLength(0);

    await findButton(wrapper, "Tentar novamente").trigger("click");
    await flushUi();

    expect(stub.calls).toHaveLength(2);
    expect(requestBody(stub.calls[1].init)).toEqual({ message: "oi" });
    expect(wrapper.find(".error-message").exists()).toBe(false);
    expect(wrapper.findAll(".chat-panel__list > li")).toHaveLength(2);
    expect(
      (wrapper.get("#chat-message").element as HTMLTextAreaElement).value,
    ).toBe("");
  });

  test("erro HTTP usa mensagem segura do backend e trata 202 malformado", async () => {
    const { wrapper } = await mountApp(() =>
      jsonResponse({ code: "INVALID_BODY", message: "message inválido." }, 400),
    );

    await sendMessage(wrapper, "oi");
    await flushUi();

    expect(wrapper.get(".error-message").text()).toContain(
      "message inválido.",
    );

    const malformed = await mountApp(() =>
      jsonResponse({ approval: { id: "apr-1" } }, 202),
    );

    await sendMessage(malformed.wrapper, "resolva");
    await flushUi();

    expect(malformed.wrapper.get(".error-message").text()).toContain(
      "Resposta inválida da API",
    );
    expect(malformed.wrapper.find(".approval-card").exists()).toBe(false);
    expect(
      (malformed.wrapper.get("#chat-message").element as HTMLTextAreaElement)
        .value,
    ).toBe("resolva");
  });

  test("resposta 202 válida renderiza cartão de aprovação no histórico", async () => {
    const { wrapper } = await mountApp(() =>
      jsonResponse(chatPendingFixture, 202),
    );

    await sendMessage(wrapper, "resolva inc-123");
    await flushUi();

    expect(wrapper.get(".approval-card").text()).toContain(
      "Resolver o incidente inc-123 (severidade alta) no checkout.",
    );
  });
});
