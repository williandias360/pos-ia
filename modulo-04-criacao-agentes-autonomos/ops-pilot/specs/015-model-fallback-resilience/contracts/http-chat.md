# Contract: POST /chat com Resiliência de Modelo

**Feature**: `015-model-fallback-resilience` | **Date**: 2026-12-16

Contrato HTTP atualizado a partir do `/chat` da feature 014. Requisição e resposta de sucesso permanecem compatíveis; `metrics.modelUsed` e o evento `fallback` são aditivos, e a indisponibilidade total de modelos passa a responder `503`.

## Requisição

```http
POST /chat
Content-Type: application/json
```

```json
{
  "message": "Quantos alertas críticos?",
  "conversationId": "opcional",
  "strategy": "opcional",
  "reflect": false,
  "userId": "opcional"
}
```

Sem mudanças de schema: `message` obrigatória; `strategy` opcional sem default; `reflect` default `false`; `conversationId`/`userId` opcionais.

## Sucesso `200`

```json
{
  "answer": "3 alertas críticos.",
  "trace": [
    {
      "type": "route",
      "node": "roteador",
      "route": "react",
      "reason": "Pedido direto de consulta.",
      "source": "router"
    },
    {
      "type": "fallback",
      "node": "react",
      "from": "primary-model",
      "to": "reserve-model"
    },
    {
      "type": "answer",
      "node": "resposta",
      "content": "3 alertas críticos."
    }
  ],
  "metrics": {
    "llmCalls": 2,
    "latencyMs": 1234,
    "modelUsed": "reserve-model",
    "historyMessages": 0,
    "promptTokens": 120,
    "contextBreakdown": {
      "system": 10,
      "history": 0,
      "memories": 0,
      "request": 8,
      "total": 18
    }
  },
  "conversationId": "conv-123"
}
```

Regras:

- `metrics.modelUsed` está sempre presente no `200`: nome do reserva se houve fallback no turno; nome do primário se apenas ele atendeu; `null` somente se nenhuma chamada de modelo ocorreu.
- O trace preserva exatamente um evento `route` e exatamente um evento `answer` final.
- Eventos `fallback` têm `from`, `to` e `node` e aparecem na posição definida em `contracts/trace.md`.
- Resposta, persistência, resumo, memórias, aprendizado e breakdown continuam como na feature 014.

## Falha total de modelos `503`

```json
{
  "code": "MODEL_UNAVAILABLE",
  "message": "Nenhum modelo configurado conseguiu responder. Tente novamente mais tarde."
}
```

Regras:

- Ocorre quando o primário esgota as tentativas e não há reserva configurado, ou quando o reserva também falha.
- Não retorna `answer`, `trace`, `metrics` nem `conversationId`.
- Não persiste mensagens de usuário/assistente na conversa.
- Não expõe stack, `cause`, nome do provedor, status HTTP interno ou payload bruto.
- Timeout total do `/chat` continua `504 CHAT_TIMEOUT`; a indisponibilidade de modelo não substitui o timeout.

## Precedência de erros

| Condição | Status | Código |
|----------|--------|--------|
| Corpo inválido / `strategy` vazia ou tipo inválido | `400` | `INVALID_BODY` |
| Conversa inexistente | `404` | `CONVERSATION_NOT_FOUND` |
| Estratégia desconhecida | `422` | `UNKNOWN_STRATEGY` |
| Nenhum modelo consegue responder antes do timeout | `503` | `MODEL_UNAVAILABLE` |
| Timeout total do `/chat` | `504` | `CHAT_TIMEOUT` |
| Erro inesperado não classificado | `500` | `INTERNAL_ERROR` |

A validação e a existência da conversa continuam ocorrendo antes de qualquer chamada de modelo; o `503` não altera a precedência de `400`, `404` e `422`.
