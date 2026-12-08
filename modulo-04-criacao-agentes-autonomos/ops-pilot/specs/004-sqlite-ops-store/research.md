# Research: Persistência Real de Operações

**Feature**: `004-sqlite-ops-store`
**Date**: 2026-12-02
**Status**: Complete — no `NEEDS CLARIFICATION` remaining

## Context

O runtime atual monta as ferramentas sobre `InMemoryOpsStore`, com persistência opcional em `data/ops-store.json`. A feature troca a fonte de verdade por SQLite local, mantendo `OpsStore` como fronteira de domínio. O ambiente tem Node 24 LTS como alvo, TypeScript ESM strict, zod, express e `@langchain/*`; `node:sqlite` é built-in e não exige dependência npm.

## Decisions

### D-001 — `node:sqlite` com `DatabaseSync`

- **Decision**: usar `import { DatabaseSync } from "node:sqlite"` e uma conexão síncrona por instância de `SqliteOpsStore`.
- **Rationale**: é o mecanismo nativo do Node alvo, não adiciona dependência, expõe `prepare/run/get/all` com parâmetros nomeados ou posicionais e mantém o volume do OpsPilot (poucos registros, processo único) simples.
- **Alternatives considered**: `better-sqlite3` (dependência nativa extra); Sequelize + `sqlite3` (mais camadas e dependências); arquivo JSON (sem constraints nem queries).

### D-002 — Resolução de caminho e ciclo de vida

- **Decision**: `OPSPILOT_DB` define o caminho; valor ausente ou só espaços usa `resolve(process.cwd(), "data", "opspilot.db")`. `":memory:"` é aceito literalmente. O diretório pai é criado com `mkdirSync(..., { recursive: true })` antes de abrir o arquivo.
- **Rationale**: replica a convenção já usada pelo seed JSON, permite testes isolados e mantém o banco fora do repositório.
- **Alternatives considered**: caminho absoluto fixo (inflexível); criar banco em `src/` (polui o código); exigir variável sempre (atrito desnecessário).

### D-003 — DDL idempotente com quatro tabelas

- **Decision**: executar no construtor `CREATE TABLE IF NOT EXISTS` e `CREATE INDEX IF NOT EXISTS` para `services`, `alerts`, `incidents` e `runbooks`. Ativar `PRAGMA foreign_keys = ON`.
- **Rationale**: a inicialização pode rodar em todo boot e em testes sem migração separada; `IF NOT EXISTS` evita erro em reinícios. FKs impedem órfãos.
- **Alternatives considered**: `sequelize.sync()` (remove a dependência); arquivo de migração (complexidade desnecessária para o escopo); recriar tabelas a cada boot (perda de dados).

### D-004 — `CHECK` para domínios fechados e consistência

- **Decision**: usar `CHECK (criticality IN (...))`, `CHECK (severity IN (...))`, `CHECK (status IN (...))` e `CHECK ((status='resolved' AND resolved_at IS NOT NULL) OR (status='open' AND resolved_at IS NULL))`. Para alertas, `firing` exige `resolved_at IS NULL`.
- **Rationale**: o banco vira a última linha de defesa mesmo se um chamador contornar o zod ou o store; valores `resolved` sempre têm data.
- **Alternatives considered**: validar apenas na aplicação (SQLite não protege inserts manuais); `ENUM` (SQLite não tem tipo enum nativo).

### D-005 — Seed determinístico transacional

- **Decision**: após o DDL, consultar `SELECT COUNT(*) FROM services`. Se zero, abrir transação, inserir serviços, alertas, incidentes e runbooks com prepared statements e confirmar. Em erro, rollback e propagação de erro de persistência.
- **Rationale**: primeiro boot funciona sem comando manual, reinícios preservam dados e testes `":memory:"` recebem o baseline de forma atômica.
- **Alternatives considered**: seed em todo boot com `INSERT OR REPLACE` (sobrescreveria mudanças do plantão); seed apenas via CLI (testes e servidor dependeriam de passo extra).

### D-006 — Filtro de incidentes: default do store vs. da tool

- **Decision**: `OpsStore.listIncidents(filter: IncidentFilter = "all")`; a tool `list_incidents` usa `status` default `"open"`.
- **Rationale**: o bench e verificações existentes chamam `listIncidents()` esperando o conjunto completo. Mudar o default do store quebraria esses fluxos. O default `open` é comportamento de ferramenta, conforme a spec.
- **Alternatives considered**: default `"open"` no store (quebra bench/verificações); duas assinaturas separadas (duplicação desnecessária).

### D-007 — Runbook e busca por ID ou nome

- **Decision**: tabela `runbooks` com `service_id UNIQUE` e `getRunbook(service)` que resolve o serviço por ID ou nome exato e faz join com o runbook. Retorna `undefined` quando o serviço existe sem runbook.
- **Rationale**: mantém a semântica de `getService` e permite à tool distinguir `SERVICE_NOT_FOUND` de `RUNBOOK_NOT_FOUND`.
- **Alternatives considered**: buscar direto em `runbooks.service_id` (não aceitaria nome); múltiplos runbooks por serviço (fora do escopo).

### D-008 — Mapeamento snake_case ↔ camelCase

- **Decision**: funções puras convertem cada linha para o tipo de domínio e normalizam timestamps como strings ISO. `summary` e `resolved_at` nulos viram `null`.
- **Rationale**: o schema SQL usa nomes idiomáticos; o domínio mantém o contrato TypeScript existente. Funções puras são testáveis sem banco.
- **Alternatives considered**: usar camelCase nas colunas (foge do padrão SQL e exige quoting); retornar linhas do driver (vaza detalhes e protótipos `null`).

