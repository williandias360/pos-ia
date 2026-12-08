# Constitution - Speckit (OpsPilot)

Princípios não-negociáveis que toda spec, plano, tarefa e código seguem no fluxo do speckit.

1. Camadas explícitas. Dependências fluem http/cli -> controller -> service -> model. Domínio não faz IO. Camadas padrão MVC: Model, Service, Controller.
2. Validações na fronteira. Toda entrada externa é validada com zod antes de virar domínio.
3. Erros são domínios. Falhas previsíveis viram classes de erro, traduzidas em status/saída na borda.
4. Teste é parte da tarefa. Nenhuma lógica nova entra sem teste. Testes ficam em `src/tests/**` (nunca junto do código de produção). Typecheck e test sempre verdes.
5. Segurança por padrão. Sem segredos no repo. Nunca commitar segredos nem ler `.env`. Ações destrutivas passam por guardrails (deny list em `.vscode/settings.json`), não pela confiança no modelo.
6. Spec antes de código. Mudanças relevantes passam por `/speckit.specify -> plan -> task -> implement`, com revisão humana entre as fases. Specs ficam versionadas no repositório e são a fonte da verdade antes de qualquer código.
7. Pequeno e reversível. Cada tarefa cabe em um commit.
8. Funções puras. Sempre utilizar funções puras na lógica de domínio.
9. Persistência local em SQLite. O estado operacional vive em SQLite via `node:sqlite` (`DatabaseSync`), não em um banco tradicional. DDL é idempotente na inicialização, toda query usa prepared statements e nenhum SQL é montado por concatenação. Campos de domínio fechado (tier, severity, status) são protegidos por `CHECK`. Testes usam `":memory:"`; o mock em memória fica restrito a testes e bench.

## Comandos obrigatórios

```bash
npm run dev      # tsx src/index.ts
npm run arena    # tsx src/arena.ts
npm run bench    # tsx src/bench.ts
npm run test     # node --import tsx --test "src/**/*.test.ts"
npm run typecheck # tsc --noEmit
```

## Stack obrigatória

Node 24 LTS, TypeScript ESM strict, zod, node:test via tsx, express, node:sqlite (SQLite), @langchain/core, @langchain/langgraph, @langchain/openai

**Version**: 1.1.0 | **Ratified**: 2026-12-02 | **Last Amended**: 2026-12-02
