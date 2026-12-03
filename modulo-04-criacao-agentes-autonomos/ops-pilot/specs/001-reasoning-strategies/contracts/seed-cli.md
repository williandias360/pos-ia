# Contract: Seed CLI

**Feature**: `001-reasoning-strategies`
**Type**: Command-line interface

## Purpose

Populate the demo scenario and print a verifiable summary. By default the seed writes a deterministic JSON file used as the in-memory database by the arena and tools. Postgres remains available as an optional path.

## Usage

```bash
# Default: write data/ops-store.json (no database required)
npm run seed

# Optional: also seed Postgres (requires DATABASE_URL)
npm run seed -- --database
```

The command is added to `package.json` as:

```json
"seed": "tsx src/scripts/seed.ts"
```

## Prerequisites

- Default JSON path: none; the file is created under `data/ops-store.json`.
- Postgres path (`--database`): Postgres reachable from the process and `DATABASE_URL` exported, e.g. `postgres://user:pass@localhost:5432/ops_pilot`.
- O script npm do seed carrega `.env` automaticamente via `--env-file-if-exists=.env` quando presente; também é possível exportar as variáveis no shell ou CI.

## Behavior

### Default (JSON)

1. Build the fixed fixtures in memory.
2. Write `data/ops-store.json` (validated by zod on read).
3. Print the summary and the file path.
4. No database connection is opened.

### `--database` (Postgres)

1. Validate `DATABASE_URL`; fail with `DatabaseConfigError` if absent or empty.
2. Refuse to run when `NODE_ENV=production` unless an explicit `--force` flag is provided.
3. Open a Sequelize transaction.
4. Apply the schema with `sequelize.sync({ force: true })`.
5. Insert the fixed fixtures: 5 services, 6 alerts (3 `firing`, 3 `resolved`) and 1 open incident.
6. Commit and print the summary.
7. On any error, roll back and exit with code `1`.

## Output Format

```text
Seed concluído.
Serviços: 5
Alertas: 6 (firing=3, resolved=3)
Incidentes: 1 (open=1, resolved=0)
Arquivo de seeds: /caminho/para/data/ops-store.json
```

The `Arquivo de seeds` line is printed only for the JSON path.

## Exit Codes

| Code | Meaning |
|------|---------|
| `0` | Seed written/committed successfully |
| `1` | Missing/invalid configuration, production guard, database error or validation failure |

## Guarantees

- Deterministic: fixtures are hard-coded and timestamps are fixed.
- The JSON file is the base used by `InMemoryOpsStore` in the arena; new incidents opened or resolved by the model are persisted back to it.
- Re-running the JSON seed restores the same baseline counts and fixed IDs.
- Never prints `DATABASE_URL` or credentials.
- The mandated service/alert counts are stable: `services=5`, `alerts=6`, `firing=3`, `resolved=3`.
- The single open incident (`inc-001`) exists so `resolve_incident` can be demonstrated without changing the mandated counts.
