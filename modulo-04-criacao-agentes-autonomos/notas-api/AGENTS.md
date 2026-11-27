# notas-api — instruções do projeto

## Stack
- Node 24 LTS, TypeScript ESM strict, zod na fronteira (HTTP/CLI)
- Testes com `node:test` via tsx; sem framework HTTP (node:http de propósito)

## Comandos
- `npm run dev` — API em localhost:3000
- `npm run cli` — CLI
- `npm test` — testes
- `npm run typecheck` — validação de tipos

## Estrutura
- `src/domain` — tipos + zod, sem IO
- `src/store` — persistência in-memory atrás de interface
- `src/service` — regras de negócio
- `src/http` — camada HTTP
- `src/cli.ts` — CLI
- `src/tests` — testes, espelhando as camadas (`domain/`, `store/`, `service/`, `http/`, `cli/`)
- `specs/` — spec-driven

## Convenções
- Camadas não pulam: http/cli → service → store
- Entrada externa validada com zod
- Erros de domínio são classes traduzidas na borda
- Lógica nova nasce com teste; typecheck e test sempre verdes
- Testes ficam em `src/tests/**`; não colocar `*.test.ts` junto do código de produção
- Nunca commitar segredos nem ler .env

## Fluxo de trabalho
`/especificar` → `/planejar` → `/tarefas` → `/implementar`, com revisão humana entre fases. Artefatos em `specs/`.
