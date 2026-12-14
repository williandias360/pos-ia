# Contract: SQLite Conversations Schema

**Feature**: `007-persistent-conversation` | **Type**: Database schema (`node:sqlite`)

## Purpose

Definir o schema idempotente, as constraints e as operações de persistência de conversas. O schema convive com `services`, `alerts`, `incidents` e `runbooks` no mesmo arquivo SQLite usado pelo `SqliteOpsStore`.

## Connection

```ts
import { DatabaseSync } from "node:sqlite";

const db = new DatabaseSync(path); // path ou ":memory:"
db.exec("PRAGMA foreign_keys = ON;");
```

- `DatabaseSync` é síncrono e pertence a um único processo.
- `":memory:"` é permitido e isolado por conexão.
- O caminho default é `resolve(process.cwd(), "data", "opspilot.db")`, resolvido por `resolveSqlitePath` com base em `OPSPILOT_DB`.
- O diretório pai é criado com `mkdirSync(..., { recursive: true })` antes de abrir o arquivo.
- Em produção, `SqliteOpsStore` e `SqliteConversationStore` podem usar conexões distintas para o mesmo arquivo; nos testes, uma conexão pode ser injetada em ambos.

## DDL

O DDL deve ser executado integralmente no construtor e ser seguro para repetição.

```sql
CREATE TABLE IF NOT EXISTS conversations (
  id         TEXT PRIMARY KEY NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
  id              TEXT PRIMARY KEY NOT NULL,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role            TEXT NOT NULL CHECK (role IN ('user','assistant')),
  content         TEXT NOT NULL CHECK (length(trim(content)) > 0),
  sequence        INTEGER NOT NULL CHECK (sequence > 0),
  created_at      TEXT NOT NULL,
  UNIQUE (conversation_id, sequence)
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation_sequence
  ON messages(conversation_id, sequence);
```

## Constraints

| Constraint | Tabela | Efeito |
|------------|--------|--------|
| `role IN ('user','assistant')` | `messages` | rejeita papel fora do domínio |
| `length(trim(content)) > 0` | `messages` | rejeita conteúdo vazio/só espaços |
| `sequence > 0` | `messages` | rejeita sequência inválida |
| `UNIQUE (conversation_id, sequence)` | `messages` | impede ordem duplicada na conversa |
| `REFERENCES conversations(id) ON DELETE CASCADE` | `messages` | impede mensagens órfãs |
| `CREATE ... IF NOT EXISTS` | ambas | boot repetível sem perda de dados |

Violações de `CHECK`/FK chegam como `ERR_SQLITE_ERROR`; o store as converte em `PersistenceError` na borda pública.

## Operations

### Create conversation

```sql
INSERT INTO conversations (id, created_at, updated_at) VALUES (?, ?, ?);
```

### Check conversation exists

```sql
SELECT 1 FROM conversations WHERE id = ? LIMIT 1;
```

### Next sequence

Executado dentro da transação de append:

```sql
SELECT COALESCE(MAX(sequence), 0) + 1 AS next FROM messages WHERE conversation_id = ?;
```

### Insert message

```sql
INSERT INTO messages (id, conversation_id, role, content, sequence, created_at)
VALUES (?, ?, ?, ?, ?, ?);
```

### Touch conversation

```sql
UPDATE conversations SET updated_at = ? WHERE id = ?;
```

### Last messages

```sql
SELECT id, conversation_id, role, content, sequence, created_at
FROM messages
WHERE conversation_id = ?
ORDER BY sequence DESC
LIMIT ?;
```

O store inverte o resultado para ordem crescente antes de devolver.

## Append Transaction

```text
1. SELECT 1 FROM conversations WHERE id = ? → se ausente: ConversationNotFoundError
2. BEGIN IMMEDIATE
3. SELECT COALESCE(MAX(sequence), 0) + 1
4. para cada mensagem: INSERT com sequence incremental
5. UPDATE conversations SET updated_at = ?
6. COMMIT
7. em erro: ROLLBACK; mensagens não ficam visíveis
```

- `BEGIN IMMEDIATE` serializa escritores e evita corrida na alocação de `sequence`.
- O append é tudo-ou-nada: falha em qualquer mensagem desfaz o turno inteiro.
- `messages` vazio não abre transação e devolve `[]`.

## Prepared Statements

| Operação | SQL estável |
|----------|-------------|
| criar conversa | `INSERT INTO conversations (...) VALUES (?,?,?)` |
| verificar conversa | `SELECT 1 FROM conversations WHERE id = ? LIMIT 1` |
| próxima sequência | `SELECT COALESCE(MAX(sequence),0)+1 FROM messages WHERE conversation_id = ?` |
| inserir mensagem | `INSERT INTO messages (...) VALUES (?,?,?,?,?,?)` |
| atualizar conversa | `UPDATE conversations SET updated_at = ? WHERE id = ?` |
| últimas mensagens | `SELECT ... FROM messages WHERE conversation_id = ? ORDER BY sequence DESC LIMIT ?` |

Regras:

- Nenhum valor de entrada em template string de SQL.
- `run()`/`get()`/`all()` recebem apenas parâmetros posicionais.
- Leitura de `DatabaseSync` devolve objetos `null-prototype`; o store mapeia para objetos de domínio comuns.
- Timestamps são strings ISO 8601; `sequence` é convertido para `number`.

## Idempotence and Legacy Data

- Um banco existente criado antes desta feature recebe apenas as duas tabelas e o índice.
- Nenhum `DROP`, `ALTER` ou seed é executado.
- `services`, `alerts`, `incidents`, `runbooks` e seus dados permanecem intactos.
- O seed operacional do `SqliteOpsStore` não é alterado; não há seed de conversas.

## `.gitignore`

O banco continua coberto por `data/`, já ignorado na raiz do projeto. Nenhum artefato de conversa é versionado.
