import assert from "node:assert/strict";
import { test } from "node:test";
import { containsSecret, shannonEntropy } from "../learning/secrets.js";

// Contract: data-model.md -> LearnedFact.fact

const SECRETS = [
  "Minha senha é hunter2",
  "password: hunter2",
  "passwd do banco é hunter2",
  "pwd=abc123",
  "Meu token é abc123",
  "minha api key é abc123",
  "api_key=abc123",
  "api-key: abc123",
  "o secret do cliente é abc123",
  "client secret abc123",
  "private key abc123",
  "minha credencial é abc123",
  "the credential is abc123",
  "cookie de sessão abc123",
  "session cookie abc123",
  "Authorization: Bearer abc123def456",
  "Authorization: Basic dXNlcjpwYXNz",
  "Bearer abc123def456ghi789",
  "-----BEGIN RSA PRIVATE KEY-----\nMIIE",
  "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc123def456",
  "sk-1234567890abcdef",
  "ghp_1234567890abcdef",
  "gho_1234567890abcdef",
  "github_pat_1234567890abcdef",
  "xoxb-1234567890abcdef",
  "xoxp-1234567890abcdef",
  "xoxa-1234567890abcdef",
  "xoxr-1234567890abcdef",
  "xoxs-1234567890abcdef",
  "postgres://user:password@localhost:5432/opspilot",
  "a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6",
];

const COMMON_FACTS = [
  "Prefiro alertas agrupados por serviço.",
  "Trabalho no time de checkout.",
  "Sou plantonista no período noturno.",
  "Prefiro respostas curtas e operacionais.",
  "A equipe de pagamentos usa o runbook svc-payments.",
];

test("containsSecret rejects every supported secret category", () => {
  for (const fact of SECRETS) {
    assert.equal(containsSecret(fact), true, `deveria rejeitar: ${fact}`);
  }
});

test("containsSecret accepts ordinary durable facts", () => {
  for (const fact of COMMON_FACTS) {
    assert.equal(containsSecret(fact), false, `deveria aceitar: ${fact}`);
  }
});

test("containsSecret is accent and case insensitive for credential words", () => {
  assert.equal(containsSecret("SENHA: hunter2"), true);
  assert.equal(containsSecret("Credencial do banco"), true);
  assert.equal(containsSecret("COOKIE DE SESSÃO abc"), true);
});

test("shannonEntropy estimates character entropy", () => {
  assert.equal(shannonEntropy(""), 0);
  assert.equal(shannonEntropy("aaaa"), 0);

  const varied = shannonEntropy("a1b2c3d4e5f6g7h8");
  assert.ok(varied > 3.5);
});

test("a long token without a digit is not treated as high entropy", () => {
  assert.equal(containsSecret("abcdefghijklmnopqrstuvwxyzabcdef"), false);
});

test("a long token with spaces is not treated as high entropy", () => {
  assert.equal(
    containsSecret("abcdefgh ijklmnop qrstuvwx yz012345"),
    false,
  );
});
