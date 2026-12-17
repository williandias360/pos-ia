# Tasks: Grafo Unificado de Produção

**Input**: Design documents from `/specs/014-unified-production-graph/`

**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/

**Tests**: Incluídos porque a especificação exige explicitamente testes automatizados (FR-018, SC-001..SC-007). Escrever cada teste antes da implementação correspondente e confirmar que falha quando aplicável.

**Organization**: Tarefas agrupadas por user story para permitir implementação e teste independentes.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Pode rodar em paralelo (arquivos diferentes, sem dependências)
- **[Story]**: US1, US2, US3, US4, US5
- Caminhos exatos de arquivo em todas as tarefas

## Path Conventions

- Projeto único: `src/` na raiz do repositório; testes em `src/tests/**` (nunca junto do código de produção); specs em `specs/`.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Confirmar a linha de base e os pontos de integração antes de alterar o contrato de trace e criar o grafo.

- [x] T001 Confirmar os gates atuais com `npm run typecheck` e `npm test`, e revisar `src/agents/strategy.ts`, `src/agents/trace.ts`, `src/services/chat-service.ts`, `src/http/schemas.ts`, `src/http/chat-controller.ts`, `src/http/server.ts`, `src/tests/helpers/http-chat.ts` e `src/tests/http-chat.test.ts`; registrar achados sem alterar código.

**Checkpoint**: Suite atual verde e pontos de integração mapeados.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Contrato de trace com `node`/`route`, formatação, schema de `strategy` opcional e helpers puros do grafo — infraestrutura compartilhada por todas as user stories.

**⚠️ CRITICAL**: Nenhuma user story pode ser concluída antes deste núcleo existir.

- [x] T002 [P] Atualizar `src/agents/strategy.ts` com `GraphNode`, `RouteName`, `RouteSource` e `TraceEvent` (incluindo membro `route`) com `node` obrigatório (novo membro `route` com `route`, `reason`, `source` e `node: "roteador"`). Honrar `data-model.md GraphNode`, `data-model.md RouteName`, `data-model.md RouteSource`, `data-model.md RouteDecision.route`, `data-model.md RouteDecision.reason`, `data-model.md RouteDecision.source`, `data-model.md TraceEvent.type`, `data-model.md TraceEvent.node`, `data-model.md TraceEvent.content`, `data-model.md TraceEvent.tool`, `data-model.md TraceEvent.args`, `data-model.md TraceEvent.steps`, `data-model.md TraceEvent.route`, `data-model.md TraceEvent.reason`, `data-model.md TraceEvent.source` e `contracts/trace.md`.
- [x] T003 Atualizar `src/agents/trace.ts`: `messagesToTrace(messages, node)` passa a exigir o `node` e estampar em todos os eventos convertidos; `formatTrace` exibe `[node]` em todo evento e formata `route` de forma determinística (`N. [roteador] route: <route> (<source>) — <reason>`, continuação indentada em 3 espaços, `\r\n` → `\n`). Honrar `data-model.md TraceEvent.node`, `data-model.md TraceEvent.type`, `data-model.md TraceEvent.content`, `data-model.md TraceEvent.tool`, `data-model.md TraceEvent.args`, `data-model.md TraceEvent.steps`, `data-model.md TraceEvent.route`, `data-model.md TraceEvent.reason`, `data-model.md TraceEvent.source` e `contracts/trace.md`.
- [x] T004 Atualizar os produtores de trace existentes para estampar `node`: `src/agents/react.ts` (`react`), `src/agents/plan-and-execute.ts` (planner, executor ReAct interno e replanner em `planExecute`) e `src/agents/reflection.ts` (eventos `critique` em `reflect`), passando o nó para `messagesToTrace`. Honrar `data-model.md GraphNode`, `data-model.md TraceEvent.node` e `contracts/trace.md`.
- [x] T005 Atualizar os testes existentes de trace/estratégias/arena para o novo contrato (`node` obrigatório e formato com `[node]`/`route`): `src/tests/trace.test.ts`, `src/tests/arena.test.ts`, `src/tests/react.test.ts`, `src/tests/plan-and-execute.test.ts`, `src/tests/reflection.test.ts`. Honrar `data-model.md TraceEvent.node`, `data-model.md TraceEvent.route`, `contracts/trace.md` e `contracts/http-chat.md`.
- [x] T006 [P] Alterar `src/http/schemas.ts` para tornar `strategy` opcional sem valor padrão (mantendo `trim().min(1)` para string vazia/só espaços inválida e os demais campos intactos), conforme `contracts/http-chat.md`. Honrar `data-model.md ChatRequest.message`, `data-model.md ChatRequest.conversationId`, `data-model.md ChatRequest.strategy`, `data-model.md ChatRequest.reflect` e `data-model.md ChatRequest.userId`.
- [x] T007 Criar em `src/graph/production-graph.ts` os contratos e helpers puros do roteador: `ROUTE_NAMES`, `RouteName`, `RouteSource`, `ROUTE_TABLE`, `ROUTER_SYSTEM_PROMPT`, `buildRouterPrompt()`, `routeDecisionSchema`, `resolveOverrideRoute` e `mapRouteToStrategyKey`. Honrar `data-model.md RouteDecision.route`, `data-model.md RouteDecision.reason`, `data-model.md RouteDecision.source`, `data-model.md ProductionGraphInput.strategy`, `data-model.md ProductionGraphInput.reflect`, `data-model.md ProductionGraphOptions.registry`, `data-model.md ProductionGraphOptions.llm`, `data-model.md ProductionGraphOptions.env`, `data-model.md GraphNode` e `contracts/production-graph.md`.
- [x] T008 Criar em `src/graph/production-graph.ts` os helpers puros de trace/métricas: `tagTraceEvents`, `consolidateGraphTrace` e `adjustBreakdownSystem`. Honrar `data-model.md TraceEvent.node`, `data-model.md TraceEvent.type`, `data-model.md TraceEvent.route`, `data-model.md TraceEvent.reason`, `data-model.md TraceEvent.source`, `data-model.md GraphNode`, `data-model.md ProductionGraphResult.answer`, `data-model.md ProductionGraphResult.trace`, `data-model.md ProductionGraphResult.contextBreakdown` e `contracts/trace.md`.
- [x] T009 Atualizar `src/tests/helpers/http-chat.ts` para traces fake com `node` obrigatório (derivando o nó do nome da estratégia ou aceitando opção explícita), preservando os demais comportamentos e preparando injeção opcional de `routerLlm` nos helpers; honrar `data-model.md TraceEvent.node`, `data-model.md GraphNode` e `contracts/trace.md`.

