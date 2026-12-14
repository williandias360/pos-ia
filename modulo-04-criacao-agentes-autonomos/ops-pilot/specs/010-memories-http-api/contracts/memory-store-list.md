# Contract: `MemoryStore.list`

**Feature**: `010-memories-http-api` | **Date**: 2026-12-11

Extensão do contrato de memória da feature 008. Apenas leitura textual; não usa embeddings.

```ts
export const DEFAULT_MEMORY_LIST_LIMIT = 50;
export const MAX_MEMORY_LIST_LIMIT = 200;

export interface MemoryStore {
  remember(userId: string, fact: string): Promise<RememberResult>;
  recall(userId: string, query: string): Promise<RecalledMemory[]>;
  forget(userId: string, memoryId: string): Promise<boolean>;
  forgetByFact(userId: string, fact: string): Promise<ForgetByFactResult>;
  list(userId: string, limit: number): Promise<Memory[]>;
}
```

## Regras

| Item | Regra |
|------|-------|
| `userId` | não vazio após trim; até 200 na fronteira |
| `limit` | inteiro entre 1 e `MAX_MEMORY_LIST_LIMIT` |
| Escopo | somente linhas com `user_id = ?` |
| Ordem | `created_at DESC, id ASC` |
| Retorno | `Memory[]` com `id`, `userId`, `fact`, `createdAt` |
| Embedding | não selecionado, não desserializado, não exposto |
| Lista vazia | `[]`, sem erro |
| Falha de IO | `PersistenceError` (mensagem genérica) |

## SQLite

```sql
SELECT id, user_id, fact, created_at
FROM memories
WHERE user_id = ?
ORDER BY created_at DESC, id ASC
LIMIT ?;
```

- Prepared statement com dois binds, executado em cada chamada.
- Sem concatenação de string SQL.
- Sem alteração de schema, índice, coluna ou migração.
- O índice existente `idx_memories_user_created (user_id, created_at)` apoia o filtro/ordenação.

## Implementação de referência

```ts
async list(userId: string, limit: number): Promise<Memory[]> {
  return this.guard(() => {
    const safeUserId = normalizeRequired(userId, "userId");

    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_MEMORY_LIST_LIMIT) {
      throw new InvalidMemoryError("limit inválido.");
    }

    const rows = this.db
      .prepare(
        `SELECT id, user_id, fact, created_at
         FROM memories
         WHERE user_id = ?
         ORDER BY created_at DESC, id ASC
         LIMIT ?`,
      )
      .all(safeUserId, limit) as unknown as Array<{
        id: string;
        user_id: string;
        fact: string;
        created_at: string;
      }>;

    return rows.map((row) => ({
      id: row.id,
      userId: row.user_id,
      fact: row.fact,
      createdAt: row.created_at,
    }));
  });
}
```

## Fake de teste

`FakeMemoryStore.list(userId, limit)`:

- registra a chamada em `listCalls`;
- respeita `listFailure`;
- filtra por `userId`;
- ordena por `createdAt` decrescente e `id` crescente;
- aplica `slice(0, limit)`;
- devolve cópias de `Memory`.

## Invariantes

- `list` é puramente textual e determinística.
- `list` não altera dados.
- `list` nunca retorna memória de outro `userId`.
- `list` nunca retorna `embedding`, `score`, similaridade ou origem.
- `list` não substitui `recall`: o chat continua usando `recall` com score mínimo e limite 3.
