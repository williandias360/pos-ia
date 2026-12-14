# Contract: SQLite `memories` Schema

**Feature**: `008-semantic-memory` | **Date**: 2026-12-09

## DDL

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

- Executado na inicialização do `SqliteMemoryStore`, de forma idempotente.
- Não altera nem remove tabelas existentes (`services`, `alerts`, `incidents`, `runbooks`, `conversations`, `messages`).
- Mesmo banco e mesmo resolvedor de caminho do `SqliteOpsStore`: `OPSPILOT_DB`, default `./data/opspilot.db`, `":memory:"` aceito.
- `PRAGMA foreign_keys = ON` é aplicado por consistência, embora `memories` não tenha FK nesta iteração.

## Columns

| Coluna | Tipo | Regra |
|--------|------|-------|
| `id` | `TEXT` | PK, gerado por `randomUUID()` ou injetado; único |
| `user_id` | `TEXT` | `NOT NULL`, `CHECK` de trim não vazio |
| `fact` | `TEXT` | `NOT NULL`, `CHECK` de trim não vazio |
| `embedding` | `BLOB` | `NOT NULL`, exatamente 1536 bytes (384 × float32) |
| `created_at` | `TEXT` | `NOT NULL`, ISO-8601 |

## Embedding Encoding

- `Float32Array(384)` serializado em little-endian.
- 384 × 4 bytes = 1536 bytes.
- A serialização copia os valores para um buffer próprio (`Buffer.alloc(1536)`), evitando `byteOffset`/alinhamento do buffer original.
- A desserialização valida:
  - blob é `Uint8Array`/`Buffer` com exatamente 1536 bytes;
  - todos os 384 valores são finitos.
- Violação vira `MemoryIntegrityError`, nunca é ignorada.

## Prepared Statements

Todas as queries usam `prepare(...)` com parâmetros posicionais. Nenhum valor é concatenado no SQL.

```ts
// existence check (recall short-circuit)
db.prepare("SELECT 1 AS found FROM memories WHERE user_id = ? LIMIT 1").get(userId);

// load user's memories for dedup/recall
db.prepare(
  "SELECT id, user_id, fact, embedding, created_at FROM memories WHERE user_id = ?"
).all(userId);

// insert
db.prepare(
  "INSERT INTO memories (id, user_id, fact, embedding, created_at) VALUES (?, ?, ?, ?, ?)"
).run(id, userId, fact, blob, createdAt);

// forget
db.prepare("DELETE FROM memories WHERE id = ? AND user_id = ?").run(memoryId, userId);
```

## Transactions

### `remember`

```text
embedding = await provider.embed(fact)   // fora da transação
BEGIN IMMEDIATE
  rows = SELECT ... WHERE user_id = ?
  duplicate = findMostSimilar(rows, embedding)
  if duplicate.score > 0.92:
    COMMIT
    return { memory: duplicate.memory, created: false }
  INSERT ...
COMMIT
return { memory: newMemory, created: true }
```

- `ROLLBACK` em qualquer erro dentro da transação.
- `BEGIN IMMEDIATE` serializa escritas concorrentes do mesmo banco.
- A geração do embedding nunca segura a transação.

### `recall`

- Leitura sem transação explícita.
- Curto-circuito de existência antes do embedding.
- Uma leitura subsequente carrega as linhas para calcular scores.

### `forget`

- `DELETE` atômico com `changes` para determinar o retorno booleano.

## Idempotency and Coexistence

- Construir `SqliteMemoryStore` duas vezes no mesmo arquivo não recria nem apaga dados.
- Construir `SqliteOpsStore` e `SqliteConversationStore` no mesmo arquivo preserva operações e conversas.
- `":memory:"` cria um banco isolado por conexão; duas instâncias não compartilham memórias.

## Path Resolution

Reutiliza `resolveSqlitePath` de `src/store/sqlite-ops-store.ts`:

- `path` explícito quando fornecido;
- `OPSPILOT_DB` no runtime;
- default `./data/opspilot.db`;
- `":memory:"` literal.

## Out of Scope

- Migração de memórias antigas.
- Busca vetorial nativa (`sqlite-vec`).
- Índice por embedding ou quantização.
- Tabela de usuários e FK para usuário.
- Expiração, TTL ou limite de memórias por usuário.