**Checkpoint**: Base compila com trace `node`/`route`, schema sem default e helpers puros do grafo; testes de estratégias/arena migrados.

---

## Phase 3: User Story 1 - Roteamento automático para a estratégia adequada (Priority: P1) 🎯 MVP

**Goal**: O grafo unificado executa contexto → roteador → exatamente uma das três estratégias → resposta; o `/chat` sem `strategy` usa o roteador e retorna `answer`, `trace`, `metrics` e `conversationId`.

**Independent Test**: `node --import tsx --test src/tests/production-graph.test.ts src/tests/http-chat-router.test.ts` — com roteiro determinístico, cada rota executa somente seu nó e o `/chat` sem `strategy` responde com o contrato atual.

### Tests for User Story 1

> **NOTE: Escrever estes testes PRIMEIRO, confirmar que falham antes da implementação.**

- [x] T010 [P] [US1] Criar `src/tests/production-graph.test.ts` cobrindo US1: `createProductionGraph` executa `contexto → roteador → react|planExecute|reflect → resposta`; cada rota chama apenas a estratégia correspondente; resultado contém `answer`, `trace`, `metrics`, `usage` e `contextBreakdown`; trace tem evento `route` (`route`, `reason`, `source: "router"`, `node: "roteador"`) e `answer` final com `node: "resposta"`; mesmas respostas roteirizadas produzem rota/trace/métricas idênticos. Honrar `data-model.md ProductionGraphInput.message`, `data-model.md ProductionGraphOptions.registry`, `data-model.md ProductionGraphOptions.llm`, `data-model.md ProductionGraphResult.answer`, `data-model.md ProductionGraphResult.trace`, `data-model.md ProductionGraphResult.metrics`, `data-model.md ProductionGraphResult.usage`, `data-model.md ProductionGraphResult.contextBreakdown`, `data-model.md RouteDecision.route`, `data-model.md RouteDecision.reason` e `contracts/production-graph.md`.
- [x] T011 [P] [US1] Criar `src/tests/http-chat-router.test.ts` cobrindo US1 no HTTP: `POST /chat` sem `strategy` com `routerLlm` roteirizado escolhendo cada uma das três rotas; resposta `200` com exatamente `answer`, `trace`, `metrics`, `conversationId`; trace começa com `route` e todos os eventos têm `node`; `metrics` preserva formato e soma a chamada do roteador. Honrar `data-model.md ChatRequest.message`, `data-model.md ChatRequest.strategy`, `data-model.md ChatRequest.reflect`, `data-model.md ChatMetrics.llmCalls`, `data-model.md ChatMetrics.latencyMs`, `data-model.md ChatMetrics.historyMessages`, `data-model.md ChatMetrics.promptTokens`, `data-model.md ChatMetrics.contextBreakdown` e `contracts/http-chat.md`.

