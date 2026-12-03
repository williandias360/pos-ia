# Contract: HTTP Chat Endpoint

**Feature**: `003-chat-http-endpoint` | **Type**: HTTP API (`POST /chat`)

## Purpose

Permitir que clientes enviem uma mensagem ao OpsPilot e recebam a resposta do raciocínio com trace e métricas, escolhendo a estratégia e a reflexão por requisição.

---

## `POST /chat`

### Request

```http
POST /chat HTTP/1.1
Content-Type: application/json
```

```json
{
  "message": "Quantos alertas críticos estão disparando?",
  "strategy": "react",
  "reflect": false
}
```

| Campo | Tipo | Obrigatório | Padrão | Regras |
|-------|------|-------------|--------|--------|
| `message` | `string` | sim | — | Após `trim`, 1..4000 caracteres |
| `strategy` | `string` | não | `"react"` | Após `trim`, não vazio; deve existir no registry |
| `reflect` | `boolean` | não | `false` | Aplica `withReflection` à estratégia base |

- Campos desconhecidos são ignorados.
- `Content-Type: application/json` é esperado; JSON inválido → `400`.
- `strategy` explícita sempre vence; `reflect: true` não decora duas vezes um nome `reflect:*`.

### Success — `200 OK`

```json
{
  "answer": "Há 1 alerta crítico em disparo (alert-001).",
  "trace": [
    { "type": "observation", "content": "alert-001 severidade critical", "tool": "list_alerts" },
    { "type": "answer", "content": "Há 1 alerta crítico em disparo (alert-001)." }
  ],
  "metrics": { "llmCalls": 2, "latencyMs": 1840 }
}
```

Regras:

- Corpo contém **exatamente** `answer`, `trace` e `metrics`.
- `trace` preserva a ordem dos eventos; com `reflect: true`, contém os eventos `critique`.
- `metrics.llmCalls` e `metrics.latencyMs` incluem o trabalho de reflexão quando aplicado.

### Validation error — `400 Bad Request`

```json
{
  "code": "INVALID_BODY",
  "message": "Corpo da requisição inválido.",
  "issues": [
    { "path": "message", "message": "message não pode ser vazio.", "code": "too_small" },
    { "path": "reflect", "message": "reflect deve ser booleano.", "code": "invalid_type" }
  ]
}
```

Disparado por:

- `message` ausente, vazia, só espaços ou acima de 4000 caracteres.
- `strategy` presente e vazia/só espaços, ou com tipo diferente de string.
- `reflect` com tipo diferente de booleano.
- Corpo ausente, não JSON ou JSON malformado (issue com `path: "body"` e `code: "invalid_json"`).

Garantia: nenhuma estratégia é executada.

### Unknown strategy — `422 Unprocessable Entity`

```json
{
  "code": "UNKNOWN_STRATEGY",
  "message": "Estratégia 'reflect:foo' desconhecida. Estratégias válidas: react, plan-and-execute, reflect:react, reflect:plan-and-execute.",
  "validStrategies": ["react", "plan-and-execute", "reflect:react", "reflect:plan-and-execute"]
}
```

Garantia: a validação ocorre **antes** de qualquer execução.

### Timeout — `504 Gateway Timeout`

```json
{
  "code": "CHAT_TIMEOUT",
  "message": "A execução excedeu o limite de 180 segundos."
}
```

- Limite padrão: 180 000 ms, por requisição, cobrindo a execução da estratégia e a reflexão.
- Uma resposta é enviada no prazo; rejeições tardias da execução são descartadas.

### Internal error — `500 Internal Server Error`

```json
{
  "code": "INTERNAL_ERROR",
  "message": "Erro interno ao processar a requisição."
}
```

- Nunca inclui `stack`, `cause`, mensagem de biblioteca, caminho de arquivo ou segredo.
- Cobre falhas inesperadas da estratégia, do modelo e erros de domínio não mapeados.

---

## Status summary

| Status | Código | Quando |
|--------|--------|--------|
| `200` | — | Execução concluída |
| `400` | `INVALID_BODY` | Corpo/JSON inválido |
| `422` | `UNKNOWN_STRATEGY` | Nome fora do registry |
| `504` | `CHAT_TIMEOUT` | Execução > 180 s |
| `500` | `INTERNAL_ERROR` | Falha inesperada |

## Guarantees

1. Nenhuma estratégia é executada para `400` ou `422`.
2. `reflect` é aplicado no máximo uma vez.
3. O `200` não inclui campos além de `answer`, `trace` e `metrics`.
4. O servidor responde JSON em todos os status.
5. Requisições concorrentes são independentes.
6. Nenhum segredo ou detalhe interno aparece em `500`.

## Examples

### Default strategy

```bash
curl -s -X POST http://localhost:3000/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"Quantos alertas críticos estão disparando?"}'
```

### Reflection enabled

```bash
curl -s -X POST http://localhost:3000/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"Priorize os alertas em disparo","strategy":"plan-and-execute","reflect":true}'
```

### Invalid body

```bash
curl -s -o /tmp/chat-error.json -w '%{http_code}\n' -X POST http://localhost:3000/chat \
  -H 'Content-Type: application/json' \
  -d '{"reflect":"sim"}'
# 400
```

### Unknown strategy

```bash
curl -s -o /tmp/chat-error.json -w '%{http_code}\n' -X POST http://localhost:3000/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"x","strategy":"reflect:foo"}'
# 422
```
