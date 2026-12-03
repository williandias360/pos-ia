# Quickstart: Endpoint HTTP de Chat

**Feature**: `003-chat-http-endpoint` | **Date**: 2026-12-01

Guia de validação end-to-end. Os cenários 1 e 2 são offline; os cenários 3–5 exigem OpenRouter.

## Prerequisites

- Node.js 24 LTS e dependências instaladas (`npm install`).
- Para a suíte offline: nenhuma variável de ambiente ou banco é necessária.
- Para o servidor real: `OPENROUTER_API_KEY` e `OPENROUTER_MODEL` em `.env` ou exportados. `npm run dev` carrega `.env` via `--env-file-if-exists=.env`.
- O seed em `data/ops-store.json` deve existir para as ferramentas responderem (`npm run seed`).

---

## 1. Suíte determinística (offline)

```bash
npm run typecheck
npm test
```

Expected:

- `tsc --noEmit` sem erros.
- `node:test` com todos os testes passando, incluindo `src/tests/http-chat.test.ts`.
- Nenhum acesso à rede externa, banco ou `.env`.

Cobertura mínima esperada em `src/tests/http-chat.test.ts`:

| Cenário | Resultado esperado |
|---------|--------------------|
| `message` apenas | `200`; estratégia default; `answer`/`trace`/`metrics` |
| `strategy` conhecida | `200`; estratégia solicitada executada |
| `strategy` desconhecida | `422`; `validStrategies`; zero execuções |
| `reflect: true` | `200`; `registry.reflect` chamado; trace com `critique` fake |
| `reflect: false` | `200`; `reflect` não chamado |
| corpo vazio | `400`; issue de `message` |
| `message` vazia/só espaços | `400`; issue de `message` |
| `reflect` não booleano | `400`; issue de `reflect` |
| múltiplos campos inválidos | `400`; todas as issues |
| JSON malformado | `400`; issue com `path: "body"` |
| estratégia que nunca resolve | `504 CHAT_TIMEOUT` com `timeoutMs` curto |
| estratégia que lança erro | `500 INTERNAL_ERROR` sem detalhes internos |
| duas requisições concorrentes | respostas independentes |

---

## 2. Contrato HTTP sem modelo real

O teste de integração sobe o app com `createApp({ registry: fakeRegistry, timeoutMs })` em `127.0.0.1:0` e usa `fetch` nativo. Isso valida o contrato completo (`200`, `400`, `422`, `504`, `500`) sem OpenRouter.

Referências:

- Contrato: [`contracts/http-chat.md`](./contracts/http-chat.md)
- Registry: [`contracts/strategy-registry.md`](./contracts/strategy-registry.md)

---

## 3. Servidor real e requisição default (live)

```bash
npm run dev
```

Em outro terminal:

```bash
curl -s -X POST http://localhost:3000/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"Quantos alertas críticos estão disparando?"}' | jq
```

Expected:

- HTTP `200`.
- JSON com `answer`, `trace` e `metrics`.
- Sem reflexão por padrão (`strategy` omitida → `react`).

---

## 4. Estratégia explícita e reflexão (live)

```bash
curl -s -X POST http://localhost:3000/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"Priorize os alertas em disparo","strategy":"plan-and-execute","reflect":true}' | jq
```

Expected:

- HTTP `200`.
- `answer` da estratégia Plan-and-Execute refletida.
- `trace` preserva `plan`, `action` e `observation`, e inclui ao menos um `critique`.
- `metrics.llmCalls` inclui as chamadas do crítico.

---

## 5. Erros de borda (live)

```bash
# 400: message ausente + reflect inválido
curl -s -o /tmp/chat-400.json -w '%{http_code}\n' -X POST http://localhost:3000/chat \
  -H 'Content-Type: application/json' \
  -d '{"reflect":"sim"}'
cat /tmp/chat-400.json | jq

# 422: estratégia desconhecida
curl -s -o /tmp/chat-422.json -w '%{http_code}\n' -X POST http://localhost:3000/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"x","strategy":"reflect:foo"}'
cat /tmp/chat-422.json | jq

# 400: JSON malformado
curl -s -o /tmp/chat-json.json -w '%{http_code}\n' -X POST http://localhost:3000/chat \
  -H 'Content-Type: application/json' \
  -d '{'
cat /tmp/chat-json.json | jq
```

Expected:

| Comando | Status | Corpo |
|---------|--------|-------|
| `message` ausente + `reflect` inválido | `400` | `INVALID_BODY` + `issues` dos dois campos |
| `strategy: "reflect:foo"` | `422` | `UNKNOWN_STRATEGY` + `validStrategies` |
| JSON malformado | `400` | `INVALID_BODY` + issue `path: "body"` |

---

## 6. Timeout (validação determinística)

Não espere 180 s manualmente. O teste de integração injeta `timeoutMs` curto e usa uma estratégia fake que nunca resolve:

```text
createApp({ registry: hangingRegistry, timeoutMs: 10 })
→ POST /chat
→ 504 { "code": "CHAT_TIMEOUT", ... }
```

O timeout real do servidor é `180_000` ms por requisição e cobre a execução da estratégia e a reflexão.

---

## 7. Referências

- Decisões técnicas: [`research.md`](./research.md)
- Entidades e transições: [`data-model.md`](./data-model.md)
- Contrato HTTP: [`contracts/http-chat.md`](./contracts/http-chat.md)
- Contrato do registry: [`contracts/strategy-registry.md`](./contracts/strategy-registry.md)

---

## 8. Resultados da implementação

**Data**: 2026-12-01

| Verificação | Resultado |
|-------------|-----------|
| `npm run typecheck` | exit `0`, sem erros |
| `npm test` | **88 testes**, 88 passando, 0 falhas |
| `src/tests/http-chat.test.ts` | 11 cenários HTTP (200 default, estratégia explícita, reflexão, 422, matriz 400, JSON inválido, 504, 500, concorrência) |
| `src/tests/strategy-registry.test.ts` | 6 cenários do registry/resolução |
| Rede externa | nenhuma; testes usam `127.0.0.1:0` e registry fake |
| Banco | nenhum nos testes de HTTP |

### Arquivos entregues

- `src/agents/index.ts` — registry `StrategyRegistry`, `createAgentRegistry` e `selectStrategy`.
- `src/agents/errors.ts` — `ChatTimeoutError` (`CHAT_TIMEOUT`).
- `src/http/schemas.ts` — `chatRequestSchema`, issues de validação e helpers de JSON inválido.
- `src/http/chat-controller.ts` — validação, execução e tradução de status.
- `src/http/server.ts` — `createApp`, `createRuntimeRegistry`, `parsePort` e `startServer`.
- `src/services/chat-service.ts` — `withTimeout` e `runChat`.
- `src/index.ts` — inicia o servidor.
- `src/tests/helpers/http-chat.ts` — estratégias fake, registry fake e servidor efêmero.
- `src/tests/http-chat.test.ts` e `src/tests/strategy-registry.test.ts` — testes determinísticos.

### Execução live

Não executada nesta validação por ausência de credenciais OpenRouter no ambiente do agente. Os cenários live permanecem documentados nas seções 3–5 e usam o mesmo contrato validado offline.
