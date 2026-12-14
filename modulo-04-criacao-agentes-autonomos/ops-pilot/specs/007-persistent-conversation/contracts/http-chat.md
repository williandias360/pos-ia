# Contract: HTTP Chat Endpoint with Conversation

**Feature**: `007-persistent-conversation` | **Type**: HTTP API (`POST /chat`)

## Purpose

Permitir que clientes iniciem ou continuem uma conversa com o OpsPilot, recebendo a resposta do raciocínio, o trace, as métricas e o `conversationId` a ser reenviado no próximo turno.

---

## `POST /chat`

### Request

```http
POST /chat HTTP/1.1
Content-Type: application/json
```

```json
{
  "message": "E quais deles são do checkout?",
  "conversationId": "1c9b7e6e-6d5a-4f0e-9a0e-7b3f4a2c1d10",
  "strategy": "react",
  "reflect": false
}
```

| Campo | Tipo | Obrigatório | Padrão | Regras |
|-------|------|-------------|--------|--------|
| `message` | `string` | sim | — | Após `trim`, 1..4000 caracteres |
| `conversationId` | `string` | não | — | Após `trim`, não vazio; deve existir quando informado |
| `strategy` | `string` | não | `"react"` | Após `trim`, não vazio; deve existir no registry |
| `reflect` | `boolean` | não | `false` | Aplica reflexão no máximo uma vez |

- Campos desconhecidos são ignorados.
- `Content-Type: application/json` é esperado; JSON inválido → `400`.
- Sem `conversationId`, uma conversa nova é criada e o identificador volta em `200`.
- Com `conversationId`, a conversa é continuada e o histórico anterior entra no prompt.

### Success — `200 OK`

```json
{
  "answer": "Há 1 alerta crítico do checkout em disparo (alert-001).",
  "trace": [
    { "type": "observation", "content": "alert-001 severidade critical", "tool": "list_alerts" },
    { "type": "answer", "content": "Há 1 alerta crítico do checkout em disparo (alert-001)." }
  ],
  "metrics": { "llmCalls": 2, "latencyMs": 1840, "historyMessages": 4 },
  "conversationId": "1c9b7e6e-6d5a-4f0e-9a0e-7b3f4a2c1d10"
}
```

Regras:

- Corpo contém **exatamente** `answer`, `trace`, `metrics` e `conversationId`.
- `metrics` contém `llmCalls`, `latencyMs` e `historyMessages`.
- `historyMessages` está entre `0` e `12` e conta apenas mensagens **anteriores** injetadas no prompt.
- `trace` preserva a ordem dos eventos; com `reflect: true`, contém os eventos `critique`.
- `metrics.llmCalls` e `metrics.latencyMs` incluem o trabalho de reflexão quando aplicado.
- A mensagem atual do usuário e a resposta gerada só são gravadas após o sucesso; a contagem não inclui o turno atual.

### Validation error — `400 Bad Request`

```json
{
  "code": "INVALID_BODY",
  "message": "Corpo da requisição inválido.",
  "issues": [
    { "path": "conversationId", "message": "conversationId não pode ser vazio.", "code": "too_small" }
  ]
}
```

Disparado por:

- `message` ausente, vazia, só espaços ou acima de 4000 caracteres.
- `conversationId` presente como string vazia/só espaços, ou com tipo diferente de string.
- `strategy` presente e vazia/só espaços, ou com tipo diferente de string.
- `reflect` com tipo diferente de booleano.
- Corpo ausente, não JSON ou JSON malformado (issue com `path: "body"` e `code: "invalid_json"`).

Garantia: nenhuma conversa é criada e nenhuma estratégia é executada.

### Unknown conversation — `404 Not Found`

```json
{
  "code": "CONVERSATION_NOT_FOUND",
  "message": "Conversa 'abc' não encontrada."
}
```

- Ocorre quando `conversationId` é válido como texto, mas não existe.
- Nenhuma conversa é criada e nenhuma estratégia é executada.
- A mensagem do usuário não é gravada.

### Unknown strategy — `422 Unprocessable Entity`

```json
{
  "code": "UNKNOWN_STRATEGY",
  "message": "Estratégia 'reflect:foo' desconhecida. Estratégias válidas: react, plan-and-execute, reflect:react, reflect:plan-and-execute.",
  "validStrategies": ["react", "plan-and-execute", "reflect:react", "reflect:plan-and-execute"]
}
```

Garantia: a validação ocorre **antes** de qualquer execução e nenhuma mensagem é gravada.

### Timeout — `504 Gateway Timeout`

```json
{
  "code": "CHAT_TIMEOUT",
  "message": "A execução excedeu o limite de 180 segundos."
}
```

- Limite padrão: 180 000 ms, por requisição, cobrindo a execução da estratégia e a reflexão.
- Nenhuma mensagem é gravada; a conversa permanece como estava.
- Uma resposta é enviada no prazo; rejeições tardias da execução são descartadas.

### Internal error — `500 Internal Server Error`

```json
{
  "code": "INTERNAL_ERROR",
  "message": "Erro interno ao processar a requisição."
}
```

- Nunca inclui `stack`, `cause`, mensagem de biblioteca, caminho de arquivo ou segredo.
- Cobre falhas inesperadas da estratégia, do modelo, do store e erros de domínio não mapeados.
- Se a gravação do turno falhar, nenhum turno parcial fica legível.

---

## Status summary

| Status | Código | Quando |
|--------|--------|--------|
| `200` | — | Execução concluída e turno gravado |
| `400` | `INVALID_BODY` | Corpo/JSON inválido |
| `404` | `CONVERSATION_NOT_FOUND` | `conversationId` informado e inexistente |
| `422` | `UNKNOWN_STRATEGY` | Nome fora do registry |
| `504` | `CHAT_TIMEOUT` | Execução > 180 s |
| `500` | `INTERNAL_ERROR` | Falha inesperada ou de persistência |

### Precedence

```text
400 (validação) → 404 (conversa) → 422 (estratégia) → execução → 504/500
```

## Guarantees

1. Nenhuma estratégia é executada para `400`, `404` ou `422`.
2. `reflect` é aplicado no máximo uma vez.
3. O `200` não inclui campos além de `answer`, `trace`, `metrics` e `conversationId`.
4. O servidor responde JSON em todos os status.
5. Requisições concorrentes são independentes; cada append é atômico.
6. Nenhum segredo ou detalhe interno aparece em `500`.
7. Conversas distintas nunca compartilham histórico.
8. A janela de histórico é sempre de até 12 mensagens.

## Examples

### New conversation

```bash
curl -s -X POST http://localhost:3000/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"Liste os alertas críticos em disparo."}' | jq
```

Expected: `200` com `conversationId` novo e `historyMessages: 0`.

### Continue conversation

```bash
CONVERSATION_ID="$(curl -s -X POST http://localhost:3000/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"Liste os alertas críticos em disparo."}' | jq -r '.conversationId')"

curl -s -X POST http://localhost:3000/chat \
  -H 'Content-Type: application/json' \
  -d "{\"message\":\"E quais são do checkout?\",\"conversationId\":\"$CONVERSATION_ID\"}" | jq
```

Expected: mesmo `conversationId`, `historyMessages` igual ao número de mensagens anteriores (até 12).

### Unknown conversation

```bash
curl -s -o /tmp/chat-error.json -w '%{http_code}\n' -X POST http://localhost:3000/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"x","conversationId":"does-not-exist"}'
# 404
```

### Invalid conversationId

```bash
curl -s -o /tmp/chat-error.json -w '%{http_code}\n' -X POST http://localhost:3000/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"x","conversationId":"   "}'
# 400
```
