# Quickstart: Status de Provedores Externos

**Feature**: `005-provider-status-tool` | **Date**: 2026-12-03

Guia de validação da ferramenta `check_provider_status`. Toda validação automatizada roda **offline**, com `fetch` falso injetado. A consulta real à rede é opcional e fica fora da suíte.

---

## Prerequisites

- Node.js 24 LTS e dependências instaladas (`npm install`).
- Nenhuma chave, token, `.env` ou variável de ambiente é necessária.
- `fetch` e `AbortSignal.timeout` são nativos; não há dependência npm nova.
- Acesso à internet é necessário apenas no cenário manual opcional (seção 4).

---

## 1. Suíte e typecheck

```bash
npm run typecheck
npm test
```

Expected:

- `tsc --noEmit` sem erros.
- 141 testes passam, incluindo `src/tests/provider-status.test.ts`, `src/tests/provider-status-tool.test.ts` e `src/tests/tool-descriptions.test.ts`.
- Nenhum teste acessa a rede real.
- `tool-descriptions.test.ts` valida as seis regras para todas as tools e o contrato de linha única da nova tool.

---

## 2. Sucesso e falha com `fetch` falso (offline)

Execute um script curto que injeta um `fetch` falso e imprime a saída do serviço e da tool:

```bash
node --import tsx --input-type=module -e '
  import { createAgentTools } from "./src/agents/tools.ts";
  import { SqliteOpsStore } from "./src/store/sqlite-ops-store.ts";

  const fakeFetch = async () => ({
    status: 200,
    ok: true,
    json: async () => ({
      status: { indicator: "none", description: "All Systems Operational" },
    }),
  });

  const store = new SqliteOpsStore({ path: ":memory:" });
  const tools = createAgentTools(store, { providerStatusFetch: fakeFetch });
  const tool = tools.find((t) => t.name === "check_provider_status");
  console.log(await tool.invoke({}));
  console.log(await tool.invoke({ provider: "cloudflare" }));
  store.close();
'
```

Expected:

```text
GitHub: none — All Systems Operational
Cloudflare: none — All Systems Operational
```

Variações que devem ser cobertas pelos testes (e podem ser reproduzidas trocando o fake):

| Fake | Saída esperada |
|------|----------------|
| `fetch` rejeita com `TimeoutError` nas duas tentativas | `Não foi possível consultar o status do GitHub: tempo esgotado (5s) após 2 tentativas.` |
| `fetch` rejeita com erro de rede nas duas tentativas | `Não foi possível consultar o status do GitHub: falha de rede após 2 tentativas.` |
| `fetch` responde `503` nas duas tentativas | `Não foi possível consultar o status do GitHub: HTTP 503 após 2 tentativas.` |
| `fetch` responde `404` | `Não foi possível consultar o status do GitHub: HTTP 404.` |
| `fetch` responde 200 com JSON inválido ou sem `status.indicator` | `Não foi possível consultar o status do GitHub: resposta inválida.` |

Em todos os casos acima, a tool **retorna string** e não lança exceção.

---

## 3. Validação de fronteira

```bash
node --import tsx --input-type=module -e '
  import { createAgentTools } from "./src/agents/tools.ts";
  import { SqliteOpsStore } from "./src/store/sqlite-ops-store.ts";

  const store = new SqliteOpsStore({ path: ":memory:" });
  const tool = createAgentTools(store, {
    providerStatusFetch: async () => { throw new Error("não deveria ser chamado"); },
  }).find((t) => t.name === "check_provider_status");

  try {
    await tool.invoke({ provider: "aws" });
  } catch (error) {
    console.log("rejeitado antes da rede:", Boolean(error));
  }
  store.close();
'
```

Expected: `rejeitado antes da rede: true` — o zod rejeita `aws` e o fake fetch nunca é chamado.

---

## 4. Consulta real (opcional, manual)

Fora da suíte automatizada, é possível conferir os endpoints públicos:

```bash
node --import tsx --input-type=module -e '
  import { createAgentTools } from "./src/agents/tools.ts";
  import { SqliteOpsStore } from "./src/store/sqlite-ops-store.ts";

  const store = new SqliteOpsStore({ path: ":memory:" });
  const tool = createAgentTools(store).find((t) => t.name === "check_provider_status");
  console.log(await tool.invoke({ provider: "github" }));
  console.log(await tool.invoke({ provider: "cloudflare" }));
  store.close();
'
```

Expected:

- Uma linha por provedor, por exemplo `GitHub: none — All Systems Operational`.
- Se a rede estiver indisponível, uma linha de erro legível em vez de exceção na tool.
- Este cenário depende de internet e não deve ser adicionado à suíte de testes.

---

## 5. Registro e descrição da ferramenta

```bash
node --import tsx --input-type=module -e '
  import { createAgentTools } from "./src/agents/tools.ts";
  import { SqliteOpsStore } from "./src/store/sqlite-ops-store.ts";
  const store = new SqliteOpsStore({ path: ":memory:" });
  const tool = createAgentTools(store).find((t) => t.name === "check_provider_status");
  console.log(tool.name);
  console.log(tool.description);
  console.log(Object.keys(tool.schema.shape));
  store.close();
'
```

Expected:

- Nome `check_provider_status`.
- Descrição cobre finalidade, quando usar, quando não usar, enum/default, limites e formato de retorno.
- Schema expõe apenas o campo `provider`.

---

## 6. Contratos de referência

- [`contracts/provider-status-tool.md`](./contracts/provider-status-tool.md) — serviço, schema, saída e códigos de erro.
- [`data-model.md`](./data-model.md) — tipos, validação e máquina de estados.
- [`research.md`](./research.md) — decisões de timeout, retry, validação e testes.
