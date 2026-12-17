# Tasks — Estatísticas de requisições

**Feature**: `017-request-stats`

## Fase 1 — Store

- [X] T001 Adicionar `TraceStatsRequestRow` e `listRequestStatsSince(sinceIso)` em `src/store/sqlite-trace-store.ts`, com filtro por `created_at` e subquery de rota.
- [X] T002 Cobrir `listRequestStatsSince` em `src/tests/sqlite-trace-store.test.ts` (janela, rota e ausência de rota).

## Fase 2 — Serviço puro

- [X] T003 Criar `src/services/stats-service.ts` com `isFreeModel`, `percentile`, `computeStats` e `readPricePerMillionTokens`.
- [X] T004 Criar `src/tests/stats-service.test.ts` cobrindo agregados, grupos, percentis, custo `:free`, custo pago e métricas inválidas.

## Fase 3 — Borda HTTP

- [X] T005 Adicionar `statsQuerySchema` em `src/http/schemas.ts`.
- [X] T006 Adicionar `InvalidQueryPayload`/`invalidQueryPayload` em `src/http/error-payloads.ts`.
- [X] T007 Criar `src/http/stats-controller.ts`.
- [X] T008 Montar `GET /stats` em `src/http/server.ts` e expor `now?: () => Date` em `AppDependencies`.

## Fase 4 — Integração

- [X] T009 Criar `src/tests/stats-controller.test.ts` cobrindo `since=24`, padrão, inválido, exclusão de antigas, rota/`unknown` e custo `:free`.
- [X] T010 Rodar `npm run typecheck` e `npm test` até ambos verdes.
