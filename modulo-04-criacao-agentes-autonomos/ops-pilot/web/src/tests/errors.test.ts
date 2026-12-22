import { describe, expect, test } from "vitest";
import {
  ApiError,
  InvalidApiUrlError,
  MalformedResponseError,
  NetworkError,
  safePayloadMessage,
  statusMessage,
  toErrorMessage,
  toUiError,
  UiError,
} from "../lib/errors.js";

describe("errors", () => {
  test("toUiError prefere mensagem segura do payload", () => {
    const error = toUiError(400, {
      code: "INVALID_BODY",
      message: "message não pode ser vazio.",
    });

    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(400);
    expect(error.message).toBe("message não pode ser vazio.");
    expect(error.payload?.code).toBe("INVALID_BODY");
  });

  test("toUiError ignora mensagem vazia ou ausente e usa status", () => {
    expect(toUiError(404, { message: "   " }).message).toBe(
      "A conversa não foi encontrada. Inicie uma nova conversa.",
    );
    expect(toUiError(504, null).message).toBe(
      "O copiloto demorou demais para responder. Tente novamente.",
    );
    expect(toUiError(503, null).message).toBe(
      "O modelo está indisponível no momento. Tente novamente.",
    );
    expect(toUiError(500, null).message).toBe(
      "Ocorreu um erro interno. Tente novamente.",
    );
  });

  test("toUiError usa mensagens específicas de aprovação para 404/409", () => {
    expect(
      toUiError(404, null, "approval").message,
    ).toBe("Esta aprovação não está mais pendente.");
    expect(
      toUiError(409, null, "approval").message,
    ).toBe("Esta aprovação não está mais pendente.");
    expect(toUiError(500, null, "approval").message).toBe(
      "Não foi possível registrar a decisão. Tente novamente.",
    );
  });

  test("safePayloadMessage valida presença de string não vazia", () => {
    expect(safePayloadMessage(null)).toBeNull();
    expect(safePayloadMessage({ message: "  " })).toBeNull();
    expect(safePayloadMessage({ message: "Erro legível" })).toBe("Erro legível");
  });

  test("statusMessage traduz códigos desconhecidos", () => {
    expect(statusMessage(418)).toBe(
      "Não foi possível concluir a solicitação. Tente novamente.",
    );
    expect(statusMessage(418, "approval")).toBe(
      "Não foi possível registrar a decisão. Tente novamente.",
    );
  });

  test("erros de domínio têm mensagens amigáveis", () => {
    expect(new NetworkError().message).toBe(
      "Não foi possível conectar à API. Verifique a URL configurada e tente novamente.",
    );
    expect(new MalformedResponseError().message).toBe(
      "Resposta inválida da API. Tente novamente.",
    );
    expect(new InvalidApiUrlError("URL inválida.").code).toBe("invalid_api_url");
    expect(new ApiError(500, "falhou", null)).toBeInstanceOf(UiError);
  });

  test("toErrorMessage nunca expõe detalhes de erro inesperado", () => {
    expect(toErrorMessage(new NetworkError())).toContain(
      "Não foi possível conectar",
    );
    expect(toErrorMessage(new Error("segredo interno"))).toBe(
      "Ocorreu um erro inesperado. Tente novamente.",
    );
    expect(toErrorMessage("stack trace secreto")).toBe(
      "Ocorreu um erro inesperado. Tente novamente.",
    );
  });
});
