# OpsPilot

Copiloto de plantão que gerencia alertas e incidentes de produção. A API é um agente LangChain/LangGraph sobre OpenRouter.

## Stack

- Node.js 24 LTS
- TypeScript ESM com `strict: true`
- `zod` na fronteira (HTTP/CLI) para validar entrada e saída
- Testes com `node:test` via `tsx`
- Express com SQLite local via `node:sqlite` (`DatabaseSync`)

## Comandos

```bash
npm run dev      # tsx src/index.ts
npm run arena    # tsx src/arena.ts
npm run bench    # tsx src/bench.ts
npm run test     # node --import tsx --test "src/**/*.test.ts"
npm run typecheck # tsc --noEmit
```

## Convenções

- Camadas padrão MVC: Model, Service, Controller.
- Entrada externa validada com `zod`.
- Erros de domínio são classes traduzidas na borda.
- Lógica nova nasce com teste; typecheck e test sempre verdes.
- Testes ficam em `src/tests/**`; não colocar `*.test.ts` junto do código de produção.
- Nunca commitar segredos. O `.env` é carregado apenas em runtime pelos scripts npm (`--env-file-if-exists`), nunca impresso.
- Sempre utilizar funções puras.

## Fluxo (`/speckit.specify -> plan -> task -> implement`)

Toda mudança na base de código segue este fluxo, em ordem:

1. **`/speckit.specify`** — Escrever a spec (requisitos, critérios de aceitação, modelo de dados, exemplos de entrada/saída). Specs ficam versionadas no repositório e são a fonte da verdade antes de qualquer código.
2. **`plan`** — A partir da spec, elaborar o plano de implementação: camadas MVC afetadas (Model, Service, Controller), schemas de zod necessários, testes a escrever em `src/tests/**` e ordem de execução.
3. **`task`** — Quebrar o plano em tarefas pequenas e atômicas, cada uma com um teste correspondente. Nenhuma tarefa avança sem seu teste definido.
4. **`implement`** — Escrever o código de produção (apenas após o teste), rodar `npm run typecheck` e `npm run test` para manter ambos verdes. Só então commitar.

Regras gerais do fluxo: lógica nova nasce com teste; entrada externa validada com `zod`; erros de domínio são classes traduzidas na borda; nunca commitar segredos nem ler `.env`.
