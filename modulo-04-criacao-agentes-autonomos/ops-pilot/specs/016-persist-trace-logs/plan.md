# Implementation Plan: Rastreio Persistido e Logs JSON

**Branch**: `016-persist-trace-logs` | **Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/016-persist-trace-logs/spec.md`

## Summary

Aceitar o identificador de correlação `requestId` na requisição `POST /chat` (corpo e cabeçalho `X-Request-Id`), persistir métricas da requisição na tabela SQLite `requests` e eventos de rastreio na tabela SQLite `trace_events` (com `node` e payloads), emitir exatamente uma linha JSON por evento via `src/obs/logger.ts` contendo apenas metadados, e expor o endpoint `GET /requests/:id` que retorna o registro da requisição e o trace completo ordenado cronologicamente. Cada evento de rastreio, métrica e linha de log fica vinculado ao `requestId`, servindo como chave de correlação entre cliente, logs, banco e consulta.

## Technical Context

**Language/Version**: TypeScript ESM com `strict: true`, Node.js 24 LTS

**Primary Dependências**: `express` (HTTP), `zod` (validação na borda), `node:sqlite` (`DatabaseSync`, SQLite local), `@langchain/core` (tipos de mensagem/trace existentes), `node:test` via `tsx` (testes); nenhuma dependência nova

**Storage**: SQLite operacional existente do projeto (via `src/store/sqlite-ops-store.ts` e `sqlite-runtime.ts`). Duas novas tabelas: `requests` (métricas por `requestId`) e `trace_events` (eventos por `requestId`, com `node` e payloads). DDL idempotente na inicialização, prepared statements, sem concatenação de SQL. Testes usam `:memory:`.

**Testing**: `node:test` via `tsx`, testes offline e determinísticos em `src/tests/**`; integração HTTP via `createApp`; testes de concorrência para isolamento de `requestId`s distintos

**Target Platform**: Servidor Linux com Node.js 24; serviço HTTP Express existente

**Project Type**: Projeto único (serviço web + CLIs arena/bench) em `src/`

**Performance Goals**: Uma linha JSON por evento de rastreio (overhead desprezível); escrita em `requests` e `trace_events` por requisição `/chat`; `GET /requests/:id` retorna registro + trace ordenado sem varredura de todas as requisições (índice por `requestId`)

**Constraints**: Cabeçalho `X-Request-Id` é fonte canônica quando informado junto com o corpo; `requestId` ausente é gerado automaticamente; payloads ficam apenas em `trace_events` (excluídos das linhas de log JSON); DDL idempotente, prepared statements, CHECK constraints para campos de domínio fechado; funções puras na lógica de domínio; IO apenas em camadas controller/service/model; nenhum segredo em log ou repo

**Scale/Scope**: Novos arquivos `src/obs/logger.ts`, `src/store/sqlite-trace-store.ts` (ou equivalente), rotas/controller para `GET /requests/:id`, middleware de extração/geração de `requestId` em `POST /chat`, ajustes em `src/http/server.ts` e `src/http/schemas.ts`; tabelas `requests` e `trace_events`; testes em `src/tests/**`; sem alterar contratos existentes de `/chat`, memórias, sumário, arena, bench ou MCP

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Princípio | Avaliação | Evidência no plano |
|-----------|-----------|--------------------|
| 1. Camadas explícitas (http/cli → controller → service → model) | PASS | `src/obs/logger.ts` (modelo de log puro), service de rastreio/métricas, controller HTTP para `GET /requests/:id`; domínio não faz IO direto |
| 2. Validações na fronteira com `zod` | PASS | `requestId` (corpo e cabeçalho `X-Request-Id`) validado com `zod` na borda HTTP antes de entrar no domínio; `:id` de `GET /requests/:id` validado |
| 3. Erros são domínio | PASS | `requestId` inválido → erro de domínio traduzido para `400`; `requestId` inexistente em `GET /requests/:id` → `404` genérico sem expor dados internos; falhas de persistência traduzidas na borda |
| 4. Teste é parte da tarefa | PASS | Testes unitários do logger, do store de trace/métricas, do controller e integração HTTP offline; testes de concorrência de `requestId`; suíte existente ajustada se necessário |
| 5. Segurança por padrão | PASS | Nenhum segredo em linhas de log JSON (apenas metadados); payloads sensíveis só no banco; nenhum segredo no repo; testes não leem `.env` |
| 6. Spec antes de código | PASS | Spec `016-persist-trace-logs` validada antes deste plano |
| 7. Pequeno e reversível | PASS | Sequência atômica: DDL/tabelas → store de trace/métricas → logger → middleware `requestId` → controller `GET /requests/:id` → rotas → testes |
| 8. Funções puras | PASS | Extração de `requestId` (cabeçalho vs corpo), montagem de linha JSON de log, formatação de trace ordenado, cálculo de métricas são helpers puros; efeitos de IO ficam no store e controller |
| 9. Persistência SQLite local | PASS | `requests` e `trace_events` em SQLite via `node:sqlite` (`DatabaseSync`); DDL idempotente; prepared statements; sem concatenação de SQL; `:memory:` em testes |

**Pós-design (Phase 1)**: Reavaliado após `research.md`, `data-model.md`, `contracts/` e `quickstart.md`; todos os nove princípios permanecem PASS. Nenhuma entrada em Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/016-persist-trace-logs/
├── plan.md                              # Este arquivo (/speckit.plan)
├── research.md                          # Decisões técnicas (Phase 0)
├── data-model.md                        # Tabelas requests/trace_events, campos e invariantes (Phase 1)
├── quickstart.md                        # Cenários de validação end-to-end (Phase 1)
├── contracts/
│   ├── http-chat.md                     # Contrato atualizado de POST /chat (requestId em corpo e X-Request-Id)
│   └── http-requests-id.md              # Contrato de GET /requests/:id (registro + trace ordenado)
├── checklists/
│   └── requirements.md                  # Checklist de qualidade da spec (validada em /speckit.specify)
└── spec.md                              # Spec de funcionalidade (/speckit.specify)
```

### Source Code (repository root)

```text
src/
├── obs/
│   └── logger.ts                        # Uma linha JSON por evento, só metadados
├── http/
│   ├── schemas.ts                       # requestId (corpo) e validação de :id
│   ├── server.ts                        # Nova rota GET /requests/:id
│   ├── chat-controller.ts               # Extração/canonização de requestId (X-Request-Id fonte canônica)
│   └── requests-controller.ts           # Controller GET /requests/:id (registro + trace)
├── services/
│   └── trace-service.ts                 # Serviço de rastreio e métricas (domínio sem IO direto)
├── store/
│   ├── sqlite-ops-store.ts              # DDL idempotente de requests e trace_events (se aplicável)
│   └── sqlite-trace-store.ts            # Persistência/leitura de requests e trace_events
├── agents/
│   └── trace.ts                         # Tipos TraceEvent e helpers de trace (reutilizados)
└── tests/
    ├── obs-logger.test.ts               # Logger: uma linha JSON, só metadados
    ├── sqlite-trace-store.test.ts       # requests/trace_events: persistência, leitura, ordenação, isolamento
    ├── requests-controller.test.ts      # GET /requests/:id (200 registro+trace, 404 inexistente)
    └── http-chat-request-id.test.ts     # POST /chat: requestId corpo + cabeçalho, canonicidade, geração automática
```

**Structure Decision**: Projeto único (serviço web) em `src/`, camadas MVC existentes (`http/` controller, `services/` service, `store/` model). `src/obs/logger.ts` é o módulo de log puro. Novos arquivos: `src/obs/logger.ts`, `src/store/sqlite-trace-store.ts`, `src/services/trace-service.ts`, `src/http/requests-controller.ts`; ajustes em `src/http/server.ts`, `src/http/schemas.ts`, `src/http/chat-controller.ts`. Testes em `src/tests/**`.

## Complexity Tracking

> **Fill ONLY if Constitution Check has violations that must be justified**

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| (nenhuma) | — | — |
