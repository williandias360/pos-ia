import { InvalidApiUrlError } from "./errors.js";

export const DEFAULT_API_URL = "http://localhost:3000";
export const API_URL_STORAGE_KEY = "opspilot.war-room.api-url";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function normalizeApiUrl(raw: string): string {
  const trimmed = raw.trim();

  if (trimmed === "") {
    throw new InvalidApiUrlError("Informe a URL da API.");
  }

  let parsed: URL;

  try {
    parsed = new URL(trimmed);
  } catch {
    throw new InvalidApiUrlError(
      "Informe uma URL absoluta, como http://localhost:3000.",
    );
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new InvalidApiUrlError(
      "A URL da API deve começar com http:// ou https://.",
    );
  }

  if (parsed.username !== "" || parsed.password !== "") {
    throw new InvalidApiUrlError("A URL da API não pode conter credenciais.");
  }

  const path = parsed.pathname.replace(/\/+$/, "");
  return `${parsed.origin}${path}`;
}

export function resolveDefaultApiUrl(raw: string | undefined): string {
  if (raw === undefined || raw.trim() === "") {
    return DEFAULT_API_URL;
  }

  try {
    return normalizeApiUrl(raw);
  } catch {
    return DEFAULT_API_URL;
  }
}

export function buildChatUrl(apiUrl: string): string {
  return `${apiUrl}/chat`;
}

export function buildApprovalUrl(apiUrl: string, approvalId: string): string {
  return `${apiUrl}/approvals/${encodeURIComponent(approvalId)}`;
}

export function getBrowserStorage(): StorageLike | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function readStoredApiUrl(
  storage: StorageLike | null,
  storageKey: string = API_URL_STORAGE_KEY,
): string | null {
  if (!storage) {
    return null;
  }

  try {
    const stored = storage.getItem(storageKey);

    if (stored === null) {
      return null;
    }

    return normalizeApiUrl(stored);
  } catch {
    return null;
  }
}

export function writeStoredApiUrl(
  storage: StorageLike | null,
  apiUrl: string,
  storageKey: string = API_URL_STORAGE_KEY,
): boolean {
  if (!storage) {
    return false;
  }

  try {
    storage.setItem(storageKey, apiUrl);
    return true;
  } catch {
    return false;
  }
}
