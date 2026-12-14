# Contract: HTTP `/memories`

**Feature**: `010-memories-http-api` | **Date**: 2026-12-11

Base: servidor Express existente. Todas as requisições e respostas são `application/json`. O `userId` é confiado ao chamador (sem autenticação), como nas features 008 e 009.

## Envelope de erro

```json
{
  "code": "INVALID_BODY",
  "message": "Corpo da requisição inválido.",
  "issues": [
    { "path": "fact", "message": "fact não pode ser vazio.", "code": "too_small" }
  ]
}
```

`issues` só aparece em erros de validação. Nenhuma mensagem ecoa `fact`, `userId`, `memoryId`, SQL ou detalhe interno.

---

## POST /memories

Cria uma memória para um usuário.

### Request

```http
POST /memories
Content-Type: application/json

{
  "userId": "u-42",
  "fact": "Prefere os alertas críticos primeiro."
}
```

| Campo | Tipo | Obrigatório | Regra |
|-------|------|-------------|-------|
| `userId` | string | sim | trim, 1..200 caracteres |
| `fact` | string | sim | trim, 1..500 caracteres, sem `\n`/`\r`, sem segredo |

### Responses

**201 Created** — fato novo:

```json
{
  "memory": {
    "id": "1c1f...",
    "userId": "u-42",
    "fact": "Prefere os alertas críticos primeiro.",
    "createdAt": "2026-12-11T12:00:00.000Z"
  },
  "created": true
}
```

**200 OK** — duplicado (mesmo usuário, similaridade > 0,92):

```json
{
  "memory": {
    "id": "existing-id",
    "userId": "u-42",
    "fact": "Prefere os alertas críticos primeiro.",
    "createdAt": "2026-12-10T09:30:00.000Z"
  },
  "created": false
}
```

**400 Bad Request** — corpo inválido:

```json
{
  "code": "INVALID_BODY",
  "message": "Corpo da requisição inválido.",
  "issues": [{ "path": "userId", "message": "userId não pode ser vazio.", "code": "too_small" }]
}
```

**422 Unprocessable Entity** — fato com conteúdo sensível:

```json
{
  "code": "SENSITIVE_MEMORY_FACT",
  "message": "O fato informado não pode ser armazenado."
}
```

**500 Internal Server Error**:

```json
{
  "code": "INTERNAL_ERROR",
  "message": "Erro interno ao processar a requisição."
}
```

### Regras

- O servidor gera `id` e `createdAt`; valores enviados são ignorados.
- O fato persistido é o texto trimado, preservando caixa, acentos e espaços internos.
- `containsSecret` roda antes de `remember`; se detectar segredo, nada é gravado.
- Criação manual não agenda aprendizado nem altera conversas.

---

## GET /memories

Lista as memórias de um usuário.

### Request

```http
GET /memories?userId=u-42&limit=20
```

| Parâmetro | Local | Obrigatório | Regra |
|-----------|-------|-------------|-------|
| `userId` | query | sim | trim, 1..200 caracteres |
| `limit` | query | não | inteiro 1..200; padrão 50 |

### Responses

**200 OK**:

```json
{
  "memories": [
    {
      "id": "b2...",
      "userId": "u-42",
      "fact": "Prefere os alertas críticos primeiro.",
      "createdAt": "2026-12-11T12:00:00.000Z"
    },
    {
      "id": "a1...",
      "userId": "u-42",
      "fact": "Trabalha no time de checkout.",
      "createdAt": "2026-12-10T09:30:00.000Z"
    }
  ]
}
```

Lista vazia:

```json
{ "memories": [] }
```

**400 Bad Request** — `userId` ausente/inválido ou `limit` inválido:

```json
{
  "code": "INVALID_BODY",
  "message": "Corpo da requisição inválido.",
  "issues": [{ "path": "limit", "message": "Number must be less than or equal to 200", "code": "too_big" }]
}
```

**500 Internal Server Error** — falha do store:

```json
{
  "code": "INTERNAL_ERROR",
  "message": "Erro interno ao processar a requisição."
}
```

### Regras

- Somente memórias do `userId` informado; nunca dados de terceiros.
- Ordem: `createdAt` decrescente; empate por `id` crescente.
- Itens contêm apenas `id`, `userId`, `fact`, `createdAt`.
- Sem embedding, score, similaridade ou origem.
- Listagem puramente textual e determinística; não usa busca semântica.

---

## DELETE /memories/:memoryId

Remove uma memória pelo identificador, dentro do escopo do usuário.

### Request

```http
DELETE /memories/b2...?userId=u-42
```

| Parâmetro | Local | Obrigatório | Regra |
|-----------|-------|-------------|-------|
| `memoryId` | path | sim | trim, 1..200 caracteres |
| `userId` | query | sim | trim, 1..200 caracteres |

### Responses

**200 OK**:

```json
{ "removed": true }
```

**404 Not Found** — id inexistente, já removido ou de outro usuário:

```json
{
  "code": "MEMORY_NOT_FOUND",
  "message": "Memória não encontrada."
}
```

**400 Bad Request** — `memoryId` ou `userId` inválido:

```json
{
  "code": "INVALID_BODY",
  "message": "Corpo da requisição inválido.",
  "issues": [{ "path": "memoryId", "message": "memoryId não pode ser vazio.", "code": "too_small" }]
}
```

**500 Internal Server Error**:

```json
{
  "code": "INTERNAL_ERROR",
  "message": "Erro interno ao processar a requisição."
}
```

### Regras

- A remoção exige `id` **e** `user_id` correspondentes; é atômica no store.
- Tentar remover memória de outro usuário retorna o mesmo `404` de um id inexistente, sem revelar existência.
- `userId` no corpo não é aceito como alternativa à query.
- Remoção é idempotente no efeito: repetir nunca remove linha de outro usuário.

---

## Precedência e compatibilidade

1. Validação de formato (`400`) antes de qualquer acesso ao store.
2. Conteúdo sensível (`422`) antes de `remember`.
3. Remoção inexistente/cruzada (`404`) após `forget` retornar `false`.
4. Falha do store ou inesperada (`500`) por último, com mensagem genérica.

- `POST /chat` continua com o contrato `200 { answer, trace, metrics, conversationId }`.
- A API não adiciona métricas ao chat, não dispara aprendizado e não altera arena, bench, CLIs ou MCP.
- Corpo não JSON ou acima do limite é tratado pelo middleware global existente com `400 INVALID_BODY`.