### Implementation for User Story 1

- [x] T012 [US1] Implementar em `src/graph/production-graph.ts` o `StateGraph` completo: `Annotation` do estado (com reducers de `trace`, `metrics` e `usage`), nós `contexto`, `roteador`, `react`, `planExecute`, `reflect` e `resposta`, aresta condicional do `roteador` para exatamente um nó de estratégia, ligações até `resposta`/`END`, e `createProductionGraph({ registry, llm, env })` retornando `invoke(input)`. Usar os helpers puros das tarefas T007/T008 e selecionar a estratégia uma única vez via `selectStrategy`/mapeamento de rota. Honrar `data-model.md ProductionGraphState.message`, `data-model.md ProductionGraphState.summary`, `data-model.md ProductionGraphState.history`, `data-model.md ProductionGraphState.memories`, `data-model.md ProductionGraphState.strategyOverride`, `data-model.md ProductionGraphState.reflect`, `data-model.md ProductionGraphState.objective`, `data-model.md ProductionGraphState.contextBreakdown`, `data-model.md ProductionGraphState.route`, `data-model.md ProductionGraphState.routeReason`, `data-model.md ProductionGraphState.routeSource`, `data-model.md ProductionGraphState.selectedStrategy`, `data-model.md ProductionGraphState.nodeName`, `data-model.md ProductionGraphState.answer`, `data-model.md ProductionGraphState.trace`, `data-model.md ProductionGraphState.metrics`, `data-model.md ProductionGraphState.usage`, `data-model.md ProductionGraphState.routeTrace`, `data-model.md ProductionGraphResult.answer`, `data-model.md ProductionGraphResult.trace`, `data-model.md ProductionGraphResult.metrics`, `data-model.md ProductionGraphResult.usage`, `data-model.md ProductionGraphResult.contextBreakdown` e `contracts/production-graph.md`.
- [x] T013 [US1] Integrar o grafo no fluxo de chat: adicionar `routerLlm?: BaseChatModel` em `ChatRunOptions` (`src/services/chat-service.ts`), `ChatControllerDependencies` (`src/http/chat-controller.ts`) e `AppDependencies` (`src/http/server.ts`); `startServer` passa o `llm` criado; `runChat` executa `createProductionGraph(...).invoke(...)` no lugar da montagem/seleção/execução direta, preservando timeout (`withTimeout`), `runWithChatTurn`, resumo, recall, persistência atômica pós-sucesso, agendamento de aprendizado e `ChatMetrics`. Honrar `data-model.md ChatRequest.strategy`, `data-model.md ChatRequest.reflect`, `data-model.md ProductionGraphInput.message`, `data-model.md ProductionGraphInput.summary`, `data-model.md ProductionGraphInput.history`, `data-model.md ProductionGraphInput.memories`, `data-model.md ProductionGraphOptions.registry`, `data-model.md ProductionGraphOptions.llm`, `data-model.md ProductionGraphOptions.env`, `data-model.md ChatMetrics.llmCalls`, `data-model.md ChatMetrics.latencyMs`, `data-model.md ChatMetrics.historyMessages`, `data-model.md ChatMetrics.promptTokens`, `data-model.md ChatMetrics.contextBreakdown`, `contracts/http-chat.md` e `contracts/production-graph.md`.
- [x] T014 [US1] Atualizar os testes HTTP/chat/contexto existentes para o trace com `route`/`node`/`answer` único e para o novo comportamento sem default de `strategy` (passando `routerLlm` roteirizado quando o teste precisar de rota específica ou usando fallback `react`): `src/tests/http-chat.test.ts`, `src/tests/chat-errors.test.ts`, `src/tests/chat-conversation.test.ts`, `src/tests/chat-history.test.ts`, `src/tests/chat-context-breakdown.test.ts`, `src/tests/chat-context-summary.test.ts`, `src/tests/chat-token-metrics.test.ts`. Honrar `data-model.md TraceEvent.node`, `data-model.md TraceEvent.route`, `data-model.md RouteDecision.source`, `data-model.md ChatRequest.strategy`, `data-model.md ChatMetrics.llmCalls`, `data-model.md ChatMetrics.latencyMs`, `data-model.md ChatMetrics.historyMessages`, `data-model.md ChatMetrics.promptTokens`, `data-model.md ChatMetrics.contextBreakdown`, `contracts/http-chat.md` e `contracts/trace.md`.
- [x] T015 [P] [US1] Atualizar os testes existentes de memória/aprendizado e seus helpers para tolerar `route`/`node`/`answer` único no trace sem alterar os comportamentos testados: `src/tests/memory-chat.test.ts`, `src/tests/memory-failure.test.ts`, `src/tests/learning-chat.test.ts` e `src/tests/helpers/http-chat.ts`. Honrar `data-model.md TraceEvent.node`, `data-model.md ChatRequest.strategy`, `contracts/http-chat.md` e `contracts/trace.md`.

