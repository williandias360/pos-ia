import { afterEach, describe, expect, test, vi } from "vitest";
import type { FetchLike, FetchResponseLike } from "../lib/api-client.js";
import {
  approvalDecisionFixture,
  chatPendingFixture,
  emptyResponse,
  jsonResponse,
} from "./helpers/fakes.js";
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

type Handler = (
  url: string,
  init?: RequestInit,
) => FetchResponseLike | Promise<FetchResponseLike>;

function routeClient(chat: Handler, approval: Handler): FetchLike {
  return async (url, init) => {
    if (url.endsWith("/chat")) {
      return chat(url, init);
    }

    if (url.includes("/approvals/")) {
      return approval(url, init);
    }

    throw new Error(`URL inesperada: ${url}`);
  };
}

describe("US3 — cartão de aprovação (202)", () => {
  test("Aprovar envia decisão única, desabilita botões e mostra resultado com trace", async () => {
    const approvalPending = deferred<FetchResponseLike>();
    const { wrapper, stub } = await mountApp(
      routeClient(
        () => jsonResponse(chatPendingFixture, 202),
        () => approvalPending.promise,
      ),
    );

    await sendMessage(wrapper, "resolva inc-123");
    await flushUi();

    const card = wrapper.get(".approval-card");
    expect(card.text()).toContain(
      "Resolver o incidente inc-123 (severidade alta) no checkout.",
    );
    expect(card.text()).toContain("Ação aguardando aprovação");
    expect(card.findAll(".approval-card__actions button")).toHaveLength(2);

    await findButton(wrapper, "Aprovar").trigger("click");
    await flushUi();

    expect(stub.calls).toHaveLength(2);
    expect(stub.calls[1].url).toBe(
      "http://localhost:3000/approvals/apr-9",
    );
    expect(stub.calls[1].init?.method).toBe("POST");
    expect(requestBody(stub.calls[1].init)).toEqual({ decision: "approve" });

    expect(findButton(wrapper, "Aprovar").attributes("disabled")).toBeDefined();
    expect(findButton(wrapper, "Negar").attributes("disabled")).toBeDefined();
    expect(wrapper.text()).toContain("Enviando…");

    await findButton(wrapper, "Aprovar").trigger("click");
    await findButton(wrapper, "Negar").trigger("click");
    await flushUi();
    expect(stub.calls).toHaveLength(2);

    approvalPending.resolve(jsonResponse(approvalDecisionFixture));
    await flushUi();

    expect(wrapper.get(".approval-card").text()).toContain("Aprovado");
    expect(wrapper.get(".approval-card").text()).not.toContain("Enviando…");
    expect(
      wrapper
        .findAll(".approval-card button")
        .map((button) => button.text().trim()),
    ).not.toContain("Aprovar");
    expect(
      wrapper
        .findAll(".approval-card button")
        .map((button) => button.text().trim()),
    ).not.toContain("Negar");

    const assistantMessages = wrapper.findAll(".message--assistant");
    expect(assistantMessages).toHaveLength(1);
    expect(assistantMessages[0].text()).toContain(
      "Incidente inc-123 resolvido.",
    );
    expect(assistantMessages[0].find("button").text()).toBe("Ver raciocínio");
  });

  test("Negar envia deny e mostra estado final Negado sem resposta extra", async () => {
    const { wrapper, stub } = await mountApp(
      routeClient(
        () => jsonResponse(chatPendingFixture, 202),
        () => emptyResponse(204),
      ),
    );

    await sendMessage(wrapper, "resolva inc-123");
    await flushUi();
    await findButton(wrapper, "Negar").trigger("click");
    await flushUi();

    expect(requestBody(stub.calls[1].init)).toEqual({ decision: "deny" });
    expect(wrapper.get(".approval-card").text()).toContain("Negado");
    expect(wrapper.findAll(".message--assistant")).toHaveLength(0);
  });

  test("falha mostra erro claro e Tentar novamente reenvia a mesma decisão", async () => {
    let approvalCalls = 0;
    const { wrapper, stub } = await mountApp(
      routeClient(
        () => jsonResponse(chatPendingFixture, 202),
        () => {
          approvalCalls += 1;

          if (approvalCalls === 1) {
            return jsonResponse({ code: "INTERNAL_ERROR", message: "" }, 500);
          }

          return emptyResponse(204);
        },
      ),
    );

    await sendMessage(wrapper, "resolva inc-123");
    await flushUi();
    await findButton(wrapper, "Negar").trigger("click");
    await flushUi();

    const alert = wrapper.get(".approval-card .error-message");
    expect(alert.attributes("role")).toBe("alert");
    expect(alert.text()).toContain(
      "Não foi possível registrar a decisão. Tente novamente.",
    );
    expect(wrapper.get(".approval-card").text()).not.toContain("Negado");
    expect(findButton(wrapper, "Tentar novamente")).toBeDefined();

    const approvalRequestsBefore = stub.calls.filter((call) =>
      call.url.includes("/approvals/"),
    ).length;
    expect(approvalRequestsBefore).toBe(1);

    await findButton(wrapper, "Tentar novamente").trigger("click");
    await flushUi();

    const approvalRequests = stub.calls.filter((call) =>
      call.url.includes("/approvals/"),
    );
    expect(approvalRequests).toHaveLength(2);
    expect(requestBody(approvalRequests[0].init)).toEqual({ decision: "deny" });
    expect(requestBody(approvalRequests[1].init)).toEqual({ decision: "deny" });
    expect(wrapper.get(".approval-card").text()).toContain("Negado");
  });

  test("404/409 de aprovação já resolvida vira erro sem marcar como concluída", async () => {
    const { wrapper } = await mountApp(
      routeClient(
        () => jsonResponse(chatPendingFixture, 202),
        () => jsonResponse({ code: "APPROVAL_NOT_PENDING" }, 409),
      ),
    );

    await sendMessage(wrapper, "resolva inc-123");
    await flushUi();
    await findButton(wrapper, "Aprovar").trigger("click");
    await flushUi();

    const card = wrapper.get(".approval-card");
    expect(card.text()).toContain("Esta aprovação não está mais pendente.");
    expect(card.text()).not.toContain("Aprovado");
    expect(card.text()).toContain("Tentar novamente");
  });

  test("202 malformado vira erro tratado sem cartão acionável", async () => {
    const { wrapper, stub } = await mountApp(() =>
      jsonResponse(
        { requestId: "req-x", approval: { id: "apr-1", description: " " } },
        202,
      ),
    );

    await sendMessage(wrapper, "resolva inc-123");
    await flushUi();

    expect(wrapper.find(".approval-card").exists()).toBe(false);
    expect(wrapper.get(".error-message").text()).toContain(
      "Resposta inválida da API",
    );
    expect(
      (wrapper.get("#chat-message").element as HTMLTextAreaElement).value,
    ).toBe("resolva inc-123");
    expect(stub.calls).toHaveLength(1);
  });

  test("trace opcional do 202 pode ser aberto no cartão", async () => {
    const { wrapper } = await mountApp(
      routeClient(
        () => jsonResponse(chatPendingFixture, 202),
        () => emptyResponse(204),
      ),
    );

    await sendMessage(wrapper, "resolva inc-123");
    await flushUi();

    const card = wrapper.get(".approval-card");
    const traceButton = card
      .findAll("button")
      .find((button) => button.text().trim() === "Ver raciocínio");

    expect(traceButton).toBeDefined();
    expect(traceButton?.attributes("aria-expanded")).toBe("false");

    await traceButton?.trigger("click");
    await flushUi();

    expect(card.find(".trace-panel").exists()).toBe(true);
    expect(card.text()).toContain("resolve_incident");
    expect(card.text()).toContain("inc-123");
  });
});
