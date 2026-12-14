# Data Model: API HTTP de Memórias

**Feature**: `010-memories-http-api` | **Date**: 2026-12-11

Entidades derivadas da [spec](./spec.md). A feature reutiliza a tabela `memories` e a entidade `Memory` da feature 008; adiciona entrada de criação/listagem/remoção e o método `list` no store. Nenhuma coluna ou migração nova.

## Memory

Fato persistido sobre um usuário. É o mesmo tipo público já usado pelo chat e pelo aprendizado.

```ts
export interface Memory {
  id: string;
  userId: string;
  fact: string;
  createdAt: string;
}
```

| Campo | Tipo | Regra |
|-------|------|-------|
| `id` | `string` | único, gerado pelo servidor; nunca aceito do cliente |
| `userId` | `string` | 1..200 caracteres após trim; delimita todas as operações |
| `fact` | `string` | 1..500 caracteres após trim, uma única linha |
| `createdAt` | `string` | ISO-8601 gerado pelo servidor |
| `embedding` | `Float32Array(384)` | interno ao store, persistido como BLOB, nunca exposto |

- `embedding` existe apenas na linha SQLite; `Memory` não o carrega.
- A API devolve exatamente `id`, `userId`, `fact` e `createdAt`.
- O mesmo `Memory` é produzido pelo aprendizado automático da feature 009; não há distinção de origem.

## CreateMemoryInput

Entrada de `POST /memories`.

```ts
export interface CreateMemoryInput {
  userId: string;
  fact: string;
}
```

| Campo | Tipo | Regra | Falha |
|-------|------|-------|-------|
| `userId` | `string` | obrigatório, trim, 1..200 | `400 INVALID_BODY` |
| `fact` | `string` | obrigatório, trim, 1..500, sem `\n`/`\r` | `400 INVALID_BODY` |
| `fact` | conteúdo | recusado se `containsSecret` | `422 SENSITIVE_MEMORY_FACT` |

- `id` e `createdAt` nunca são lidos do corpo.
- Campos extras são ignorados pelo schema (`z.object` remove desconhecidos por padrão).
- O fato persistido é o resultado de `normalizeLearnedFact`, preservando caixa, acentos, espaços internos e idioma.

## ListMemoriesQuery

Entrada de `GET /memories`.

```ts
export interface ListMemoriesQuery {
  userId: string;
  limit?: number; // default 50, 1..200
}
```

| Campo | Origem | Regra | Falha |
|-------|--------|-------|-------|
| `userId` | query | obrigatório, trim, 1..200 | `400 INVALID_BODY` |
| `limit` | query | opcional, inteiro, 1..200; ausente → 50 | `400 INVALID_BODY` |

- `limit` fracionário, negativo, zero, não numérico, repetido como array ou acima de 200 falha.
- A listagem é textual: não usa embedding, score ou similaridade.

## DeleteMemoryQuery

Entrada de `DELETE /memories/:memoryId`.

```ts
export interface DeleteMemoryQuery {
  memoryId: string; // path param
  userId: string;   // query
}
```

| Campo | Origem | Regra | Falha |
|-------|--------|-------|-------|
| `memoryId` | path | obrigatório, trim, 1..200 | `400 INVALID_BODY` |
| `userId` | query | obrigatório, trim, 1..200 | `400 INVALID_BODY` |

- `userId` no corpo é ignorado/rejeitado; a remoção usa apenas a query.
- A remoção atinge somente a linha com `id` **e** `user_id` correspondentes.

## MemoryListResult (interno)

O store devolve apenas a lista; o controller monta o envelope público.

```ts
type MemoryListResult = Memory[];

// GET /memories → 200
interface ListMemoriesResponse {
  memories: Memory[];
}
```

- Lista vazia continua sendo `200 { "memories": [] }`.
- Ordem: `createdAt` decrescente; empate por `id` crescente.

## MemoryApiError

Envelope público de erro, reaproveitado do chat.

```ts
export type MemoryApiErrorCode =
  | "INVALID_BODY"
  | "INVALID_MEMORY_INPUT"
  | "SENSITIVE_MEMORY_FACT"
  | "MEMORY_NOT_FOUND"
  | "INTERNAL_ERROR";

export interface MemoryApiError {
  code: MemoryApiErrorCode;
  message: string;
  issues?: Array<{ path: string; message: string; code: string }>;
}
```

