# Implementation Plan: Endpoint HTTP de Chat

**Branch**: `003-chat-http-endpoint` | **Date**: 2026-12-01 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/003-chat-http-endpoint/spec.md`

## Summary

Expor o raciocínio do OpsPilot via `POST /chat`. A borda HTTP valida `{ message, strategy?, reflect? }` com zod, resolve a estratégia em um registry (`src/agents/index.ts`), aplica `withReflection` quando `reflect: true` e executa com timeout de 180 s. Respostas: `200 { answer, trace, metrics }`, `400` com issues de validação, `422` para estratégia desconhecida, `504` no timeout e `500` para falhas inesperadas. O app Express é criado por uma fábrica que recebe o registry e o timeout, permitindo testes de integração determinísticos com estratégias fake, sem rede nem banco.

## Technical Context

**Language/Version**: Node.js 24 LTS, TypeScript ESM com `strict: true`

**Primary Dependencies**: `express` 4.21, `zod` 3.23, `@langchain/core` 0.3.80, `@langchain/langgraph` 0.2.74, `@langchain/openai` 0.4.9; `node:test` via `tsx`. Nenhuma dependência nova.

**Storage**: N/A para o endpoint. O registry real usa `InMemoryOpsStore` com o seed existente apenas para montar as ferramentas; nada é persistido pela requisição.

**Testing**: `node:test` com `fetch` nativo contra um servidor efêmero (`listen(0)`), registry fake determinístico e timeout injetado; sem rede externa e sem banco.

**Target Platform**: Serviço Node.js em Linux; processo único.

**Project Type**: Projeto único, web service (API HTTP) sobre a biblioteca de agentes existente.

**Performance Goals**: timeout rígido de 180 s por requisição; overhead da borda desprezível frente à execução do modelo; sem meta de throughput nesta iteração.

**Constraints**: resposta `200` contém exatamente `answer`, `trace` e `metrics`; sem streaming; sem autenticação nesta iteração; testes offline; `message` ≤ 4000 caracteres; timeout configurável apenas por injeção (padrão 180000 ms).

**Scale/Scope**: uso interno do plantão; quatro nomes de estratégia no registry real (`react`, `plan-and-execute`, `reflect:react`, `reflect:plan-and-execute`); uma rota `POST /chat`.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Princípio | Status | Evidência |
|-----------|--------|-----------|
| Camadas explícitas | PASS | Fluxo `src/http` → `chat-controller` → `chat-service` → `agents`. O controller não chama modelo/ferramenta; o service orquestra o registry; o domínio de estratégias permanece isolado. |
| Validações na fronteira | PASS | `chatRequestSchema` em `src/http/schemas.ts` valida o corpo antes de qualquer resolução ou execução. |
| Erros são domínios | PASS | `UnknownStrategyError` já existe; `ChatTimeoutError` é adicionado a `src/agents/errors.ts`; o controller traduz cada erro em status/código estável. |
| Teste é parte da tarefa | PASS | `src/tests/http-chat.test.ts` cobre 200, 400, 422, 504, 500, default e reflexão com registry fake; typecheck e test sempre verdes. |
| Segurança por padrão | PASS | Nenhum segredo novo; erros `500` não expõem detalhes internos; `x-powered-by` desabilitado; nenhuma leitura de `.env` no código HTTP. |
| Spec antes de código | PASS | `spec.md` aprovada e este plano antecedem a implementação. |
| Pequeno e reversível | PASS | Arquivos novos isolados em `src/http`, `src/services` e `src/agents/index.ts`; alteração mínima em `src/index.ts` para iniciar o servidor. |
| Funções puras | PASS | `chatRequestSchema`, `selectStrategy`, `toValidationIssues` e `toErrorResponse` são funções puras; IO fica no controller/server. |

Nenhuma violação; `Complexity Tracking` fica vazio.

### Re-check pós-design (Phase 1)

Após gerar `research.md`, `data-model.md`, `contracts/` e `quickstart.md`, os gates foram reavaliados:

| Gate | Resultado | Observação |
|------|-----------|------------|
| Camadas explícitas | PASS | Contratos delimitam controller (HTTP), service (orquestração/timeout) e registry (agentes); nenhum IO de domínio novo. |
| Validações na fronteira | PASS | Schema zod, limites e formato de issues definidos em `data-model.md` e `contracts/http-chat.md`. |
| Erros são domínios | PASS | `CHAT_TIMEOUT`, `UNKNOWN_STRATEGY`, `INVALID_BODY` e `INTERNAL_ERROR` mapeados com status em `contracts/http-chat.md`. |
| Teste é parte da tarefa | PASS | `quickstart.md` lista os cenários offline que viram `src/tests/http-chat.test.ts`. |
| Segurança por padrão | PASS | Contrato veda stack trace/segredos no corpo; servidor de teste escuta apenas em `127.0.0.1`. |
| Spec antes de código | PASS | Cada FR/SC tem artefato de design correspondente. |
| Pequeno e reversível | PASS | Registry é aditivo; arena e CLI não são alteradas. |
| Funções puras | PASS | Resolução de estratégia e tradução de erro são puras e testáveis isoladamente. |

Sem violações. O design está pronto para `/speckit.tasks`.

## Phase Status

| Fase | Artefato | Status |
|------|----------|--------|
| 0 — Research | `research.md` | Completo; nenhum `NEEDS CLARIFICATION` |
| 1 — Design & Contracts | `data-model.md`, `contracts/http-chat.md`, `contracts/strategy-registry.md`, `quickstart.md` | Completo |
| 2 — Tasks | `tasks.md` | Pendente (`/speckit.tasks`) |

## Project Structure

### Documentation (this feature)

```text
specs/003-chat-http-endpoint/
├── plan.md                        # Este arquivo
├── research.md                    # Phase 0
├── data-model.md                  # Phase 1
├── quickstart.md                  # Phase 1
├── contracts/
│   ├── http-chat.md               # Contrato HTTP
│   └── strategy-registry.md       # Contrato do registry
├── checklists/
│   └── requirements.md            # Gerado pelo /speckit.specify
└── tasks.md                       # Phase 2 (/speckit.tasks)
```

### Source Code (repository root)

```text
src/
├── agents/
│   ├── index.ts                   # NOVO: registry nome -> estratégia + reflect
│   ├── errors.ts                  # ALTERADO: ChatTimeoutError
│   ├── model.ts
│   ├── react.ts
│   ├── plan-and-execute.ts
│   ├── reflection.ts
│   ├── strategy.ts
│   ├── tools.ts
│   ├── trace.ts
│   └── metrics.ts
├── http/                          # NOVO
│   ├── schemas.ts                 # zod do corpo + issues
│   ├── chat-controller.ts         # handler e tradução de erros
│   └── server.ts                  # createApp + startServer
├── services/
│   └── chat-service.ts            # resolução, execução e timeout
├── store/
│   └── ...                        # reutilizado pelo registry real
├── tests/
│   ├── http-chat.test.ts          # NOVO: integração determinística
│   └── ...                        # suíte existente inalterada
└── index.ts                       # ALTERADO: inicia o servidor
```

**Structure Decision**: projeto único já existente. A feature adiciona a camada `src/http` (borda) e `src/services/chat-service.ts` (orquestração), mantendo `src/agents` como camada de domínio/execução. O registry em `src/agents/index.ts` é a única porta de entrada para nomes de estratégia no HTTP, sem alterar o registry usado pela arena em `src/services/arena-service.ts`.

## Design Decisions

1. **Fábrica de app com injeção**: `createApp({ registry, timeoutMs })` evita carregar modelo/`.env` no import e permite testar com estratégia fake e timeout curto. `startServer()` monta o registry real e usa `PORT` (padrão 3000).
2. **Registry com `reflect`**: o registry expõe `names`, `get(name)` e `reflect(strategy)`. O real implementa `reflect` com `withReflection(strategy, { llm })`; testes podem injetar um wrapper determinístico.
3. **Resolução pura**: `selectStrategy(registry, name, reflect)` valida o nome antes da execução, aplica `reflect` apenas em nomes base e não decora duas vezes um nome já `reflect:*`.
4. **Timeout com `Promise.race` + timer limpo**: a execução não é cancelável no contrato atual; o cliente recebe `504` no prazo e rejeições tardias são consumidas para evitar unhandled rejection.
5. **Erros na borda**: zod → `400 INVALID_BODY` com issues; `UnknownStrategyError` → `422`; `ChatTimeoutError` → `504`; qualquer outra falha → `500 INTERNAL_ERROR` sem detalhes internos.
6. **Resposta estrita**: `200` serializa somente `answer`, `trace` e `metrics`, mesmo que o `StrategyResult` traga `reflection`.

## Complexity Tracking

> Nenhuma violação constitucional a justificar.