**Checkpoint**: US1 funcional — `/chat` sem `strategy` roteia automaticamente e executa uma única estratégia com trace/metrics no contrato novo.

---

## Phase 4: User Story 2 - Roteador estruturado com tabela de estratégias (Priority: P1)

**Goal**: O roteador usa `withStructuredOutput` com `route` e `reason`, prompt determinístico com tabela das três estratégias, validação/fallback `react` e contabilização de métricas/usage.

**Independent Test**: `node --import tsx --test src/tests/production-graph.test.ts src/tests/http-chat-router.test.ts` — inspecionar prompt/tabela, decisões válidas e inválidas, fallback e métricas do roteador.

### Tests for User Story 2

> **NOTE: Escrever estes testes PRIMEIRO, confirmar que falham antes da implementação.**

- [x] T016 [US2] Adicionar em `src/tests/production-graph.test.ts` testes de US2: `buildRouterPrompt()` contém a tabela com `react`, `planExecute` e `reflect` e critérios, e é idêntico entre chamadas; roteador chama `withStructuredOutput` e recebe `SystemMessage` com a tabela + `HumanMessage` com o contexto orçado; decisão `{ route, reason }` válida gera `route` com `source: "router"`; rota inválida, `reason` vazio, saída JSON inválida, erro lançado pelo modelo ou ausência de `llm` geram fallback `react` com `source: "fallback"` e justificativa determinística; chamada do roteador soma `llmCalls`/`latencyMs`/`usage`; nenhuma estratégia fora da tabela executa. Honrar `data-model.md RouteDecision.route`, `data-model.md RouteDecision.reason`, `data-model.md RouteDecision.source`, `data-model.md TraceEvent.route`, `data-model.md TraceEvent.reason`, `data-model.md TraceEvent.source`, `data-model.md ProductionGraphState.metrics`, `data-model.md ProductionGraphState.usage`, `contracts/production-graph.md` e `contracts/trace.md`.
- [x] T017 [P] [US2] Adicionar em `src/tests/http-chat-router.test.ts` casos HTTP de fallback do roteador: saída inválida/erro do `routerLlm` retorna `200` usando `react`, com evento `route` `source: "fallback"`, `route: "react"`, `node: "roteador"` e sem `500`; métricas contabilizam a chamada tentada quando observável. Honrar `data-model.md RouteDecision.source`, `data-model.md ProductionGraphState.metrics`, `data-model.md ProductionGraphState.usage`, `data-model.md TraceEvent.node` e `contracts/http-chat.md`.

### Implementation for User Story 2

- [x] T018 [US2] Implementar/refinar em `src/graph/production-graph.ts` o nó `roteador`: runnable via `llm.withStructuredOutput(routeDecisionSchema, { name: "route" })`, invocação `[SystemMessage(ROUTER_SYSTEM_PROMPT), HumanMessage(objective)]`, medição com `CountingCallbackHandler`/`buildMetrics`/`counter.usage()`, revalidação com `safeParse`, fallback determinístico para `react` em erro/ausência de `llm`/saída inválida/rota inexistente/`reason` vazio, verificação de chave disponível no registry, aplicação única de `reflect: true` via `selectStrategy` e emissão de exatamente um evento `route` (`node: "roteador"`). Honrar `data-model.md RouteDecision.route`, `data-model.md RouteDecision.reason`, `data-model.md RouteDecision.source`, `data-model.md ProductionGraphOptions.registry`, `data-model.md ProductionGraphOptions.llm`, `data-model.md ProductionGraphState.route`, `data-model.md ProductionGraphState.routeReason`, `data-model.md ProductionGraphState.routeSource`, `data-model.md ProductionGraphState.selectedStrategy`, `data-model.md ProductionGraphState.nodeName`, `data-model.md ProductionGraphState.metrics`, `data-model.md ProductionGraphState.usage`, `data-model.md TraceEvent.route`, `data-model.md TraceEvent.reason`, `data-model.md TraceEvent.source`, `contracts/production-graph.md` e `contracts/trace.md`.

**Checkpoint**: US2 funcional — decisão estruturada, tabela no prompt, fallback auditável e métricas do roteador cobertos.

---

## Phase 5: User Story 3 - Trace auditável com campo `node` em todo evento (Priority: P2)