| Código | Status | Quando |
|--------|--------|--------|
| `INVALID_BODY` | `400` | zod falhou em corpo, query ou param |
| `INVALID_MEMORY_INPUT` | `400` | fato normalizado vazio no serviço |
| `SENSITIVE_MEMORY_FACT` | `422` | `containsSecret` detectou conteúdo sensível |
| `MEMORY_NOT_FOUND` | `404` | `memoryId` inexistente, já removido ou de outro usuário |
| `INTERNAL_ERROR` | `500` | falha do store ou inesperada |

- Nenhuma mensagem inclui `fact`, `userId`, `memoryId`, SQL ou detalhe interno.
- `MEMORY_NOT_FOUND` é idêntico para id desconhecido e id de outro usuário.

## Erros de domínio

```ts
export class InvalidMemoryError extends DomainError {
  constructor(message: string); // code: INVALID_MEMORY_INPUT
}

export class SensitiveMemoryError extends DomainError {
  constructor(); // code: SENSITIVE_MEMORY_FACT, mensagem genérica
}

export class MemoryNotFoundError extends DomainError {
  constructor(); // code: MEMORY_NOT_FOUND, mensagem genérica
}
```

- `InvalidMemoryError` já existe; ganha uso na fronteira HTTP.
- `SensitiveMemoryError` e `MemoryNotFoundError` são novas classes de domínio.
- O controller traduz classes para status; o serviço não conhece HTTP.

## MemoryStore.list

Extensão do contrato existente:

```ts
export interface MemoryStore {
  remember(userId: string, fact: string): Promise<RememberResult>;
  recall(userId: string, query: string): Promise<RecalledMemory[]>;
  forget(userId: string, memoryId: string): Promise<boolean>;
  forgetByFact(userId: string, fact: string): Promise<ForgetByFactResult>;
  list(userId: string, limit: number): Promise<Memory[]>;
}

export const DEFAULT_MEMORY_LIST_LIMIT = 50;
export const MAX_MEMORY_LIST_LIMIT = 200;
```

| Operação | Regra | Falha |
|----------|-------|-------|
| `list` | `userId` não vazio após trim | `InvalidMemoryError` |
| `list` | `limit` inteiro 1..200 | `InvalidMemoryError` |
| `list` | somente linhas do `userId` | — |
| `list` | ordem `created_at DESC, id ASC` | — |
| `list` | devolve `Memory[]` sem embedding | — |

## SQLite

Schema existente, sem alteração:

```sql
CREATE TABLE IF NOT EXISTS memories (
  id         TEXT PRIMARY KEY NOT NULL,
  user_id    TEXT NOT NULL CHECK (length(trim(user_id)) > 0),
  fact       TEXT NOT NULL CHECK (length(trim(fact)) > 0),
  embedding  BLOB NOT NULL CHECK (length(embedding) = 1536),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_memories_user_created
  ON memories(user_id, created_at);
```

Consulta nova:

```sql
SELECT id, user_id, fact, created_at
FROM memories
WHERE user_id = ?
ORDER BY created_at DESC, id ASC
LIMIT ?;
```

- Prepared statement com bind de `userId` e `limit`.
- Não seleciona `embedding`.
- Não faz DDL, migração, índice ou backfill.

## Transições de estado

```text
[inexistente] --POST fato novo--> [persistida] --DELETE id/userId--> [removida]
[inexistente] --POST duplicado--> [persistida existente] (created: false)
[persistida]  --DELETE desconhecido/outro usuário--> [persistida] (404)
```

- Criar nunca reativa uma memória removida; gera novo `id` se o fato voltar a ser criado.
- Remover é idempotente no efeito: repetir não afeta outros usuários nem cria estado inconsistente.

## Relacionamentos

- Um `userId` possui N `Memory`.
- `Memory` não referencia conversa, turno ou origem; o vínculo é apenas o `userId`.
- A API manual e o aprendizado automático compartilham a mesma tabela e o mesmo `MemoryStore`.
