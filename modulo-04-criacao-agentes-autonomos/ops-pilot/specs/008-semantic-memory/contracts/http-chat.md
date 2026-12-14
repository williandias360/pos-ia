# Contract: HTTP `POST /chat` com `userId`

**Feature**: `008-semantic-memory` | **Date**: 2026-12-09

Contrato estende o chat da feature 007. A resposta de sucesso permanece inalterada.

## Request

```json
{
  "message": "Quais alertas devo priorizar hoje?",
  "conversationId": "opcional",
  "strategy": "react",
  "reflect": false,
  "userId": "willian"
}
```

| Campo | Tipo | Obrigatório | Regra |
|-------|------|-------------|-------|
| `message` | string | sim | trim, 1..4000 |
| `conversationId` | string | não | trim, não vazio quando presente |
| `strategy` | string | não | trim, default `react` |
| `reflect` | boolean | não | default `false` |
| `userId` | string | não | trim, 1..200; vazio/whitespace é inválido |

## Behavior

1. Valida o corpo com `zod`.
2. Resolve a conversa (cria se `conversationId` ausente; valida existência se presente).
3. Seleciona a estratégia (base ou refletida).
4. Se `userId` estiver presente, executa `recall(userId, message)`.
5. Compõe o prompt com histórico, memórias e mensagem atual.
6. Executa a estratégia com timeout.
7. Grava o turno `[user, assistant]` na conversa somente após sucesso.
8. Responde `200` com `answer`, `trace`, `metrics` e `conversationId`.

Sem `userId`, os passos 4 e 5 não acessam memória e o prompt é exatamente o da feature 007.

## Response `200`

```json
{
  "answer": "Priorize o alerta crítico do checkout.",
  "trace": [{ "type": "answer", "content": "Priorize o alerta crítico do checkout." }],
  "metrics": { "llmCalls": 1, "latencyMs": 0, "historyMessages": 0 },
  "conversationId": "uuid"
}
```

- Nenhum campo novo. `userId` não é ecoado.
- `metrics` continua com `llmCalls`, `latencyMs` e `historyMessages`.
- A memória não altera `historyMessages`.

## Status and Error Precedence

| Ordem | Condição | Status | Código |
|-------|----------|--------|--------|
| 1 | corpo inválido, incluindo `userId` vazio | `400` | `INVALID_BODY` |
| 2 | `conversationId` desconhecido | `404` | `CONVERSATION_NOT_FOUND` |
| 3 | estratégia desconhecida | `422` | `UNKNOWN_STRATEGY` |
| 4 | falha de recall/embedding | `500` | `INTERNAL_ERROR` |
| 5 | timeout da estratégia | `504` | `CHAT_TIMEOUT` |
| 6 | falha da estratégia ou do append | `500` | `INTERNAL_ERROR` |

- A validação (`400`) acontece antes de qualquer acesso ao store.
- `404` e `422` acontecem antes de recall e execução.
- Falha de memória não executa a estratégia e não grava turno.
- Erros `500` não expõem detalhes internos, embeddings, fatos ou stack.

## Validation Issue

`userId` inválido:

```json
{
  "code": "INVALID_BODY",
  "message": "Corpo da requisição inválido.",
  "issues": [
    { "path": "userId", "message": "userId não pode ser vazio.", "code": "too_small" }
  ]
}
```

## Interaction with Conversations

- `userId` é independente de `conversationId`.
- O recall usa somente a mensagem atual, não o histórico.
- Memórias são recuperadas em conversa nova ou existente.
- A composição final é: histórico da conversa → memórias → pedido atual.
- Com `reflect: true`, o recall ocorre uma única vez e o prompt é reutilizado pelas tentativas.

## Non-Goals

- Endpoint para criar/listar/esquecer memórias.
- Eco de `userId` ou das memórias na resposta.
- Métrica de hits de memória.
- Autenticação ou autorização por `userId`.