**Goal**: Todo evento do grafo tem `node` preenchido, as estratégias são retagueadas para o nó executado, existe exatamente um `answer` final no nó `resposta` e a formatação exibe nó/rota de forma determinística.

**Independent Test**: `node --import tsx --test src/tests/trace.test.ts src/tests/production-graph.test.ts` — verificar `node` em 100% dos eventos, consolidação de `answer`, retagueamento de eventos legados e formatação idempotente.

### Tests for User Story 3

> **NOTE: Escrever estes testes PRIMEIRO, confirmar que falham antes da implementação.**

- [x] T019 [P] [US3] Adicionar em `src/tests/production-graph.test.ts` e `src/tests/trace.test.ts` testes de US3: todo evento retornado tem `node` não vazio; evento `route` tem `node: "roteador"`, `route`, `reason` e `source`; eventos de estratégia (inclusive fake/legado sem `node` ou com outro `node`) são retagueados para `react`, `planExecute` ou `reflect`; eventos `answer` internos são descartados e existe exatamente um `answer` final com `node: "resposta"` e conteúdo igual a `answer`; `formatTrace` exibe `[node]`, formata `route` com justificativa multilinha/indentada e é idempotente. Honrar `data-model.md TraceEvent.type`, `data-model.md TraceEvent.node`, `data-model.md TraceEvent.route`, `data-model.md TraceEvent.reason`, `data-model.md TraceEvent.source`, `data-model.md TraceEvent.content`, `data-model.md GraphNode`, `data-model.md ProductionGraphState.nodeName`, `data-model.md ProductionGraphState.trace`, `data-model.md ProductionGraphResult.trace` e `contracts/trace.md`.

### Implementation for User Story 3

- [x] T020 [US3] Ajustar `src/graph/production-graph.ts` (e `src/agents/trace.ts` se necessário) para garantir o contrato de trace: `tagTraceEvents` sobrescreve o `node` de todos os eventos não-`answer` para `nodeName`; eventos `answer` da estratégia são removidos; o nó `resposta` emite exatamente um evento `answer` com `node: "resposta"`; o trace final é `[route, ...eventosDaEstrategia, answer]`; nenhum evento sai sem `node`. Honrar `data-model.md GraphNode`, `data-model.md TraceEvent.type`, `data-model.md TraceEvent.node`, `data-model.md TraceEvent.route`, `data-model.md TraceEvent.reason`, `data-model.md TraceEvent.source`, `data-model.md ProductionGraphState.nodeName`, `data-model.md ProductionGraphState.answer`, `data-model.md ProductionGraphState.trace`, `data-model.md ProductionGraphResult.answer`, `data-model.md ProductionGraphResult.trace` e `contracts/trace.md`.

**Checkpoint**: US3 funcional — trace auditável, retagueado, com `answer` único e formatação determinística.

---

## Phase 6: User Story 4 - Override explícito de estratégia pelo `/chat` (Priority: P2)

**Goal**: `strategy` opcional no `/chat`: ausente deixa o roteador decidir; presente força a estratégia, registra `route` com `source: "override"` sem chamar o roteador, valida desconhecido com `422` antes do contexto/estratégia e preserva `reflect` sem dupla decoração.

**Independent Test**: `node --import tsx --test src/tests/http-chat-router.test.ts src/tests/http-chat.test.ts` — validar override válido/desconhecido/vazio, ausência de chamada ao roteador, precedência de `404` e reflexão única.

### Tests for User Story 4

> **NOTE: Escrever estes testes PRIMEIRO, confirmar que falham antes da implementação.**

- [x] T021 [P] [US4] Adicionar em `src/tests/http-chat-router.test.ts` testes de US4: `strategy: "plan-and-execute"` executa só o nó `planExecute`, zero chamadas ao roteador e evento `route` com `source: "override"`, `route: "planExecute"`, `node: "roteador"`; `strategy: "react"`/`strategy: "reflect:react"`/`strategy: "reflect:plan-and-execute"` mapeiam para `node` correto; `reflect: true` com nome já `reflect:*` não incrementa `reflectCalls`; `strategy: "bogus"` → `422 UNKNOWN_STRATEGY` com `validStrategies` igual a `registry.names` e zero execuções de roteador/estratégia/contexto; `strategy: "   "` → `400` com issue em `strategy`; conversa inexistente + estratégia desconhecida → `404` com precedência. Honrar `data-model.md ChatRequest.strategy`, `data-model.md ChatRequest.reflect`, `data-model.md ChatRequest.conversationId`, `data-model.md ProductionGraphInput.strategy`, `data-model.md ProductionGraphInput.reflect`, `data-model.md RouteDecision.source`, `data-model.md TraceEvent.route`, `data-model.md TraceEvent.source`, `data-model.md TraceEvent.node`, `contracts/http-chat.md` e `contracts/production-graph.md`.
- [x] T022 [P] [US4] Atualizar `src/tests/http-chat.test.ts` para o novo contrato de override e `strategy` opcional: requisições sem `strategy` passam pelo roteador/fallback e exibem `route`; seleção explícita base/refletida exibe `route` de override; `reflect: true` aplicado uma única vez; `422` mantém `validStrategies: [...registry.names]`; `400` para `strategy` vazia permanece. Honrar `data-model.md ChatRequest.strategy`, `data-model.md ChatRequest.reflect`, `data-model.md ChatMetrics.llmCalls`, `data-model.md ChatMetrics.latencyMs`, `data-model.md ChatMetrics.contextBreakdown`, `contracts/http-chat.md` e `contracts/trace.md`.

