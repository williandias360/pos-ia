# Quickstart: Núcleo de Raciocínio e Arena de Estratégias

**Feature**: `001-reasoning-strategies`
**Date**: 2026-11-30

Guia de validação end-to-end. Detalhes de contrato estão em `contracts/`; tipos e regras estão em `data-model.md`.

## Prerequisites

- Node.js 24 LTS and npm.
- Dependencies installed with `npm install`.
- For live arena runs: `OPENROUTER_API_KEY` and `OPENROUTER_MODEL` in `.env` or exported in the shell. Os scripts npm carregam `.env` automaticamente via `--env-file-if-exists=.env`.
- For the seed only: a reachable Postgres instance and `DATABASE_URL` exported.
- The offline test suite needs neither OpenRouter nor Postgres.

## 1. Static and offline validation

```bash
npm run typecheck
npm test
```

Expected:

- TypeScript strict check passes with no errors.
- `node:test` suite passes with zero network calls and without a database.
- Store and trace tests are deterministic across repeated runs.

## 2. Seed the demo scenario

Por padrão o seed grava `data/ops-store.json`, usado como base em memória pela arena e pelas tools. Não requer Postgres.

```bash
npm run seed
```

Expected output:

```text
Seed concluído.
Serviços: 5
Alertas: 6 (firing=3, resolved=3)
Incidentes: 1 (open=1, resolved=0)
Arquivo de seeds: /caminho/para/data/ops-store.json
```

O arquivo JSON é a fonte de leitura/escrita em memória: incidentes abertos ou resolvidos pelo modelo são persistidos nele. Rodar o seed novamente restaura o mesmo baseline e as mesmas contagens.

Para semear Postgres (opcional), exporte `DATABASE_URL` e use `--database`:

```bash
export DATABASE_URL="postgres://user:pass@localhost:5432/ops_pilot"
npm run seed -- --database
```

O caminho Postgres recusa `NODE_ENV=production` sem `--force`.

## 3. Run the arena with both strategies

```bash
export OPENROUTER_API_KEY="..."
export OPENROUTER_MODEL="..."
npm run arena -- "Priorize os alertas em disparo, abra incidentes para os críticos e resolva os que já foram tratados." --strategies react,plan-and-execute --max-iterations 8
```

Expected:

- Two sections, `=== react ===` and `=== plan-and-execute ===`.
- Each section prints `Resposta`, `Trace` and `Métricas`.
- Every `action` event names a tool and shows its arguments.
- `plan-and-execute` prints a `plan` event and never exceeds 8 steps.
- Metrics show `llmCalls` and `latencyMs`.

## 4. Validate iteration limits

```bash
npm run arena -- "Liste os alertas em disparo." --strategies react --max-iterations 1
```

Expected:

- The ReAct run stops at the configured limit.
- The answer states that the iteration limit was reached.
- The trace preserves the events produced before the stop.

```bash
npm run arena -- "Investigue os alertas." --strategies plan-and-execute --max-iterations 3
```

Expected:

- At most 3 plan steps are executed, even if the replanner proposes more.
- The answer reports any remaining work.

## 5. Validate failure behavior

```bash
npm run arena -- "Investigue." --strategies unknown-strategy
```

Expected: exit code `1`, no strategy runs, and the message lists `react` and `plan-and-execute`.

```bash
npm run arena -- "Investigue." --max-iterations 0
```

Expected: exit code `1` before any model call, with a clear limit error.

```bash
env -u OPENROUTER_API_KEY -u OPENROUTER_MODEL npm run arena -- "Investigue."
```

Expected: exit code `1` before any model call, with a message naming the missing configuration.

## 6. Validate the seed contents

```bash
psql "$DATABASE_URL" -c "select count(*) from services;"
psql "$DATABASE_URL" -c "select status, count(*) from alerts group by status;"
psql "$DATABASE_URL" -c "select count(*) from incidents where status = 'open';"
```

Expected: `5`, `firing=3`/`resolved=3`, `1`.

## Validation Matrix

| Scenario | Command | Expected |
|----------|---------|----------|
| Store behavior | `npm test` | Filtering, incident open/resolve, errors, seed counts |
| Trace formatting | `npm test` | Exact deterministic snapshots; empty/multiline handling |
| ReAct trace/metrics | `npm test` (scripted model) | Ordered events, tool action/observation, LLM count |
| Plan-and-Execute | `npm test` (scripted model) | One step per iteration, replanning, max 8 |
| Arena comparison | `npm run arena -- ...` | Both strategies on same objective, sections with trace/metrics |
| Seed idempotency | `npm run seed` twice | Same counts and IDs |
| Missing model config | `env -u ... npm run arena` | Fail before any call |
| Invalid strategy | `--strategies unknown-strategy` | Fail fast, list valid names |

## Notes

- Live model output may vary; determinism is guaranteed in tests by the scripted model and in the seed by fixed data.
- The in-memory store used by tools and the arena is always seeded from the same fixtures; the Postgres seed is for persistence and inspection.
- The arena prints to stdout only; domain code does not write logs.
- Os scripts npm `dev`, `arena`, `bench` e `seed` carregam `.env` automaticamente quando presente; `test` e `typecheck` permanecem herméticos. Nunca commite `.env` nem imprima seus valores.
