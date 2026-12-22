import { afterEach, describe, expect, test, vi } from "vitest";
import { API_URL_STORAGE_KEY } from "../lib/api-url.js";
import { chatSuccessFixture, jsonResponse } from "./helpers/fakes.js";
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

const DEFAULT_URL = "http://localhost:3000";

describe("US5 — engrenagem e URL da API", () => {
  test("engrenagem abre diálogo acessível, foca o campo e devolve foco ao fechar", async () => {
    const { wrapper } = await mountApp(() =>
      jsonResponse(chatSuccessFixture),
    );
    const gear = wrapper.get('button[aria-label="Configurar URL da API"]');

    expect(gear.attributes("aria-haspopup")).toBe("dialog");
    expect(gear.attributes("aria-expanded")).toBe("false");

    (gear.element as HTMLElement).focus();
    await gear.trigger("click");
    await flushUi();

    const dialog = wrapper.get('[role="dialog"]');
    expect(dialog.attributes("aria-modal")).toBe("true");
    expect(dialog.attributes("aria-labelledby")).toBe("settings-title");
    expect(wrapper.get("#settings-title").text()).toBe(
      "Configurações da API",
    );
    expect(gear.attributes("aria-expanded")).toBe("true");

    const input = wrapper.get("#api-url");
    expect((input.element as HTMLInputElement).value).toBe(DEFAULT_URL);
    expect(document.activeElement).toBe(input.element);

    await input.setValue("https://outra.example.com");
    await findButton(wrapper, "Cancelar").trigger("click");
    await flushUi();

    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
    expect(localStorage.getItem(API_URL_STORAGE_KEY)).toBeNull();
    expect(gear.attributes("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(gear.element);

    await gear.trigger("click");
    await flushUi();
    expect(
      (wrapper.get("#api-url").element as HTMLInputElement).value,
    ).toBe(DEFAULT_URL);

    await wrapper.get('[role="dialog"]').trigger("keydown", { key: "Escape" });
    await flushUi();

    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
    expect(document.activeElement).toBe(gear.element);
  });

  test("salvar URL válida normaliza, persiste, aplica sem reload e sobrevive a remontagem", async () => {
    const { wrapper, stub } = await mountApp(() =>
      jsonResponse(chatSuccessFixture),
    );

    await wrapper.get('button[aria-label="Configurar URL da API"]').trigger("click");
    await flushUi();
    await wrapper.get("#api-url").setValue(" https://api.exemplo.com/v1/// ");
    await wrapper.get('[role="dialog"] form').trigger("submit");
    await flushUi();

    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
    expect(localStorage.getItem(API_URL_STORAGE_KEY)).toBe(
      "https://api.exemplo.com/v1",
    );

    await sendMessage(wrapper, "oi");
    await flushUi();

    expect(stub.calls[0].url).toBe(
      "https://api.exemplo.com/v1/chat",
    );

    wrapper.unmount();
    document.body.innerHTML = "";

    const remounted = await mountApp(
      () => jsonResponse(chatSuccessFixture),
      { preserveStorage: true },
    );

    await remounted.wrapper
      .get('button[aria-label="Configurar URL da API"]')
      .trigger("click");
    await flushUi();
    expect(
      (remounted.wrapper.get("#api-url").element as HTMLInputElement).value,
    ).toBe("https://api.exemplo.com/v1");
    await findButton(remounted.wrapper, "Cancelar").trigger("click");
    await flushUi();

    await sendMessage(remounted.wrapper, "oi");
    await flushUi();
    expect(remounted.stub.calls[0].url).toBe(
      "https://api.exemplo.com/v1/chat",
    );
  });

  test("URL inválida é rejeitada inline sem alterar a URL ativa", async () => {
    const { wrapper, stub } = await mountApp(() =>
      jsonResponse(chatSuccessFixture),
    );

    await wrapper.get('button[aria-label="Configurar URL da API"]').trigger("click");
    await flushUi();

    await wrapper.get("#api-url").setValue("ftp://invalida");
    await wrapper.get('[role="dialog"] form').trigger("submit");
    await flushUi();

    expect(wrapper.find('[role="dialog"]').exists()).toBe(true);
    const input = wrapper.get("#api-url");
    expect(input.attributes("aria-invalid")).toBe("true");
    expect(input.attributes("aria-describedby")).toBe("api-url-error");
    expect(wrapper.get("#api-url-error").text()).toBe(
      "A URL da API deve começar com http:// ou https://.",
    );
    expect(localStorage.getItem(API_URL_STORAGE_KEY)).toBeNull();

    await input.setValue("   ");
    await wrapper.get('[role="dialog"] form').trigger("submit");
    await flushUi();
    expect(wrapper.get("#api-url-error").text()).toBe(
      "Informe a URL da API.",
    );

    await findButton(wrapper, "Cancelar").trigger("click");
    await flushUi();
    await sendMessage(wrapper, "oi");
    await flushUi();

    expect(stub.calls[0].url).toBe(`${DEFAULT_URL}/chat`);
  });

  test("Restaurar padrão aplica e persiste a URL padrão", async () => {
    const { wrapper } = await mountApp(() =>
      jsonResponse(chatSuccessFixture),
    );

    await wrapper.get('button[aria-label="Configurar URL da API"]').trigger("click");
    await flushUi();
    await wrapper.get("#api-url").setValue("https://api.exemplo.com");
    await wrapper.get('[role="dialog"] form').trigger("submit");
    await flushUi();
    expect(localStorage.getItem(API_URL_STORAGE_KEY)).toBe(
      "https://api.exemplo.com",
    );

    await wrapper.get('button[aria-label="Configurar URL da API"]').trigger("click");
    await flushUi();
    await findButton(wrapper, "Restaurar padrão").trigger("click");
    await flushUi();

    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
    expect(localStorage.getItem(API_URL_STORAGE_KEY)).toBe(DEFAULT_URL);

    await wrapper.get('button[aria-label="Configurar URL da API"]').trigger("click");
    await flushUi();
    expect(
      (wrapper.get("#api-url").element as HTMLInputElement).value,
    ).toBe(DEFAULT_URL);
  });

  test("Tab e Shift+Tab prendem o foco dentro do diálogo", async () => {
    const { wrapper } = await mountApp(() =>
      jsonResponse(chatSuccessFixture),
    );

    await wrapper.get('button[aria-label="Configurar URL da API"]').trigger("click");
    await flushUi();

    const dialog = wrapper.get('[role="dialog"]');
    const focusables = dialog.findAll("button, input");
    const first = focusables[0].element as HTMLElement;
    const last = focusables[focusables.length - 1].element as HTMLElement;

    last.focus();
    last.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Tab",
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(document.activeElement).toBe(first);

    first.focus();
    first.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Tab",
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(document.activeElement).toBe(last);
  });
});