### Implementation for User Story 4

- [x] T023 [US4] Implementar o caminho de override e validação: em `src/services/chat-service.ts`, validar `request.strategy` contra `registry.names` antes do recall/contexto (lançando `UnknownStrategyError` com `validStrategies` do registry, preservando precedência de conversa inexistente) e repassar `strategy`/`reflect` ao grafo; em `src/graph/production-graph.ts`, no nó `roteador`, tratar `strategyOverride` sem chamar o modelo, emitindo evento `route` com `source: "override"`, `reason` determinístico, `node: "roteador"` e `route`/`nodeName` via `resolveOverrideRoute`; em `src/http/chat-controller.ts`, preservar o mapeamento de `UnknownStrategyError` → `422`, `ConversationNotFoundError` → `404`, `ChatTimeoutError` → `504` e `500` sem detalhes internos. Honrar `data-model.md ChatRequest.strategy`, `data-model.md ChatRequest.reflect`, `data-model.md ProductionGraphInput.strategy`, `data-model.md ProductionGraphInput.reflect`, `data-model.md RouteDecision.source`, `data-model.md ProductionGraphState.strategyOverride`, `data-model.md ProductionGraphState.selectedStrategy`, `data-model.md ProductionGraphState.nodeName`, `data-model.md TraceEvent.route`, `data-model.md TraceEvent.reason`, `data-model.md TraceEvent.source`, `data-model.md TraceEvent.node`, `contracts/http-chat.md` e `contracts/production-graph.md`.

**Checkpoint**: US4 funcional — override validado, auditável, sem chamada indevida ao roteador e com erros HTTP preservados.

---

## Phase 7: User Story 5 - Contexto único e orçado para roteador e estratégia (Priority: P2)

**Goal**: O nó `contexto` monta o prompt orçado uma única vez (resumo, janela, memórias, pedido) e o mesmo `objective` alimenta roteador e estratégia; o breakdown final reflete a estratégia escolhida.

**Independent Test**: `node --import tsx --test src/tests/production-graph.test.ts src/tests/chat-context-budget.test.ts` — verificar uma única chamada ao builder, mesmo prompt para roteador/estratégia, cortes e breakdown com `system` da estratégia escolhida.

### Tests for User Story 5

> **NOTE: Escrever estes testes PRIMEIRO, confirmar que falham antes da implementação.**

- [x] T024 [US5] Adicionar em `src/tests/production-graph.test.ts` testes de US5: com resumo/histórico/memórias e `CONTEXT_BUDGET_*` baixos, o nó `contexto` chama o builder uma vez; roteador e estratégia recebem o mesmo `objective` orçado; cortes respeitam resumo/janela/memórias; `answer` ajusta `contextBreakdown.system` ao `systemPrompt` da estratégia escolhida (0 quando ausente) e recalcula `total` exato; entradas não são mutadas; `historyMessages` permanece total carregado via chat. Honrar `data-model.md ProductionGraphInput.message`, `data-model.md ProductionGraphInput.summary`, `data-model.md ProductionGraphInput.history`, `data-model.md ProductionGraphInput.memories`, `data-model.md ProductionGraphOptions.env`, `data-model.md ProductionGraphState.objective`, `data-model.md ProductionGraphState.contextBreakdown`, `data-model.md ProductionGraphResult.contextBreakdown`, `data-model.md ChatMetrics.historyMessages`, `data-model.md ChatMetrics.contextBreakdown` e `contracts/production-graph.md`.
- [x] T025 [P] [US5] Adicionar/ajustar em `src/tests/chat-context-budget.test.ts` e `src/tests/context-budget-config.test.ts` cenários HTTP/runChat com grafo: budgets baixos aplicados ao prompt único, variáveis inválidas caem no padrão sem falhar, teto `0` omite seção, breakdown final coerente com a estratégia escolhida, sem regressão nas estratégias `react`, `plan-and-execute`, refletidas e override. Honrar `data-model.md ChatMetrics.promptTokens`, `data-model.md ChatMetrics.contextBreakdown`, `data-model.md ProductionGraphResult.contextBreakdown`, `contracts/http-chat.md` e `contracts/production-graph.md`.

