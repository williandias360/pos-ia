# Contract: SQLite Schema

**Feature**: `004-sqlite-ops-store` | **Type**: Database schema (`node:sqlite`)

## Purpose

Definir o schema idempotente, as constraints e as regras de acesso usadas por `SqliteOpsStore`. O banco é criado pela aplicação na construção do store, sem migração separada.

## Connection

```ts
import { DatabaseSync } from "node:sqlite";

const db = new DatabaseSync(path); // path ou ":memory:"
db.exec("PRAGMA foreign_keys = ON;");
```

- `DatabaseSync` é síncrono e pertence a um único processo.
- `":memory:"` é permitido e isolado por conexão.
- O caminho default é `resolve(process.cwd(), "data", "opspilot.db")`.
- O diretório pai é criado com `mkdirSync(..., { recursive: true })`.

## DDL

O DDL deve ser executado integralmente no construtor e ser seguro para repetição.

```sql
CREATE TABLE IF NOT EXISTS services (
  id          TEXT PRIMARY KEY NOT NULL,
  name        TEXT NOT NULL UNIQUE,
  criticality TEXT NOT NULL CHECK (criticality IN ('low','medium','high','critical')),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS alerts (
  id          TEXT PRIMARY KEY NOT NULL,
  service_id  TEXT NOT NULL REFERENCES services(id),
  title       TEXT NOT NULL,
  severity    TEXT NOT NULL CHECK (severity IN ('low','medium','high','critical')),
  status      TEXT NOT NULL CHECK (status IN ('firing','resolved')),
  created_at  TEXT NOT NULL,
  resolved_at TEXT,
  CHECK (
    (status = 'resolved' AND resolved_at IS NOT NULL) OR
    (status = 'firing'   AND resolved_at IS NULL)
  )
);

CREATE TABLE IF NOT EXISTS incidents (
  id          TEXT PRIMARY KEY NOT NULL,
  title       TEXT NOT NULL,
  service_id  TEXT NOT NULL REFERENCES services(id),
  severity    TEXT NOT NULL CHECK (severity IN ('low','medium','high','critical')),
  status      TEXT NOT NULL CHECK (status IN ('open','resolved')),
  opened_at   TEXT NOT NULL,
  resolved_at TEXT,
  summary     TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  CHECK (
    (status = 'resolved' AND resolved_at IS NOT NULL) OR
    (status = 'open'     AND resolved_at IS NULL)
  )
);

CREATE TABLE IF NOT EXISTS runbooks (
  id         TEXT PRIMARY KEY NOT NULL,
  service_id TEXT NOT NULL UNIQUE REFERENCES services(id),
  title      TEXT NOT NULL,
  content    TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_alerts_status       ON alerts(status);
CREATE INDEX IF NOT EXISTS idx_alerts_service      ON alerts(service_id);
CREATE INDEX IF NOT EXISTS idx_incidents_status    ON incidents(status);
CREATE INDEX IF NOT EXISTS idx_incidents_service   ON incidents(service_id);
CREATE INDEX IF NOT EXISTS idx_incidents_opened_at ON incidents(opened_at);
```

## Constraints

| Constraint | Tabela(s) | Efeito |
|------------|-----------|--------|
| `criticality IN (...)` | `services` | rejeita tier inválido |
| `severity IN (...)` | `alerts`, `incidents` | rejeita severidade inválida |
| `status IN ('firing','resolved')` | `alerts` | rejeita status inválido |
| `status IN ('open','resolved')` | `incidents` | rejeita status inválido |
| `status`/`resolved_at` | `alerts`, `incidents` | impede estado inconsistente |
| `REFERENCES services(id)` | `alerts`, `incidents`, `runbooks` | impede órfãos |
| `UNIQUE` em `services.name` | `services` | impede nomes duplicados |
| `UNIQUE` em `runbooks.service_id` | `runbooks` | um runbook por serviço |

Violações de `CHECK`/FK chegam como `ERR_SQLITE_ERROR`; o store as converte em `PersistenceError` na borda pública.

## Seed

```text
1. CREATE TABLE/INDEX IF NOT EXISTS
2. SELECT COUNT(*) FROM services
3. se count = 0:
     BEGIN IMMEDIATE
     INSERT serviços → alertas → incidentes → runbooks
     COMMIT
   senão: não escreve nada
4. em erro: ROLLBACK e PersistenceError
```

- O seed usa sempre prepared statements.
- IDs fixos permitem asserções determinísticas.
- Reiniciar o processo não duplica nem reseta dados existentes.
- `seed: false` no construtor pula o passo 3 para testes de schema vazio.

## Prepared Statements

| Operação | SQL estável |
|----------|-------------|
| listar alertas (all) | `SELECT ... FROM alerts ORDER BY created_at ASC` |
| listar alertas (firing/resolved) | mesma query + `WHERE status = ?` |
| buscar serviço | `SELECT ... FROM services WHERE id = ? OR name = ? LIMIT 1` |
| abrir incidente | `INSERT INTO incidents (...) VALUES (?,?,?,?,?,?,?,?,?,?)` |
| buscar incidente | `SELECT ... FROM incidents WHERE id = ?` |
| resolver incidente | `UPDATE incidents SET status = 'resolved', resolved_at = ?, updated_at = ? WHERE id = ?` |
| listar incidentes (all/open/resolved) | `SELECT ... FROM incidents [WHERE status = ?] ORDER BY opened_at ASC` |
| buscar runbook | `SELECT r.* FROM runbooks r JOIN services s ON s.id = r.service_id WHERE s.id = ? OR s.name = ? LIMIT 1` |

Regras:

- Nenhum valor de entrada em template string de SQL.
- Variações de filtro usam queries estáticas distintas, não interpolação de `WHERE`.
- `run()` recebe apenas parâmetros posicionais/nomeados.
- Leitura de `DatabaseSync` devolve objetos `null-prototype`; o store mapeia para objetos de domínio comuns.

## .gitignore

```gitignore
data/
```

O banco default, WAL/SHM e artefatos locais ficam fora do versionamento.
