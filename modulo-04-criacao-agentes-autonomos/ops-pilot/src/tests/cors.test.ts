import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CORS_ALLOWED_HEADERS,
  CORS_EXPOSED_HEADERS,
  CORS_MAX_AGE,
  CORS_METHODS,
  DEFAULT_CORS_ORIGINS,
  parseCorsOrigins,
  resolveCorsHeaders,
} from "../http/cors.js";

test("parseCorsOrigins usa padrões locais quando ausente", () => {
  const origins = parseCorsOrigins(undefined);

  assert.deepEqual(origins, [...DEFAULT_CORS_ORIGINS]);
  assert.ok(origins.includes("http://localhost:5173"));
  assert.ok(origins.includes("http://127.0.0.1:4173"));

  origins.push("http://mutado");
  assert.ok(!DEFAULT_CORS_ORIGINS.includes("http://mutado"));
});

test("parseCorsOrigins normaliza, descarta vazios e deduplica", () => {
  assert.deepEqual(
    parseCorsOrigins(
      " http://localhost:5173/ , ,http://localhost:5173,https://app.exemplo.com/// ",
    ),
    ["http://localhost:5173", "https://app.exemplo.com"],
  );
  assert.deepEqual(parseCorsOrigins("*"), ["*"]);
});

test("string vazia explícita resulta em nenhuma origem permitida", () => {
  assert.deepEqual(parseCorsOrigins(""), []);
  assert.deepEqual(parseCorsOrigins(" , ,, "), []);
});

test("resolveCorsHeaders sem Origin não envia cabeçalhos", () => {
  assert.deepEqual(resolveCorsHeaders(undefined, ["http://localhost:5173"]), {});
  assert.deepEqual(resolveCorsHeaders("", ["http://localhost:5173"]), {});
});

test("resolveCorsHeaders ecoa origem permitida sem credenciais", () => {
  const headers = resolveCorsHeaders("http://localhost:5173", [
    "http://localhost:5173",
  ]);

  assert.deepEqual(headers, {
    Vary: "Origin",
    "Access-Control-Allow-Origin": "http://localhost:5173",
    "Access-Control-Expose-Headers": "X-Request-Id",
  });
  assert.equal("Access-Control-Allow-Credentials" in headers, false);
});

test("resolveCorsHeaders normaliza origem recebida com barra final", () => {
  const headers = resolveCorsHeaders("https://app.exemplo.com/", [
    "https://app.exemplo.com",
  ]);

  assert.equal(headers["Access-Control-Allow-Origin"], "https://app.exemplo.com");
});

test("resolveCorsHeaders aceita wildcard apenas quando configurado", () => {
  const headers = resolveCorsHeaders("https://qualquer.exemplo", ["*"]);

  assert.equal(headers["Access-Control-Allow-Origin"], "*");
  assert.equal(headers.Vary, "Origin");

  const semWildcard = resolveCorsHeaders("https://qualquer.exemplo", [
    "http://localhost:5173",
  ]);
  assert.equal("Access-Control-Allow-Origin" in semWildcard, false);
  assert.equal("Access-Control-Expose-Headers" in semWildcard, false);
  assert.equal(semWildcard.Vary, "Origin");
});

test("constantes CORS refletem o contrato", () => {
  assert.equal(CORS_METHODS, "GET, POST, DELETE, OPTIONS");
  assert.equal(CORS_ALLOWED_HEADERS, "Content-Type, X-Request-Id");
  assert.equal(CORS_EXPOSED_HEADERS, "X-Request-Id");
  assert.equal(CORS_MAX_AGE, "600");
});