### Implementation for User Story 5

- [x] T026 [US5] Implementar/refinar em `src/graph/production-graph.ts` o nó `contexto` e o ajuste de breakdown: chamar `parseContextBudget(env ?? process.env)` e `buildContext({ summary, history, memories, objective: message })` sem `system` uma única vez; guardar `objective`/`contextBreakdown`; no nó `resposta`, usar `adjustBreakdownSystem(breakdown, selectedStrategy.systemPrompt)` e devolver `contextBreakdown` no `ProductionGraphResult`; garantir pureza das entradas. Honrar `data-model.md ProductionGraphInput.message`, `data-model.md ProductionGraphInput.summary`, `data-model.md ProductionGraphInput.history`, `data-model.md ProductionGraphInput.memories`, `data-model.md ProductionGraphOptions.env`, `data-model.md ProductionGraphState.objective`, `data-model.md ProductionGraphState.contextBreakdown`, `data-model.md ProductionGraphState.selectedStrategy`, `data-model.md ProductionGraphResult.contextBreakdown` e `contracts/production-graph.md`.

**Checkpoint**: US5 funcional — contexto único, orçado e coerente para roteador, estratégia e métricas.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Fechar validação integrada, regressões e aderência aos contratos.

- [x] T027 Executar `npm run typecheck` e `npm test`; corrigir regressões restantes em `src/tests/**` sem enfraquecer asserts de persistência, histórico, resumo, memórias, aprendizado, timeout e erros; garantir que todos os testes antigos migrados e novos estejam verdes. Honrar `contracts/http-chat.md`, `contracts/trace.md` e `contracts/production-graph.md`.
- [x] T028 [P] Validar os cenários de `specs/014-unified-production-graph/quickstart.md` pelos comandos de teste listados, conferindo roteamento, fallback, override, trace com `node`/`route`/`answer` único, contexto orçado e preservação dos comportamentos existentes; confirmar execução offline sem `.env`, rede ou criação de arquivos em `data/`. Honrar `contracts/http-chat.md`, `contracts/production-graph.md` e `contracts/trace.md`.
- [x] T029 [P] Revisar `src/graph/production-graph.ts`, `src/agents/trace.ts`, `src/services/chat-service.ts` e `src/http/*.ts` para confirmar pureza dos helpers, ausência de segredos/prompts impressos, determinismo de `buildRouterPrompt`/`formatTrace` e cobertura de todos os campos restritos de `data-model.md GraphNode`, `data-model.md RouteDecision.route`, `data-model.md RouteDecision.reason`, `data-model.md RouteDecision.source`, `data-model.md TraceEvent.node`, `data-model.md TraceEvent.route`, `data-model.md TraceEvent.reason`, `data-model.md TraceEvent.source`, `data-model.md ProductionGraphInput.strategy`, `data-model.md ProductionGraphInput.reflect`, `data-model.md ProductionGraphOptions.llm`, `data-model.md ProductionGraphOptions.env`, `data-model.md ProductionGraphState.selectedStrategy`, `data-model.md ProductionGraphState.nodeName`, `data-model.md ProductionGraphResult.answer`, `data-model.md ProductionGraphResult.trace`, `data-model.md ProductionGraphResult.contextBreakdown`, `data-model.md ChatRequest.strategy`, `data-model.md ChatRequest.reflect` e `data-model.md ChatMetrics.llmCalls`.

**Checkpoint**: Suíte completa verde, quickstart validado e contratos aderentes.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: sem dependências; inicia imediatamente.
- **Foundational (Phase 2)**: depende do Setup; bloqueia todas as user stories.
- **US1 (Phase 3, P1)**: depende do Foundational; cria o grafo e a integração base do `/chat`.
- **US2 (Phase 4, P1)**: depende do Foundational + grafo base da US1 (refina o nó `roteador` e seus testes).
- **US3 (Phase 5, P2)**: depende do Foundational + grafo base da US1; pode evoluir em paralelo à US2/US4 em arquivos de teste distintos, mas compartilha `src/graph/production-graph.ts`.
- **US4 (Phase 6, P2)**: depende do Foundational + US1 (grafo/`runChat`) e complementa override/validação; compartilha `production-graph.ts` e `chat-service.ts`.
- **US5 (Phase 7, P2)**: depende do Foundational + US1; refina nó `contexto`/breakdown em `production-graph.ts`.
- **Polish (Phase 8)**: depende de todas as user stories.

