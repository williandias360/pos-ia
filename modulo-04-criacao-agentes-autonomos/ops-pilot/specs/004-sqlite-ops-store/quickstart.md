# Quickstart: Persistência Real de Operações

**Feature**: `004-sqlite-ops-store` | **Date**: 2026-12-02

Guia de validação end-to-end da persistência SQLite. Todos os cenários offline usam `":memory:"`; os cenários de arquivo usam um caminho temporário.

## Prerequisites

- Node.js 24 LTS e dependências instaladas (`npm install`).
- Nenhum banco externo, Postgres, `DATABASE_URL` ou `.env` é necessário.
- `node:sqlite` é built-in; não há dependência npm nova.
- Para inspecionar o arquivo manualmente, `sqlite3` é opcional.

---

## 1. Suíte determinística (offline)

```bash
npm run typecheck
npm test
```

Expected:

- `tsc --noEmit` sem erros.
- `node:test` com 119 testes passando, incluindo `src/tests/sqlite-store.test.ts`, `src/tests/sqlite-constraints.test.ts`, `src/tests/incident-tools.test.ts`, `src/tests/runbook-tool.test.ts`, `src/tests/tool-descriptions.test.ts`, `src/tests/in-memory-store.test.ts` e as tools existentes sobre `":memory:"`.
- Nenhum arquivo em `data/` é criado pela suíte.

Cobertura mínima esperada:

| Cenário | Resultado esperado |
|---------|--------------------|
| `":memory:"` recém-criado | 5 serviços, 6 alertas, 1 incidente aberto, 3 runbooks |
| abrir incidente | `status=open`, `resolvedAt=null`, `summary=null` |
| resolver incidente | `status=resolved`, `resolvedAt` preenchido |
| resolver novamente | `INCIDENT_ALREADY_RESOLVED` |
| `listIncidents("open")` | somente abertos |
| `listIncidents("resolved")` | somente resolvidos |
| `listIncidents("all")` | abertos + resolvidos |
| `listIncidents()` no store | conjunto completo (compatibilidade) |
| `list_incidents` sem `status` | somente `open` |
| `consultar_runbook` checkout/payments/auth | runbook encontrado por ID e por nome |
| `consultar_runbook` search | `RUNBOOK_NOT_FOUND` |
| `consultar_runbook` serviço inexistente | `SERVICE_NOT_FOUND` |
| insert com `severity='bogus'` | `CHECK constraint failed` |
| `resolved` sem `resolved_at` | `CHECK constraint failed` |
| `open` com `resolved_at` | `CHECK constraint failed` |
| FK de serviço inexistente | `FOREIGN KEY constraint failed` |
| DDL executado duas vezes | sem erro e sem perda de dados |

---

## 2. Persistência entre instâncias (offline)

Use um diretório temporário para não sujar o repositório:

```bash
export OPSPILOT_DB="/tmp/opspilot-quickstart/opspilot.db"
rm -rf /tmp/opspilot-quickstart

node --import tsx --input-type=module -e '
  import { SqliteOpsStore } from "./src/store/sqlite-ops-store.ts";
  const a = new SqliteOpsStore({ path: process.env.OPSPILOT_DB });
  console.log("seed:", (await a.listIncidents("all")).length);
  await a.openIncident({ title: "Teste quickstart", service: "Checkout", severity: "high" });
  await a.resolveIncident("inc-001");
  const b = new SqliteOpsStore({ path: process.env.OPSPILOT_DB });
  console.log((await b.listIncidents("all")).map((i) => `${i.id}:${i.status}`).join(","));
'
```

Expected:

```text
seed: 1
inc-001:resolved,inc-002:open
```

Reabrir uma terceira instância não recria o seed nem duplica o incidente.

---

## 3. Servidor runtime com SQLite

```bash
export OPSPILOT_DB="/tmp/opspilot-quickstart/opspilot.db"
npm run dev
```

Expected:

- Log `OpsPilot HTTP em http://localhost:3000`.
- O arquivo do banco é usado pelas tools do registry.
- Reiniciar o servidor preserva incidentes criados/resolvidos.

Em outro terminal, com credenciais OpenRouter configuradas:

```bash
curl -s -X POST http://localhost:3000/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"Liste os incidentes abertos e consulte o runbook do checkout."}' | jq
```

Expected:

- `200` com `answer`, `trace` e `metrics`.
- O trace inclui observações de `list_incidents` e/ou `consultar_runbook`.

---

## 4. Ferramentas e descrições

```bash
npm test -- --test-name-pattern "tool"
```

Expected:

- `list_incidents` retorna `open` por default.
- `consultar_runbook` retorna runbook para checkout/payments/auth.
- Toda tool tem descrição cobrindo finalidade, quando usar, quando não usar, campos, enums/limites e retorno/erros.
- Todo campo de entrada tem `.describe()`.

Referência: [`contracts/tools.md`](./contracts/tools.md).

---

## 5. Banco padrão e `.gitignore`

```bash
unset OPSPILOT_DB
rm -rf data/opspilot.db
node --import tsx --input-type=module -e '
  import { createSqliteOpsStore } from "./src/store/sqlite-runtime.ts";
  const store = createSqliteOpsStore();
  console.log((await store.listIncidents("all")).length);
'
git status --short
```

Expected:

- `data/opspilot.db` é criado.
- `git status --short` não lista `data/` nem o banco.
- `data/ops-store.json` legado deixa de ser fonte de verdade.

---

## 6. Validação de `CHECK` em `":memory:"`

O teste automatizado injeta a mesma conexão no store:

```ts
const db = new DatabaseSync(":memory:");
const store = new SqliteOpsStore({ connection: db });
assert.throws(
  () => db.prepare("INSERT INTO incidents (...) VALUES (...)").run(...),
  /CHECK constraint failed/,
);
```

Expected: o insert inválido falha no SQLite, mesmo contornando o zod e a API do store.

Referência: [`contracts/sqlite-schema.md`](./contracts/sqlite-schema.md).

---

## Out of scope

- Migração automática de `data/ops-store.json` para SQLite.
- Remoção física dos módulos legados Postgres/Sequelize.
- Múltiplos runbooks por serviço.
- Preenchimento de `summary` por ferramenta.
- Autenticação ou criptografia do banco local.
