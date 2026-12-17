# Implementation Plan: Grafo Unificado de Produção

**Branch**: `014-unified-production-graph` | **Date**: 2026-12-15 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/014-unified-production-graph/spec.md`

## Summary

Criar `src/graph/production-graph.ts` com um grafo LangGraph único de produção composto pelos nós `contexto`, `roteador`, `react`, `planExecute`, `reflect` e `resposta`. O nó de contexto monta uma única vez o prompt orçado pelo `ContextBuilder`; o roteador usa saída estruturada `zod` (`withStructuredOutput`) com `{ route, reason }` e um prompt determinístico com tabela das três estratégias; a rota escolhida dispara apenas o nó de estratégia correspondente (ou fallback `react` quando a decisão é inválida/indisponível); o nó de resposta consolida exatamente um evento `answer`. Todo evento de trace passa a ter `node` obrigatório e um novo evento `route` registra rota, justificativa e origem (`router`, `override` ou `fallback`). O `/chat` deixa `strategy` sem padrão: omitido, o roteador decide; informado, vira override registrado no trace sem chamada de decisão ao roteador. Persistência, resumo, memórias, aprendizado, timeout e métricas atuais são preservados, agora orquestrados pelo grafo unificado.

## Technical Context

**Language/Version**: TypeScript ESM com `strict: true`, Node.js 24 LTS

**Primary Dependencies**: `@langchain/langgraph` (`StateGraph`, `Annotation`, `START`, `END`), `@langchain/core` (`BaseChatModel`, mensagens, `RunnableConfig`), `zod` `^3.25.76`, `node:test` via `tsx`; nenhuma dependência nova

**Storage**: Sem migração nem schema novo. Conversa, resumo, memórias e aprendizado continuam nos stores existentes (`ConversationStore`, `MemoryStore`, SQLite); o grafo é puro em relação a persistência e recebe os dados carregados pelo serviço de chat

**Testing**: `node:test` via `tsx`, offline e determinístico. `ScriptedChatModel` para roteador/estratégias e `FakeRegistry`/estratégias fake para nós; integração HTTP via `createApp` com injeção de `routerLlm`; atualização dos testes existentes para o novo contrato de trace (`node` e evento `route`)

**Target Platform**: Servidor Linux com Node.js 24; serviço HTTP Express existente

**Project Type**: Projeto único (serviço web + CLIs) em `src/`

**Performance Goals**: Uma montagem de contexto por turno; uma chamada de roteamento quando `strategy` é omitido; zero chamada de roteamento quando há override; execução de exatamente uma estratégia por turno; overhead do grafo desprezível frente às chamadas de LLM

**Constraints**: Funções puras para tabela/prompt do roteador, mapeamento de rotas, tagging de trace, consolidação de resposta, soma de métricas e ajuste de breakdown; entradas imutáveis; determinismo de rota/trace para as mesmas respostas roteirizadas; nenhum segredo em log; fallback do roteador nunca derruba o turno; contratos HTTP `200/400/422/504/500` preservados

**Scale/Scope**: Um módulo novo em `src/graph/production-graph.ts`; alterações concentradas em `src/agents/strategy.ts`, `src/agents/trace.ts`, estratégias existentes (tag `node`), `src/services/chat-service.ts`, `src/http/{schemas,chat-controller,server}.ts`; testes novos e ajustes de testes existentes em `src/tests/**`; sem mudança em arena, bench, MCP, memória ou learning além da compatibilidade de tipos

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Princípio | Avaliação | Evidência no plano |
|-----------|-----------|--------------------|
| 1. Camadas explícitas (http/cli → controller → service → model) | PASS | Controller valida corpo e delega ao `runChat`; `runChat` mantém IO nos stores e orquestra o grafo de domínio; `production-graph.ts` fica com a lógica de raciocínio e não acessa SQLite/HTTP |
| 2. Validações na fronteira com `zod` | PASS | `chatRequestSchema` continua validando `strategy` opcional; decisão do roteador usa schema `zod` (`route`, `reason`) revalidado; override é validado contra o registry antes de montar contexto/grafo |
| 3. Erros são domínio | PASS | `UnknownStrategyError` continua mapeando `422`; `ChatTimeoutError` continua `504`; falha/rota inválida do roteador vira fallback registrado no trace; falhas inesperadas continuam `500` sem detalhes |
| 4. Teste é parte da tarefa | PASS | Testes determinísticos do grafo, roteador, trace, override e fallback; integração HTTP sem rede; testes existentes atualizados para `node`/`route` |
| 5. Segurança por padrão | PASS | Nenhuma leitura de `.env`; `routerLlm` é injetado; testes sem rede/segredos; fallback não expõe mensagens de erro internas do modelo |
| 6. Spec antes de código | PASS | Spec `014-unified-production-graph` validada antes deste plano |
| 7. Pequeno e reversível | PASS | Sequência atômica: contrato de trace → roteador puro/prompt → grafo → integração `runChat`/HTTP → migração de testes/gates |
| 8. Funções puras | PASS | `ROUTE_TABLE`/prompt, `routeDecisionSchema`, mapeamento override/rota, `tagTraceEvents`, `consolidateTrace`, reducers de métricas/usage e ajuste de breakdown são puros; nós só fazem IO via modelo/estratégia injetados |
| 9. Persistência SQLite local | PASS | Nenhuma DDL/query nova; `runChat` continua lendo histórico/resumo/memórias e persistindo o turno pelos stores atuais |

**Pós-design (Phase 1)**: Reavaliado após `research.md`, `data-model.md`, `contracts/` e `quickstart.md`; todos os nove princípios permanecem PASS. Nenhuma entrada em Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/014-unified-production-graph/
├── plan.md                              # Este arquivo
├── research.md                          # Decisões técnicas (Phase 0)
├── data-model.md                        # Entidades, estado do grafo e invariantes (Phase 1)
├── quickstart.md                        # Cenários de validação (Phase 1)
├── contracts/
│   ├── http-chat.md                     # Contrato atualizado de POST /chat
│   ├── production-graph.md              # Contrato interno do grafo unificado
│   └── trace.md                         # Contrato do TraceEvent com node e route
└── checklists/requirements.md           # Checklist da spec (já existente)
```

### Source Code (repository root)

```text
src/
├── agents/
│   ├── strategy.ts                      # ALTERADO: TraceEvent com node obrigatório, evento route e tipos de nó/origem
│   ├── trace.ts                         # ALTERADO: formatação determinística exibindo node e route
│   ├── react.ts                         # ALTERADO: eventos do ReAct recebem node "react"
│   ├── plan-and-execute.ts              # ALTERADO: eventos do plano/executor/replanner recebem node "planExecute"
│   ├── reflection.ts                    # ALTERADO: eventos critique recebem node "reflect"
│   └── index.ts                         # INALTERADO (registry com quatro nomes existentes)
├── services/
│   └── chat-service.ts                  # ALTERADO: valida override antes do contexto; usa production graph; mantém IO/timeout/persistência
├── graph/
│   └── production-graph.ts              # NOVO: prompt/tabela, schema do roteador, StateGraph, nós e helpers puros
├── http/
│   ├── schemas.ts                       # ALTERADO: strategy opcional sem default
│   ├── chat-controller.ts               # ALTERADO: repassa routerLlm e mantém mapeamento de erros
│   └── server.ts                        # ALTERADO: dependência routerLlm; startServer injeta o llm
└── tests/
    ├── production-graph.test.ts         # NOVO: nós, prompt/tabela, decisão estruturada, fallback, trace, métricas, contexto
    ├── http-chat-router.test.ts         # NOVO: /chat com roteador, override, 422/400 e fallback
    ├── trace.test.ts                    # ALTERADO: node obrigatório e formatação do evento route
    ├── arena.test.ts                    # ALTERADO: expectativas de formatação com node
    ├── react.test.ts / plan-and-execute.test.ts / reflection.test.ts  # ALTERADO: eventos com node
    ├── http-chat.test.ts                # ALTERADO: default via roteador/fallback, override no trace, trace com node/route
    ├── chat-errors.test.ts / chat-conversation.test.ts / chat-history.test.ts / memory-chat.test.ts /
    │   chat-context-budget.test.ts / chat-context-breakdown.test.ts / chat-context-summary.test.ts /
    │   chat-token-metrics.test.ts / learning-chat.test.ts / memory-failure.test.ts  # ALTERADOS pontualmente (node/route/strategy opcional)
    └── helpers/
        ├── http-chat.ts                 # ALTERADO: traces fake com node; opção routerLlm nos helpers
        └── scripted-chat-model.ts       # REUTILIZADO (suporta withStructuredOutput/inválido)
```

**Structure Decision**: Projeto único em `src/`, mantendo o padrão existente `http → service → domain/agents` e persistência fora do grafo. O grafo de produção fica em `src/graph/production-graph.ts`, separado do diretório de estratégias que orquestra; `runChat` permanece o único ponto de IO/transação do turno.

## Complexity Tracking

Nenhuma violação da constituição; nenhuma justificativa necessária.
