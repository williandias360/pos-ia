# Implementation Plan: Persistência Real de Operações

**Branch**: `004-sqlite-ops-store` | **Date**: 2026-12-02 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/004-sqlite-ops-store/spec.md`

## Summary

Substituir o mock como fonte de verdade do runtime por um `SqliteOpsStore` em `src/store/sqlite-ops-store.ts`, implementado sobre `node:sqlite` (`DatabaseSync`). O store cria quatro tabelas idempotentes (`services`, `alerts`, `incidents`, `runbooks`), aplica seed determinístico apenas em banco vazio, usa prepared statements em todas as queries e impõe `CHECK` nos domínios fechados. A interface `OpsStore` ganha filtro de incidentes e consulta de runbook. As ferramentas passam a expor `list_incidents` e `consultar_runbook`, com descrições revisadas pelas seis regras. O servidor HTTP e a arena injetam o store SQLite; o bench e os testes continuam com `InMemoryOpsStore`/`":memory:"` para determinismo.

## Technical Context

**Language/Version**: Node.js 24 LTS, TypeScript ESM com `strict: true`

**Primary Dependencies**: `node:sqlite` (`DatabaseSync`, built-in), `zod` 3.23, `@langchain/core` 0.3.80, `@langchain/langgraph` 0.2.74, `@langchain/openai` 0.4.9, `express` 4.21; `node:test` via `tsx`. Nenhuma dependência npm nova.

**Storage**: SQLite local via `node:sqlite`. Caminho em `OPSPILOT_DB`; default `./data/opspilot.db`; `":memory:"` nos testes. Quatro tabelas: `services`, `alerts`, `incidents`, `runbooks`.

**Testing**: `node:test` com `SqliteOpsStore` em `":memory:"`, conexão `DatabaseSync` injetada para testar `CHECK` diretamente e diretório temporário para provar persistência entre instâncias. Testes de tools existentes migram para `":memory:"`; bench continua com `InMemoryOpsStore`.

**Target Platform**: Serviço Node.js em Linux; processo único, banco local no mesmo host.

**Project Type**: Projeto único, web service (API HTTP) e CLIs (`arena`, `bench`, `seed`) sobre a biblioteca de agentes existente.

**Performance Goals**: Consultas locais síncronas sub-milissegundo para o volume do cenário; inicialização idempotente sem varredura completa além da checagem de seed. Sem meta de throughput nesta iteração.

**Constraints**: DDL idempotente; toda query com prepared statement; zero SQL concatenado; `CHECK` em `criticality`, `severity`, `status` e consistência `status`/`resolved_at`; seed apenas quando o banco está vazio; `data/` fora do Git; nenhum segredo no banco.

**Scale/Scope**: 5 serviços, 6 alertas, 1 incidente aberto e 3 runbooks no seed; volume operacional pequeno; uma implementação persistente (`SqliteOpsStore`) e um mock (`InMemoryOpsStore`) restrito a testes/bench.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Princípio | Status | Evidência |
|-----------|--------|-----------|
| Camadas explícitas | PASS | `SqliteOpsStore` fica em `src/store` e implementa o contrato `OpsStore`. Controllers/services/agentes continuam dependendo da interface; IO fica no store e na composição. |
| Validações na fronteira | PASS | `list_incidents` e `consultar_runbook` validam entrada com zod; o store recebe tipos de domínio já validados. |
| Erros são domínios | PASS | Erros existentes (`ServiceNotFoundError`, `IncidentNotFoundError`, `IncidentAlreadyResolvedError`) são mantidos; `RunbookNotFoundError` é adicionado; falhas de SQLite viram erro de persistência claro. |
| Teste é parte da tarefa | PASS | Cada requisito tem cenário de teste em `src/tests/**`: seed, persistência, filtros, `CHECK`, tools e descrições. |
| Segurança por padrão | PASS | Nenhum segredo novo; SQL usa parâmetros; `data/` no `.gitignore`; erros não expõem SQL bruto nem caminhos internos ao agente. |
| Spec antes de código | PASS | `spec.md` aprovada e este plano antecedem a implementação. |
| Pequeno e reversível | PASS | Mudanças concentradas em `src/store`, `src/agents/tools.ts`, composição de runtime e testes; banco novo convive com o mock sem alterar estratégias. |
| Funções puras | PASS | Mapeamento linha→domínio, normalização de filtros e validação de descrições são funções puras; IO síncrono fica encapsulado no store. |
| Persistência local em SQLite | PASS | `node:sqlite` com `DatabaseSync`, DDL idempotente, prepared statements, `CHECK` e `":memory:"` nos testes. |

Nenhuma violação; `Complexity Tracking` fica vazio.

### Re-check pós-design (Phase 1)

Após gerar `research.md`, `data-model.md`, `contracts/` e `quickstart.md`, os gates foram reavaliados:

| Gate | Resultado | Observação |
|------|-----------|------------|
| Camadas explícitas | PASS | Contrato `OpsStore` mantém o domínio isolado; a composição escolhe SQLite apenas na borda de runtime. |
| Validações na fronteira | PASS | Schemas zod das tools e filtros documentados em `contracts/tools.md`. |
| Erros são domínios | PASS | Códigos `RUNBOOK_NOT_FOUND`, `SERVICE_NOT_FOUND` e `PERSISTENCE_ERROR` mapeados. |
| Teste é parte da tarefa | PASS | Quickstart lista os cenários `":memory:"`, arquivo temporário e violações de `CHECK`. |
| Segurança por padrão | PASS | Contrato de SQL proíbe concatenação e exige parâmetros; `data/` ignorado. |
| Spec antes de código | PASS | Cada FR/SC tem artefato de design correspondente. |
| Pequeno e reversível | PASS | Bench e testes antigos preservados; migração de runtime é incremental. |
| Funções puras | PASS | Mapeadores e validadores são puros e testáveis sem banco. |
| Persistência local em SQLite | PASS | Schema e decisões de seed/prepared statements documentados em `contracts/sqlite-schema.md`. |

Sem violações. O design está pronto para `/speckit.tasks`.

## Phase Status

| Fase | Artefato | Status |
|------|----------|--------|
| 0 — Research | `research.md` | Completo; nenhum `NEEDS CLARIFICATION` |
| 1 — Design & Contracts | `data-model.md`, `contracts/ops-store.md`, `contracts/sqlite-schema.md`, `contracts/tools.md`, `quickstart.md` | Completo |
| 2 — Tasks | `tasks.md` | Pendente (`/speckit.tasks`) |

## Project Structure

### Documentation (this feature)

```text
specs/004-sqlite-ops-store/
├── plan.md                        # Este arquivo
├── research.md                    # Phase 0
├── data-model.md                  # Phase 1
├── quickstart.md                  # Phase 1
├── contracts/
│   ├── ops-store.md               # Contrato TypeScript do store
│   ├── sqlite-schema.md           # DDL, constraints e mapeamento
│   └── tools.md                   # Contrato das ferramentas e 6 regras
├── checklists/
│   └── requirements.md            # Gerado pelo /speckit.specify
└── tasks.md                       # Phase 2 (/speckit.tasks)
```

### Source Code (repository root)

```text
src/
├── agents/
│   ├── errors.ts                  # ALTERADO: RunbookNotFoundError / PersistenceError
│   └── tools.ts                   # ALTERADO: list_incidents, consultar_runbook, descrições
├── scripts/
│   └── seed.ts                    # ALTERADO (quando aplicável): seed SQLite
├── services/
│   ├── bench-service.ts           # PRESERVADO: InMemoryOpsStore determinístico
│   └── seed-service.ts            # ALTERADO: sumário/seed SQLite
├── store/
│   ├── ops-store.ts               # ALTERADO: IncidentFilter, Runbook, getRunbook, summary
│   ├── fixtures.ts                # ALTERADO: summary e runbooks de seed
│   ├── in-memory.ts               # ALTERADO: contrato novo, ainda restrito a testes/bench
│   ├── sqlite-ops-store.ts        # NOVO: implementação DatabaseSync
│   └── sqlite-runtime.ts          # NOVO: factory OPSPILOT_DB
├── http/
│   └── server.ts                  # ALTERADO: injeta SqliteOpsStore no registry
├── arena.ts                       # ALTERADO: usa SqliteOpsStore
├── bench.ts                       # PRESERVADO: bench em memória
├── index.ts                       # PRESERVADO: inicia servidor
└── tests/
    ├── sqlite-store.test.ts       # NOVO: seed, CRUD, filtros, persistência e CHECKs
    ├── tool-descriptions.test.ts  # NOVO: as 6 regras e .describe()
    ├── store.test.ts              # ALTERADO: tools sobre SqliteOpsStore ":memory:"
    ├── bench.test.ts              # PRESERVADO: InMemoryOpsStore
    └── ...                        # demais testes inalterados
```

**Structure Decision**: projeto único já existente. `src/store` concentra a persistência; `OpsStore` permanece a fronteira de domínio. A factory `sqlite-runtime.ts` lê `OPSPILOT_DB` e cria o store usado por HTTP/arena. `InMemoryOpsStore` continua em `src/store` apenas para testes e para o bench determinístico.

## Design Decisions

1. **Contrato `OpsStore` evolui sem quebrar chamadas**: `listIncidents(filter: IncidentFilter = "all")` preserva o comportamento atual de bench e verificações; a ferramenta `list_incidents` aplica default `"open"`. `getRunbook(service: string)` é adicionado para a nova tool.
2. **Domínio do incidente ganha `summary` anulável**: `Incident.summary: string | null`. `resolvedAt` continua no tipo e é persistido como `resolved_at`. Não há ferramenta para preencher `summary` nesta iteração.
3. **Schema idempotente e restritivo**: `CREATE TABLE IF NOT EXISTS` + `CREATE INDEX IF NOT EXISTS` no construtor. `PRAGMA foreign_keys = ON`. `CHECK` para enums e para a relação `status`/`resolved_at`; `REFERENCES services(id)` em alerts, incidents e runbooks.
4. **Seed transacional apenas em banco vazio**: verificar `SELECT COUNT(*) FROM services`; se zero, inserir fixtures em transação (`BEGIN IMMEDIATE`/`COMMIT`/`ROLLBACK`) com prepared statements. Reinícios não duplicam nem apagam dados.
5. **Mapeamento puro**: funções `rowToService`, `rowToAlert`, `rowToIncident`, `rowToRunbook` convertem `snake_case` para `camelCase`, preservando ISO strings. O store nunca devolve referências mutáveis do driver.
6. **Todas as queries preparadas**: statements fixos para `listAlerts` (três variantes), `getService`, `listIncidents` (três variantes), `getRunbook`, `insertIncident`, `resolveIncident` e seed. Nenhum valor entra em template string de SQL.
7. **Composição explícita**: `createSqliteOpsStore(env = process.env)` resolve `OPSPILOT_DB`, cria o diretório pai e devolve `SqliteOpsStore`. `src/http/server.ts` e `src/arena.ts` usam essa factory; `src/services/bench-service.ts` e testes usam `InMemoryOpsStore`.
8. **Runbooks determinísticos**: `rb-checkout`, `rb-payments` e `rb-auth` associados a `svc-checkout`, `svc-payments` e `svc-auth`, com título e conteúdo operacional. `consultar_runbook` aceita ID ou nome exato do serviço.
9. **Descrições pelas seis regras**: finalidade, quando usar, quando não usar, `.describe()` por campo, enums/limites explícitos e formato de retorno/erros. Um teste inspeciona `description` e o schema zod de cada tool.
10. **Teste de `CHECK` com conexão injetada**: `SqliteOpsStoreOptions.connection?: DatabaseSync` permite ao teste usar a mesma conexão `":memory:"` e tentar inserts inválidos diretamente. Em produção a store cria a conexão internamente.
11. **Legado Postgres/JSON**: a composição de runtime deixa de usá-los. A remoção física de `src/models/**`, `sequelize-store.ts` e do caminho `--database` fica fora desta feature para manter o diff reversível; a constitution já declara SQLite como persistência obrigatória.
12. **`data/` ignorado**: adicionar `data/` ao `.gitignore` da raiz do projeto, cobrindo `data/opspilot.db` e artefatos locais. O `data/ops-store.json` existente deixa de ser fonte de verdade.

## Complexity Tracking

> Nenhuma violação constitucional a justificar.
