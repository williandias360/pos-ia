# Contrato HTTP — POST /chat

**Feature**: `016-persist-trace-logs`
**Data**: 2026-12-16

## Resumo

O endpoint `POST /chat` aceita o identificador de correlação `requestId` tanto no corpo da requisição quanto no cabeçalho HTTP `X-Request-Id`. O `requestId` serve como chave de correlação entre o cliente, as linhas de log JSON, as métricas em `requests` e os eventos em `trace_events`.

## Requisição

### Cabeçalhos

| Cabeçalho | Obrigatório? | Descrição |
|-----------|--------------|-----------|
| `Content-Type` | Sim | `application/json` |
| `X-Request-Id` | Não | Identificador de correlação da requisição; fonte canônica quando informado junto com o corpo |

### Corpo (JSON)

| Campo | Tipo | Obrigatório? | Descrição |
|-------|------|--------------|-----------|
| `message` | string | Sim | Mensagem do usuário |
| `conversationId` | string | Não | Identificador da conversa |
| `strategy` | string | Não | Estratégia de execução |
| `reflect` | boolean | Não | Habilita reflexão (default: false) |
| `userId` | string | Não | Identificador do usuário |
| `requestId` | string | Não | Identificador de correlação (eco do `X-Request-Id` quando ambos informados) |

**Regras de `requestId`**:
- Se `X-Request-Id` estiver presente, seu valor é a fonte canônica do `requestId` da requisição.
- Se `requestId` no corpo difere de `X-Request-Id`, o cabeçalho prevalece.
- Se nenhum dos dois for informado, o sistema gera um identificador automaticamente.
- Formato válido: identificador alfanumérico, não vazio, máximo 128 caracteres, caracteres `[A-Za-z0-9_-]`.

## Respostas

### 200 — Sucesso

O turno é concluído. O `requestId` é associado ao registro de métricas em `requests`, aos eventos em `trace_events` e à linha de log JSON emitida por `src/obs/logger.ts`.

Corpo (JSON): conforme contrato existente de `POST /chat` (resposta do turno, métricas incluindo `modelUsed` se aplicável), acrescido do campo `requestId`:

```json
{
  "requestId": "string",
  "answer": "string",
  "trace": [ ... ],
  "metrics": { ... },
  "conversationId": "string"
}
```

O campo `requestId` no corpo do `200` é o identificador efetivo usado na requisição (o do cabeçalho quando canônico, o do corpo, ou o gerado automaticamente). Ele permite ao cliente correlacionar a resposta e consultar `GET /requests/:id` diretamente.

### 400 — Requisição inválida

| Código | Causa |
|--------|-------|
| `INVALID_BODY` | Corpo JSON inválido ou campos obrigatórios ausentes/inválidos |
| `INVALID_REQUEST_ID` | `requestId` (corpo ou `X-Request-Id`) com formato inválido |

### 404 — Conversa inexistente

Conforme contrato existente (`CONVERSATION_NOT_FOUND`).

### 422 — Estratégia desconhecida

Conforme contrato existente (`UNKNOWN_STRATEGY`).

### 503 — Modelo indisponível

Conforme contrato existente (`MODEL_UNAVAILABLE`), sem persistir o turno como concluído; métricas e trace até o ponto da falha ainda são persistidos.

### 504 — Timeout

Conforme contrato existente (`CHAT_TIMEOUT`).

## Observabilidade

- Cada evento de rastreio do turno gera exatamente uma linha JSON via `src/obs/logger.ts`, contendo apenas metadados (nível, `requestId`, nó, tipo, carimbo).
- Métricas e eventos são gravados em `requests` e `trace_events` vinculados ao `requestId`.
