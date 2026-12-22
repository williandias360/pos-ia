import { describe, expect, test } from "vitest";
import {
  API_URL_STORAGE_KEY,
  buildApprovalUrl,
  buildChatUrl,
  DEFAULT_API_URL,
  normalizeApiUrl,
  readStoredApiUrl,
  resolveDefaultApiUrl,
  writeStoredApiUrl,
} from "../lib/api-url.js";
import { InvalidApiUrlError } from "../lib/errors.js";
import {
  createMemoryStorage,
  createThrowingStorage,
  createWriteFailingStorage,
} from "./helpers/fakes.js";

describe("normalizeApiUrl", () => {
  test("normaliza espaços, barras finais e mantém caminho base", () => {
    expect(normalizeApiUrl("  http://localhost:3000/  ")).toBe(
      "http://localhost:3000",
    );
    expect(normalizeApiUrl("https://api.exemplo.com/v1///")).toBe(
      "https://api.exemplo.com/v1",
    );
    expect(normalizeApiUrl("https://api.exemplo.com")).toBe(
      "https://api.exemplo.com",
    );
    expect(normalizeApiUrl("HTTP://LOCALHOST:3000")).toBe(
      "http://localhost:3000",
    );
  });

  test("rejeita vazio, não absoluto, protocolo inválido e credenciais", () => {
    expect(() => normalizeApiUrl("")).toThrow(InvalidApiUrlError);
    expect(() => normalizeApiUrl("   ")).toThrow("Informe a URL da API.");
    expect(() => normalizeApiUrl("localhost:3000")).toThrow(
      "deve começar com http:// ou https://",
    );
    expect(() => normalizeApiUrl("ftp://host")).toThrow(
      "deve começar com http:// ou https://",
    );
    expect(() => normalizeApiUrl("javascript:alert(1)")).toThrow(
      InvalidApiUrlError,
    );
    expect(() => normalizeApiUrl("file:///etc/passwd")).toThrow(
      InvalidApiUrlError,
    );
    expect(() => normalizeApiUrl("http://user:pass@host")).toThrow(
      "não pode conter credenciais",
    );
  });
});

describe("resolveDefaultApiUrl", () => {
  test("usa fallback quando ausente, vazio ou inválido", () => {
    expect(resolveDefaultApiUrl(undefined)).toBe(DEFAULT_API_URL);
    expect(resolveDefaultApiUrl("")).toBe(DEFAULT_API_URL);
    expect(resolveDefaultApiUrl("ftp://x")).toBe(DEFAULT_API_URL);
  });

  test("normaliza valor de ambiente válido", () => {
    expect(resolveDefaultApiUrl(" https://api.exemplo.com/ ")).toBe(
      "https://api.exemplo.com",
    );
  });
});

describe("URLs de chamadas", () => {
  test("monta /chat e /approvals/:id codificando o identificador", () => {
    expect(buildChatUrl("http://localhost:3000")).toBe(
      "http://localhost:3000/chat",
    );
    expect(buildApprovalUrl("https://api/v1", "apr-9")).toBe(
      "https://api/v1/approvals/apr-9",
    );
    expect(buildApprovalUrl("http://host", "a/b c")).toBe(
      "http://host/approvals/a%2Fb%20c",
    );
  });
});

describe("storage da URL da API", () => {
  test("lê e grava na chave esperada", () => {
    const storage = createMemoryStorage();

    expect(writeStoredApiUrl(storage, "http://localhost:4000")).toBe(true);
    expect(storage.values.get(API_URL_STORAGE_KEY)).toBe(
      "http://localhost:4000",
    );
    expect(readStoredApiUrl(storage)).toBe("http://localhost:4000");
  });

  test("ignora valor armazenado inválido ou storage indisponível", () => {
    const storage = createMemoryStorage({
      [API_URL_STORAGE_KEY]: "javascript:alert(1)",
    });

    expect(readStoredApiUrl(storage)).toBeNull();
    expect(readStoredApiUrl(createThrowingStorage())).toBeNull();
    expect(readStoredApiUrl(null)).toBeNull();
    expect(writeStoredApiUrl(null, "http://localhost:3000")).toBe(false);
  });

  test("propaga falha de escrita como falso sem lançar", () => {
    const storage = createWriteFailingStorage();

    expect(writeStoredApiUrl(storage, "http://localhost:3000")).toBe(false);
  });
});