### User Story Dependencies

- **US1 (P1)**: entrega MVP executável sozinha (grafo + roteamento automático + `/chat`).
- **US2 (P1)**: aprofunda o roteador (tabela/estruturado/fallback/métricas) sobre o grafo da US1.
- **US3 (P2)**: garante o contrato de trace auditável (node/route/answer único/formatação) sobre o grafo da US1.
- **US4 (P2)**: adiciona override/validação HTTP sobre US1.
- **US5 (P2)**: garante contexto único/orçado e breakdown final sobre US1.

### Within Each User Story

- Testes primeiro, falhando antes da implementação correspondente.
- Helper/tipo puro antes da integração.
- Implementação do grafo antes da fiação HTTP/serviço quando aplicável.
- Migração dos testes existentes afetados antes do checkpoint da story.

### Parallel Opportunities

- T002 e T006 podem ser iniciados em paralelo após T001 (arquivos diferentes).
- T007 depende de T002 (tipos de trace/rota); T008 depende de T007 no mesmo arquivo.
- T010 e T011 em paralelo (arquivos de teste diferentes).
- T014 e T015 em paralelo após T013 (conjuntos de testes diferentes; coordenar apenas se ambos tocarem `src/tests/helpers/http-chat.ts`).
- T016 e T017 em paralelo (arquivos de teste diferentes).
- T021 e T022 em paralelo (arquivos de teste diferentes).
- T024 e T025 em paralelo (arquivos de teste diferentes).
- T028 e T029 em paralelo após T027.

---

## Parallel Example: Foundational

```bash
# Após T001, iniciar em paralelo os arquivos independentes:
Task: "Atualizar src/agents/strategy.ts com GraphNode/RouteEvent/node obrigatório (T002)"
Task: "Alterar src/http/schemas.ts para strategy opcional sem default (T006)"
# Depois de T002, seguir com os helpers puros:
Task: "Criar helpers do roteador em src/graph/production-graph.ts (T007)"
```

## Parallel Example: User Story 1

```bash
# Escrever os testes das histórias em paralelo antes da implementação:
Task: "Criar src/tests/production-graph.test.ts para US1 (T010)"
Task: "Criar src/tests/http-chat-router.test.ts para US1 (T011)"
```

## Parallel Example: User Story 4 and 5 tests

```bash
Task: "Adicionar casos de override em src/tests/http-chat-router.test.ts (T021)"
Task: "Atualizar src/tests/http-chat.test.ts para override/strategy opcional (T022)"
Task: "Adicionar casos de contexto único em src/tests/production-graph.test.ts (T024)"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Completar Phase 1 (Setup).
2. Completar Phase 2 (Foundational — trace `node`/`route`, schema opcional, helpers puros).
3. Completar Phase 3 (US1 — grafo unificado + `/chat` roteando automaticamente).
4. **STOP and VALIDATE** os testes de US1 (`production-graph.test.ts`, `http-chat-router.test.ts` e suíte existente migrada).
5. Deploy/demo se pronto.

### Incremental Delivery

1. Setup + Foundational → contrato de trace e helpers prontos.
2. US1 → grafo unificado funcional e MVP do `/chat` com roteamento automático.
3. US2 → roteador estruturado, tabela, fallback e métricas completos.
4. US3 → trace auditável com `node`/`route`/`answer` único e formatação determinística.
5. US4 → override explícito e validação `422`/`400` no `/chat`.
6. US5 → contexto único/orçado e breakdown final coerente.
7. Polish → gates, quickstart e revisão de pureza/segurança.

### Parallel Team Strategy

1. Time completa Setup + Foundational em conjunto.
2. Com o Foundational pronto, US1 deve ser concluída primeiro (base do grafo/`runChat`).
3. Depois de US1, US2/US3/US4/US5 podem avançar em paralelo por história, coordenando edições concorrentes em `src/graph/production-graph.ts` e `src/services/chat-service.ts`.
4. Polish final integra e valida todas as histórias.

---

## Notes

- [P] tasks = arquivos diferentes, sem dependências pendentes.
- [Story] label mapeia a tarefa à user story da spec.
- Cada história é independentemente testável após o Foundational (US1 é pré-requisito prático das demais por criar o grafo).
- Escrever testes antes da implementação correspondente e confirmar falha.
- Manter `npm run typecheck` e `npm test` verdes ao final de cada checkpoint.
- Nenhuma tarefa deve imprimir prompts, segredos, ler `.env` ou criar arquivos em `data/` durante testes.
