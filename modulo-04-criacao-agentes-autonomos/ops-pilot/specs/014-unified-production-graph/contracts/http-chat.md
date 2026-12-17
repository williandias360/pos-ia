# Contract: HTTP Chat (`POST /chat`) — Grafo Unificado

**Feature**: `014-unified-production-graph` | **Date**: 2026-12-15

Base: contrato das features `003-chat-http-endpoint`, `011-context-token-metrics` e `013-context-section-budget`. O endpoint permanece `POST /chat`; as mudanças são aditivas no trace e comportamentais em `strategy`.

## Request

```http
POST /chat HTTP/1.1
Content-Type: application/json
```

```json
{
  "message": "Priorize os alertas em disparo e investigue o checkout.",
  "strategy": "plan-and-execute",
  "reflect": false,
  "userId": "user-1",
  "conversationId": "conv-123"
}
```

| Campo | Tipo | Obrigatório | Padrão | Regras |
|-------|------|-------------|--------|--------|
| `message` | string | sim | — | Após `trim`, 1..4000 caracteres |
| `strategy` | string | não | **nenhum** | Após `trim`, não vazio; se presente, deve existir no registry |
| `reflect` | boolean | não | `false` | Aplica reflexão à estratégia selecionada no máximo uma vez |
| `userId` | string | não | — | Após `trim`, 1..200 caracteres |
| `conversationId` | string | não | — | Após `trim`, não vazio; precisa existir |

Regras:

- `strategy` **não** tem mais default `"react"`. Omitido → o nó `roteador` do grafo unificado escolhe a estratégia (`react`, `planExecute` ou `reflect`).
- `strategy` presente → override explícito: o roteador não é chamado para decidir; o nó correspondente executa; o trace registra evento `route` com `source: "override"`.
- `strategy` já refletido (`reflect:*`) com `reflect: true` não é decorado duas vezes.
- Campos desconhecidos no corpo são ignorados; JSON inválido ou payload excessivo → `400`.

## Success — `200 OK`

```json
{
  "answer": "Há 1 alerta crítico em disparo; abri incidente para checkout.",
  "trace": [
    {
      "type": "route",
      "route": "planExecute",
      "reason": "Pedido exige plano com múltiplos passos e replanejamento.",
      "source": "router",
      "node": "roteador"
    },
    { "type": "plan", "steps": ["Listar alertas em disparo", "Abrir incidente"], "node": "planExecute" },
    { "type": "action", "tool": "list_alerts", "args": { "status": "firing" }, "node": "planExecute" },
    { "type": "observation", "tool": "list_alerts", "content": "[...]", "node": "planExecute" },
    { "type": "critique", "content": "Plano concluído.", "node": "planExecute" },
    { "type": "answer", "content": "Há 1 alerta crítico em disparo; abri incidente para checkout.", "node": "resposta" }
  ],
  "conversationId": "conv-123",
  "metrics": {
    "llmCalls": 4,
    "latencyMs": 2100,
    "historyMessages": 2,
    "promptTokens": 1530,
    "contextBreakdown": {
      "system": 120,
      "history": 80,
      "memories": 25,
      "request": 14,
      "total": 239
    }
  }
}
```

Garantias do `200`:

- Corpo contém exatamente `answer`, `trace`, `metrics` e `conversationId`.
- `trace` tem exatamente um evento `route` (com `route`, `reason`, `source`, `node`) e exatamente um evento `answer` final com `node: "resposta"`.
- Todo evento de `trace` tem `node` não vazio.
- Eventos da estratégia executada têm `node` igual ao nó executado (`react`, `planExecute` ou `reflect`).
- `metrics` mantém os campos atuais (`llmCalls`, `latencyMs`, `historyMessages`, `promptTokens`, `contextBreakdown`); quando o roteador chamou o modelo, a chamada entra em `llmCalls`, `latencyMs` e `promptTokens`.
- `contextBreakdown.system` corresponde à instrução principal da estratégia escolhida; `total` é a soma exata dos quatro campos.

### Evento `route` por origem

| Origem | `source` | `route` | `reason` | Chamada ao roteador |
|--------|----------|---------|----------|---------------------|
| Roteador | `router` | rota decidida (`react`, `planExecute`, `reflect`) | justificativa do modelo (trim, não vazia) | 1 chamada estruturada |
| Override | `override` | rota canônica correspondente (`plan-and-execute` → `planExecute`, `reflect:*` → `reflect`) | justificativa determinística do override | 0 chamadas |
| Fallback | `fallback` | `react` | justificativa determinística de fallback | 0 ou 1 chamada (falha tentada) |

## Validation error — `400 Bad Request`

```json
{
  "code": "INVALID_BODY",
  "message": "Corpo da requisição inválido.",
  "issues": [
    { "path": "strategy", "message": "strategy não pode ser vazio.", "code": "too_small" }
  ]
}
```

Disparado por:

- `message` ausente/vazia/só espaços/acima de 4000.
- `strategy` presente como string vazia/só espaços, ou tipo diferente de string.
- `reflect` não booleano, `userId`/`conversationId` inválidos, corpo ausente/não JSON/JSON malformado.

Garantia: nenhum contexto, roteador ou estratégia é executado.

## Unknown strategy — `422 Unprocessable Entity`

```json
{
  "code": "UNKNOWN_STRATEGY",
  "message": "Estratégia 'bogus' desconhecida. Estratégias válidas: react, plan-and-execute, reflect:react, reflect:plan-and-execute.",
  "validStrategies": ["react", "plan-and-execute", "reflect:react", "reflect:plan-and-execute"]
}
```

- Ocorre apenas quando `strategy` foi informado.
- `validStrategies` é `[...registry.names]` (ordem do registry).
- Validação ocorre antes de recall, montagem de contexto, roteador e estratégia.
- Conversa inexistente (`conversationId` informado inválido) continua retornando `404 CONVERSATION_NOT_FOUND` com precedência sobre `422`, como hoje.

## Timeout — `504 Gateway Timeout`

```json
{
  "code": "CHAT_TIMEOUT",
  "message": "A execução excedeu o limite de 180 segundos."
}
```

- O limite cobre toda a execução do grafo: roteador + estratégia selecionada.
- Rejeições tardias após o timeout são consumidas sem unhandled rejection.

## Internal error — `500 Internal Server Error`

```json
{
  "code": "INTERNAL_ERROR",
  "message": "Erro interno ao processar a requisição."
}
```

- Falhas inesperadas da estratégia/modelo, falhas de persistência e erros de domínio não mapeados.
- Falhas do roteador **não** produzem `500`: caem em fallback `react` com evento `route` de origem `fallback`.
- Nunca expõe stack, cause, mensagem de biblioteca, caminho ou segredo.

## Status summary

| Status | Código | Quando |
|--------|--------|--------|
| `200` | — | Turno concluído (roteado, override ou fallback) |
| `400` | `INVALID_BODY` | Corpo/JSON inválido |
| `404` | `CONVERSATION_NOT_FOUND` | `conversationId` inexistente |
| `422` | `UNKNOWN_STRATEGY` | `strategy` informado fora do registry |
| `504` | `CHAT_TIMEOUT` | Grafo excedeu o limite |
| `500` | `INTERNAL_ERROR` | Falha inesperada |

## Examples

### Roteamento automático

```bash
curl -s -X POST http://localhost:3000/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"Priorize os alertas em disparo e abra incidentes para os críticos."}'
```

### Override explícito

```bash
curl -s -X POST http://localhost:3000/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"Liste os alertas em disparo.","strategy":"react"}'
```
