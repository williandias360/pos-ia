# Contract: HTTP `/chat` — métricas de contexto

**Feature**: `011-context-token-metrics` | **Date**: 2026-12-14

Base: `POST /chat` existente, em `src/http/server.ts`. O corpo da requisição não muda. A mudança é **aditiva** apenas no objeto `metrics` da resposta `200`.

## Request

```http
POST /chat
Content-Type: application/json
```

```json
{
  "message": "Liste os alertas em disparo.",
  "conversationId": "opcional",
  "strategy": "react",
  "reflect": false,
  "userId": "opcional"
}
```

- Validação, normalização, estratégias, timeout e códigos de erro permanecem os existentes.
- Nenhum campo novo é aceito no corpo.

## Response 200

O topo da resposta continua com exatamente os mesmos quatro campos:

```json
{
  "answer": "Há 3 alertas em disparo; priorize o checkout.",
  "trace": [
    { "type": "observation", "content": "3 alertas em disparo" },
    { "type": "answer", "content": "Há 3 alertas em disparo; priorize o checkout." }
  ],
  "conversationId": "conv-123",
  "metrics": {
    "llmCalls": 2,
    "latencyMs": 1840,
    "historyMessages": 4,
    "promptTokens": 1234,
    "contextBreakdown": {
      "system": 180,
      "history": 320,
      "memories": 45,
      "request": 12,
      "total": 557
    }
  }
}
```

## `metrics`

| Campo | Tipo | Obrigatório | Semântica |
|-------|------|-------------|-----------|
| `llmCalls` | inteiro `>= 0` | sim | inalterado: chamadas ao modelo no turno |
| `latencyMs` | inteiro `>= 0` | sim | inalterado: latência observada |
| `historyMessages` | inteiro `>= 0` | sim | inalterado: mensagens de histórico carregadas |
| `promptTokens` | inteiro `>= 0` ou `null` | sim | usage real de tokens de entrada, agregado de todas as chamadas do turno |
| `contextBreakdown` | objeto | sim | estimativa de tokens por fonte, calculada antes da execução |

### `promptTokens`

- É o usage real reportado pelo runtime de agentes/provedor; não é estimado.
- Soma os tokens de entrada de todas as chamadas do turno: iterações ReAct, planner, executor, replanner, crítico e regenerações.
- Se nenhuma chamada reportar usage válido, o valor é `null`.
- Se apenas parte das chamadas reportar, soma somente os valores reportados.
- `0` é um valor real válido e não vira `null`.
- Valores inválidos reportados pelo provedor são ignorados.
- Não inclui tokens de saída nem o `totalTokens` do provedor.

Exemplo sem usage:

```json
{
  "promptTokens": null,
  "contextBreakdown": {
    "system": 0,
    "history": 0,
    "memories": 0,
    "request": 10,
    "total": 10
  }
}
```

Exemplo com usage parcial (duas chamadas, só uma reporta 80):

```json
{
  "promptTokens": 80
}
```

### `contextBreakdown`

| Campo | Fonte | Regra |
|-------|-------|-------|
| `system` | instrução principal da estratégia selecionada | `estimateTokens(systemPrompt ?? "")` |
| `history` | mensagens carregadas para o turno | soma de `estimateTokens(content)` por mensagem |
| `memories` | fatos efetivamente injetados | soma de `estimateTokens(fact)` por fato normalizado |
| `request` | mensagem atual | `estimateTokens(message)` após validação/trim |
| `total` | soma das fontes | `system + history + memories + request` |

Regras:

- Todos os campos são inteiros `>= 0` e sempre presentes.
- `total` é exatamente a soma dos quatro campos, sem arredondamento adicional.
- A estimativa usa `ceil(caracteres / 4)`.
- Rótulos como `[Histórico recente da conversa]`, prefixos `Usuário:`/`Assistente:`, separadores e schemas de ferramentas **não** entram no breakdown.
- Instruções auxiliares de crítico, replanejador e executor podem não entrar em `system`; o `promptTokens` real cobre a diferença.
- O breakdown é uma aproximação; não precisa ser igual a `promptTokens`.
- Nenhum texto, fato, mensagem, saída de ferramenta ou segredo é exposto; apenas números.

## Respostas de erro

Os contratos existentes permanecem:

| Status | Código | Métricas |
|--------|--------|----------|
| `400` | `INVALID_BODY` | ausentes |
| `404` | `CONVERSATION_NOT_FOUND` | ausentes |
| `422` | `UNKNOWN_STRATEGY` | ausentes |
| `500` | `INTERNAL_ERROR` | ausentes |
| `504` | `CHAT_TIMEOUT` | ausentes |

- Nenhuma resposta de erro ganha `promptTokens` ou `contextBreakdown`.
- Nenhuma mensagem de erro ecoa prompt, conversa, memória ou detalhe interno.

## Compatibilidade

- Clientes que leem `answer`, `trace`, `conversationId`, `llmCalls`, `latencyMs` e `historyMessages` continuam funcionando.
- Clientes que validam o objeto `metrics` por igualdade exata precisam aceitar os dois campos novos.
- O nome e o formato dos campos existentes não mudam.
- Arena, bench, CLIs e MCP não passam a expor esses campos por este contrato.