### D-009 — Composição e fronteira do mock

- **Decision**: criar `createSqliteOpsStore` em `src/store/sqlite-runtime.ts` e usá-la em `src/http/server.ts` e `src/arena.ts`. `src/services/bench-service.ts` e testes de bench continuam com `InMemoryOpsStore`; testes de tools usam `SqliteOpsStore(":memory:")`.
- **Rationale**: cumpre “composição injeta o SqliteOpsStore” sem tornar o bench dependente de disco e preserva cenários reproduzíveis.
- **Alternatives considered**: usar SQLite no bench (estado/IO podem variar); singleton global (dificulta testes e injeção).

### D-010 — Seam de teste para `CHECK`

- **Decision**: aceitar `connection?: DatabaseSync` em `SqliteOpsStoreOptions`; quando ausente, a store cria a conexão a partir do caminho. Testes de `CHECK` injetam uma conexão `":memory:"` e executam inserts inválidos diretamente.
- **Rationale**: `":memory:"` pertence à conexão; sem o seam seria impossível inspecionar o mesmo banco em outro objeto. A injeção é explícita e restrita a testes.
- **Alternatives considered**: expor o `DatabaseSync` como propriedade pública (quebra encapsulamento); usar arquivo temporário para todo teste de CHECK (mais lento e com limpeza).

### D-011 — Erros de persistência

- **Decision**: manter os erros de domínio atuais e adicionar `RunbookNotFoundError` (`RUNBOOK_NOT_FOUND`). Falhas inesperadas do SQLite são encapsuladas em `PersistenceError` (`PERSISTENCE_ERROR`) na borda do store, sem expor SQL bruto.
- **Rationale**: as tools já serializam `DomainError` em `{ok:false, error}`; o agente vê um código estável. Detalhes de driver ficam nos logs internos, não na observação.
- **Alternatives considered**: deixar `ERR_SQLITE_ERROR` cru (instável e vaza detalhes); engolir erro silenciosamente (perda de diagnóstico).

### D-012 — Descrições pelas seis regras

- **Decision**: centralizar as seis regras no contrato de tools e cobri-las com teste: (1) finalidade; (2) quando usar; (3) quando não usar/alternativa; (4) `.describe()` em todo campo; (5) enums e limites explícitos; (6) formato de retorno e erros.
- **Rationale**: transforma uma orientação subjetiva em critério verificável. Corrige especificamente `open_incident`, que hoje não diz quando usar nem quando preferir `resolve_incident`/`list_alerts`.
- **Alternatives considered**: revisão manual apenas (regride); descrições genéricas (não ajudam o modelo a escolher a tool).

### D-013 — Estratégia de testes

- **Decision**: `src/tests/sqlite-store.test.ts` cobre seed, contagens, abertura/listagem/resolução, filtros, persistência entre instâncias em arquivo temporário, idempotência do DDL e violações de `CHECK`. `src/tests/tool-descriptions.test.ts` valida as seis regras. `src/tests/store.test.ts` passa a usar `SqliteOpsStore(":memory:")` para as tools existentes; testes de `InMemoryOpsStore` permanecem onde são necessários ao bench.
- **Rationale**: separa persistência de tools, mantém testes rápidos e prova os invariantes no nível certo.
- **Alternatives considered**: um único arquivo de teste (difícil isolar falhas); testar apenas via HTTP (não cobre schema/CHECK).

### D-014 — `.gitignore` e legado

- **Decision**: adicionar `data/` ao `.gitignore` da raiz do projeto. Os caminhos Postgres/Sequelize e o seed JSON deixam de ser usados pelo runtime, mas a remoção física fica fora desta feature.
- **Rationale**: evita versionar banco e arquivos locais sem aumentar o diff com uma remoção ampla. A constitution marca SQLite como persistência obrigatória; a limpeza do legado pode ser uma tarefa futura.
- **Alternatives considered**: remover `src/models/**` e dependências agora (aumenta risco e escopo); manter `data/ops-store.json` versionado (fonte de verdade ambígua).

## Resolved Unknowns

| Unknown | Resolution |
|---------|------------|
| Como persistir sem ORM? | `node:sqlite` `DatabaseSync` com prepared statements (D-001). |
| Onde fica o banco e como resolver o caminho? | `OPSPILOT_DB`, default `./data/opspilot.db`, `":memory:"` suportado (D-002). |
| Como garantir schema repetível? | `CREATE ... IF NOT EXISTS` no construtor + `PRAGMA foreign_keys` (D-003). |
| Como impedir valores inválidos no banco? | `CHECK` para enums e consistência `status`/`resolved_at` (D-004). |
| Quando aplicar o seed? | Somente com `services` vazia, em transação (D-005). |
| Qual o default de `listIncidents`? | Store `all`; tool `open` (D-006). |
| Como distinguir runbook ausente de serviço ausente? | `getRunbook` resolve serviço primeiro; erros distintos (D-007). |
| Como testar `CHECK` em `":memory:"`? | Injeção de `DatabaseSync` no construtor (D-010). |
| Como manter bench reproduzível? | `InMemoryOpsStore` com ID/relógio injetados (D-009). |
| Como verificar as seis regras das tools? | Teste automatizado sobre `description` e schema zod (D-012, D-013). |
