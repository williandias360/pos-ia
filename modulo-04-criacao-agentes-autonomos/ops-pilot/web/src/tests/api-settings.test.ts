import { describe, expect, test } from "vitest";
import { useApiSettings } from "../composables/useApiSettings.js";
import { API_URL_STORAGE_KEY } from "../lib/api-url.js";
import {
  createMemoryStorage,
  createThrowingStorage,
  createWriteFailingStorage,
} from "./helpers/fakes.js";

const DEFAULT_URL = "http://localhost:3000";

describe("useApiSettings", () => {
  test("usa URL padrão e valor persistido válido", () => {
    const empty = useApiSettings({
      storage: createMemoryStorage(),
      defaultApiUrl: DEFAULT_URL,
    });
    expect(empty.apiUrl.value).toBe(DEFAULT_URL);
    expect(empty.defaultApiUrl).toBe(DEFAULT_URL);
    expect(empty.storageKey).toBe(API_URL_STORAGE_KEY);
    expect(empty.validationError.value).toBeNull();
    expect(empty.dialogOpen.value).toBe(false);

    const stored = useApiSettings({
      storage: createMemoryStorage({
        [API_URL_STORAGE_KEY]: "https://api.salva.com/",
      }),
      defaultApiUrl: DEFAULT_URL,
    });
    expect(stored.apiUrl.value).toBe("https://api.salva.com");
  });

  test("ignora valor persistido inválido e storage indisponível", () => {
    const invalid = useApiSettings({
      storage: createMemoryStorage({
        [API_URL_STORAGE_KEY]: "javascript:alert(1)",
      }),
      defaultApiUrl: DEFAULT_URL,
    });
    expect(invalid.apiUrl.value).toBe(DEFAULT_URL);

    const throwing = useApiSettings({
      storage: createThrowingStorage(),
      defaultApiUrl: DEFAULT_URL,
    });
    expect(throwing.apiUrl.value).toBe(DEFAULT_URL);
  });

  test("salvar normaliza, aplica, persiste e fecha o diálogo", () => {
    const storage = createMemoryStorage();
    const settings = useApiSettings({
      storage,
      defaultApiUrl: DEFAULT_URL,
    });

    settings.openDialog();
    expect(settings.dialogOpen.value).toBe(true);

    expect(settings.saveApiUrl(" https://api.exemplo.com/v1/// ")).toBe(true);
    expect(settings.apiUrl.value).toBe("https://api.exemplo.com/v1");
    expect(storage.values.get(API_URL_STORAGE_KEY)).toBe(
      "https://api.exemplo.com/v1",
    );
    expect(settings.dialogOpen.value).toBe(false);
    expect(settings.validationError.value).toBeNull();
    expect(settings.persistenceWarning.value).toBeNull();
  });

  test("URL inválida não altera a ativa e preenche validationError", () => {
    const storage = createMemoryStorage({
      [API_URL_STORAGE_KEY]: "http://localhost:4000",
    });
    const settings = useApiSettings({
      storage,
      defaultApiUrl: DEFAULT_URL,
    });

    settings.openDialog();
    expect(settings.saveApiUrl("ftp://invalida")).toBe(false);
    expect(settings.apiUrl.value).toBe("http://localhost:4000");
    expect(settings.dialogOpen.value).toBe(true);
    expect(settings.validationError.value).toBe(
      "A URL da API deve começar com http:// ou https://.",
    );
    expect(storage.values.get(API_URL_STORAGE_KEY)).toBe(
      "http://localhost:4000",
    );

    settings.clearValidationError();
    expect(settings.validationError.value).toBeNull();

    expect(settings.saveApiUrl("   ")).toBe(false);
    expect(settings.validationError.value).toBe("Informe a URL da API.");
  });

  test("fechar diálogo descarta edição e limpa erro", () => {
    const settings = useApiSettings({
      storage: createMemoryStorage(),
      defaultApiUrl: DEFAULT_URL,
    });

    settings.openDialog();
    settings.saveApiUrl("javascript:alert(1)");
    settings.closeDialog();

    expect(settings.dialogOpen.value).toBe(false);
    expect(settings.validationError.value).toBeNull();
    expect(settings.apiUrl.value).toBe(DEFAULT_URL);
  });

  test("restaurar padrão aplica e persiste a URL padrão", () => {
    const storage = createMemoryStorage({
      [API_URL_STORAGE_KEY]: "https://custom.example.com",
    });
    const settings = useApiSettings({
      storage,
      defaultApiUrl: DEFAULT_URL,
    });

    settings.openDialog();
    settings.restoreDefault();

    expect(settings.apiUrl.value).toBe(DEFAULT_URL);
    expect(storage.values.get(API_URL_STORAGE_KEY)).toBe(DEFAULT_URL);
    expect(settings.dialogOpen.value).toBe(false);
  });

  test("falha ao persistir mantém URL em memória e informa aviso", () => {
    const settings = useApiSettings({
      storage: createWriteFailingStorage(),
      defaultApiUrl: DEFAULT_URL,
    });

    expect(settings.saveApiUrl("https://api.exemplo.com")).toBe(true);
    expect(settings.apiUrl.value).toBe("https://api.exemplo.com");
    expect(settings.persistenceWarning.value).toContain(
      "não foi possível salvar",
    );
  });
});
