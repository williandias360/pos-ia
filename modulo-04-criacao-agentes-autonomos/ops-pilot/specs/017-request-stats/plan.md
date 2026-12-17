# Plano de Implementação — Estatísticas de requisições

**Feature**: `017-request-stats`
**Data**: 2026-12-17

## Objetivo

Expor `GET /stats?since=24` com agregados das requisições persistidas em `requests` (total, erros, tokens, custo, p50/p95) e quebras por rota e modelo, sem alterar o schema existente.

## Camadas afetadas

### Model / Store
- `src/store/sqlite-trace-store.ts`
  - Novo tipo `TraceStatsRequestRow` com `id`, `createdAt`, `status`, `metrics` e `route`.
  - Novo método `listRequestStatsSince(sinceIso)`:
    - filtra `requests.created_at >= ?`;
    - resolve a rota via subquery no primeiro evento `trace_events.type = 'route'` da requisição;
    - devolve `metrics` já parseado e `route` normalizada.

### Service
- `src/services/stats-service.ts` (novo)
  - `isFreeModel(model)`: verdadeiro quando o nome termina em `:free` (case-insensitive).
  - `percentile(values, p)`: nearest-rank determinístico.
  - `computeStats(requests, { since, windowHours, pricePerMillionTokens })`: função pura que calcula agregados e grupos.
  - `readPricePerMillionTokens(env)`: lê `OPSPILOT_PRICE_PER_1M_TOKENS` com padrão definido.
  - Tolerância a métricas inválidas (`latencyMs`/`promptTokens`/`modelUsed`).

### Controller / HTTP
- `src/http/schemas.ts`
  - `statsQuerySchema` com `z.coerce.number().int().positive().max(8760).default(24)`.
- `src/http/error-payloads.ts`
  - `InvalidQueryPayload` e `invalidQueryPayload(issues)` com código `INVALID_QUERY`.
- `src/http/stats-controller.ts` (novo)
  - Valida query com `zod`;
  - calcula o início da janela a partir de `now` injetável;
  - chama `listRequestStatsSince` e `computeStats`;
  - responde `200` ou `400 INVALID_QUERY`.
- `src/http/server.ts`
  - Monta `GET /stats` quando `traceStore` existe;
  - adiciona `now?: () => Date` em `AppDependencies` para testes determinísticos.

## Testes

- `src/tests/stats-service.test.ts`
  - `isFreeModel` e `percentile`.
  - Agregados vazios.
  - Totais, erros, tokens, custo e p50/p95.
  - Agrupamento por rota e modelo, incluindo `unknown`.
  - Custo `0` para `:free` e custo configurável para pagos.
  - Tolerância a métricas inválidas.
- `src/tests/stats-controller.test.ts`
  - `GET /stats?since=24` com janela e exclusão de antigas.
  - `since` padrão quando ausente.
  - `since` inválido retorna `400 INVALID_QUERY`.
  - `byRoute` derivado de `trace_events` e `unknown` sem evento.
  - Custo `0` para modelo `:free`.

## Ordem de execução

1. Store (`listRequestStatsSince`).
2. Serviço puro (`stats-service.ts`) + testes.
3. Schemas e payload de erro.
4. Controller e wiring no `server.ts`.
5. Testes HTTP de integração.
6. `npm run typecheck` e `npm test`.
