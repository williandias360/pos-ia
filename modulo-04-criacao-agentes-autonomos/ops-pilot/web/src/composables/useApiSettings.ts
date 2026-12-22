import { ref } from "vue";
import {
  API_URL_STORAGE_KEY,
  getBrowserStorage,
  normalizeApiUrl,
  readStoredApiUrl,
  resolveDefaultApiUrl,
  writeStoredApiUrl,
  type StorageLike,
} from "../lib/api-url.js";
import { InvalidApiUrlError, toErrorMessage } from "../lib/errors.js";

export interface UseApiSettingsOptions {
  storage?: StorageLike | null;
  defaultApiUrl?: string;
  storageKey?: string;
}

export function useApiSettings(options: UseApiSettingsOptions = {}) {
  const storage = options.storage ?? getBrowserStorage();
  const storageKey = options.storageKey ?? API_URL_STORAGE_KEY;
  const defaultApiUrl = resolveDefaultApiUrl(
    options.defaultApiUrl ?? import.meta.env.VITE_API_URL,
  );

  const apiUrl = ref(
    readStoredApiUrl(storage, storageKey) ?? defaultApiUrl,
  );
  const validationError = ref<string | null>(null);
  const dialogOpen = ref(false);
  const persistenceWarning = ref<string | null>(null);

  function openDialog(): void {
    validationError.value = null;
    dialogOpen.value = true;
  }

  function closeDialog(): void {
    validationError.value = null;
    dialogOpen.value = false;
  }

  function clearValidationError(): void {
    validationError.value = null;
  }

  function saveApiUrl(raw: string): boolean {
    let normalized: string;

    try {
      normalized = normalizeApiUrl(raw);
    } catch (cause) {
      validationError.value =
        cause instanceof InvalidApiUrlError
          ? cause.message
          : toErrorMessage(cause);
      return false;
    }

    apiUrl.value = normalized;
    validationError.value = null;

    const persisted = writeStoredApiUrl(storage, normalized, storageKey);
    persistenceWarning.value = persisted
      ? null
      : "A URL foi aplicada, mas não foi possível salvar a preferência no navegador.";

    dialogOpen.value = false;
    return true;
  }

  function restoreDefault(): void {
    apiUrl.value = defaultApiUrl;
    validationError.value = null;

    const persisted = writeStoredApiUrl(storage, defaultApiUrl, storageKey);
    persistenceWarning.value = persisted
      ? null
      : "A URL foi aplicada, mas não foi possível salvar a preferência no navegador.";

    dialogOpen.value = false;
  }

  return {
    apiUrl,
    defaultApiUrl,
    storageKey,
    validationError,
    dialogOpen,
    persistenceWarning,
    openDialog,
    closeDialog,
    clearValidationError,
    saveApiUrl,
    restoreDefault,
  };
}
