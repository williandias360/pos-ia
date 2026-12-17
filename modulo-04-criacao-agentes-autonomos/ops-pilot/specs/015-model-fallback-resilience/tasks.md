# Tasks: Resiliência de Modelo com Fallback

**Input**: Design documents from `/specs/015-model-fallback-resilience/`

**Prerequisites**: plan.md (required), spec.md (required), research.md, data-model.md, contracts/, quickstart.md

**Tests**: A spec exige testes determinísticos offline (FR-017), portanto cada história inclui tarefas de teste antes da implementação correspondente.

**Organization**: Tarefas agrupadas por história de usuário para implementação e validação independentes.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Pode rodar em paralelo (arquivos diferentes, sem dependências pendentes)
- **[Story]**: História de usuário correspondente (`US1`, `US2`, `US3`, `US4`)
- Caminhos de arquivo exatos estão em cada descrição

## Path Conventions

- Projeto único: `src/` na raiz do repositório; testes em `src/tests/**`

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Deixar a nova variável de ambiente descoberta localmente sem tocar em `.env` nem em segredos.

- [X] T001 Adicionar `OPENROUTER_MODEL_FALLBACK=` (valor em branco, opcional) ao exemplo `.env.example`, mantendo `OPENROUTER_API_KEY` e `OPENROUTER_MODEL` como obrigatórios; não ler nem modificar `.env`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Contratos, erro de domínio, tracker de turno e wrapper resiliente compartilhados por todas as histórias.

**⚠️ CRITICAL**: Nenhuma história pode começar antes desta fase estar completa.

- [X] T002 [P] Escrever testes unitários de base em `src/tests/model-resilience.test.ts` para os helpers do tracker (escopo isolado, `withModelNode`, snapshot com precedência de `modelUsed`) e para o código/mensagem de `ModelUnavailableError`
- [X] T003 [P] Adicionar a variante `{ type: "fallback"; from: string; to: string; node: GraphNode }` a `TraceEvent` em `src/agents/strategy.ts` (ver `data-model.md` `ModelFallbackEvent.from`, `ModelFallbackEvent.to`, `ModelFallbackEvent.node`)
- [X] T004 Renderizar `fallback` de forma determinística em `src/agents/trace.ts` no formato `[node] fallback: <from> → <to>` (depende de T003)
- [X] T005 [P] Adicionar `ModelUnavailableError` em `src/agents/errors.ts` (ver `data-model.md` `ModelUnavailablePayload.code` e `ModelUnavailablePayload.message`)
- [X] T006 [P] Estender `ScriptedChatModel` em `src/tests/helpers/scripted-chat-model.ts` para aceitar entradas `Error` no roteiro, lançando-as após contabilizar a chamada e preservando o comportamento atual para `AIMessage`
- [X] T007 Implementar as primitivas do tracker em `src/agents/model-resilience.ts`: `createModelResilienceTracker`, `runWithModelResilience`, `withModelNode`, `recordModelFallback`, `recordModelUsed` e `readModelResilienceSnapshot` (ver `data-model.md` `ModelResilienceSnapshot.modelUsed`; depende de T002)
- [X] T008 Implementar o núcleo de `ResilientChatModel` em `src/agents/model-resilience.ts`: wrapper `BaseChatModel`, `_generate`, `bindTools`, compatibilidade com `withStructuredOutput`, `withRetry` no primário, `withFallbacks([reserva])` opcional, registro de fallback/modelo usado, tradução de falha total em `ModelUnavailableError` e propagação de abort/timeout (ver `data-model.md` `ResilientModelOptions.maxAttempts`; depende de T003, T005 e T007)

**Checkpoint**: Fundação pronta — as histórias podem seguir em ordem de prioridade.

---

## Phase 3: User Story 1 - Fallback automático para modelo reserva (Priority: P1) 🎯 MVP

**Goal**: O primário tenta novamente em falha transitória e, ao esgotar as tentativas, o reserva configurado atende a chamada mantendo o contrato `200` do `/chat`.

**Independent Test**: Executar um turno com modelos roteirizados offline; verificar retry bem-sucedido sem fallback, fallback bem-sucedido com evento no nó correto e execução de uma única estratégia.

### Tests for User Story 1

- [X] T009 [P] [US1] Adicionar testes unitários em `src/tests/model-resilience.test.ts` para primário que falha e sucede no retry (sem chamada ao reserva, sem evento `fallback`, `modelUsed` primário), primário que esgota tentativas e reserva responde (evento `fallback`, `modelUsed` reserva, repetição determinística) e para o seam `applyRetry`
- [X] T010 [P] [US1] Adicionar testes de integração em `src/tests/production-graph.test.ts` para fallback no nó `roteador` e em cada nó de estratégia (`react`, `planExecute`, `reflect`), verificando exatamente um evento `route`, uma única estratégia executada e um `answer` final

### Implementation for User Story 1

- [X] T011 [P] [US1] Atualizar a fábrica em `src/agents/model.ts` para validar o ambiente com `zod`, criar o primário e o reserva `ChatOpenAI` com a mesma chave/URL base/`temperature: 0` e retornar `ResilientChatModel` (ver `data-model.md` `ModelConfig.apiKey`, `ModelConfig.primaryModel`, `ModelConfig.fallbackModel`; depende de T008)
- [X] T012 [US1] Abrir o escopo do tracker por turno no grafo em `src/graph/production-graph.ts` com `runWithModelResilience` ao redor de `compiled.invoke`, envolver a chamada do roteador com `withModelNode("roteador", ...)` e a execução da estratégia com `withModelNode(nodeName, ...)` (depende de T007 e T011)
- [X] T013 [US1] Implementar o helper puro `mergeFallbackEvents` em `src/agents/model-resilience.ts` e usá-lo no resultado do grafo em `src/graph/production-graph.ts` para inserir fallbacks do roteador após `route`, fallbacks de estratégia após os eventos da estratégia e antes do `answer` final (ver `data-model.md` `ModelFallbackEvent.node`; depende de T012)

**Checkpoint**: US1 funcional e testável isoladamente (MVP).

---

## Phase 4: User Story 2 - Falha total de modelos retorna 503 (Priority: P1)

**Goal**: Quando nenhum modelo responde, o `/chat` retorna `503 MODEL_UNAVAILABLE` genérico, sem persistir o turno e sem mascarar `400`, `404`, `422` ou `504`.

**Independent Test**: Simular primário sem reserva e primário+reserva falhando; verificar `ModelUnavailableError`, corpo `503` sem detalhes internos, nenhuma persistência e precedência dos erros existentes.

### Tests for User Story 2

- [X] T014 [P] [US2] Adicionar testes unitários em `src/tests/model-resilience.test.ts` para primário sem reserva que esgota tentativas, primário+reserva que falham e erro de abort que não é convertido em `ModelUnavailableError`
- [X] T015 [P] [US2] Adicionar cenários HTTP em `src/tests/http-chat-router.test.ts` e `src/tests/chat-errors.test.ts` para `503` com `{ code, message }`, ausência de `answer`/`trace`/`metrics`/`conversationId`, zero `append` no store, e preservação de `400`, `404`, `422` e `504` sem substituição por `503`

### Implementation for User Story 2

- [X] T016 [P] [US2] Adicionar `ModelUnavailablePayload` e `modelUnavailablePayload` em `src/http/error-payloads.ts` (ver `data-model.md` `ModelUnavailablePayload.code` e `ModelUnavailablePayload.message`)
- [X] T017 [US2] Estender `ChatErrorCode`/`ChatErrorPayload` e mapear `ModelUnavailableError` para `503` em `src/http/chat-controller.ts` antes do tratamento genérico `500` (depende de T016)
- [X] T018 [P] [US2] Relançar `ModelUnavailableError` no nó `roteador` em `src/graph/production-graph.ts` em vez de convertê-lo em fallback de rota, preservando o fallback de rota para saídas estruturadas inválidas; manter o `append` em `src/services/chat-service.ts` somente após sucesso (depende de T012)

**Checkpoint**: US2 funcional; indisponibilidade total de modelo deixa de cair em `500`.

---

## Phase 5: User Story 3 - Observabilidade do fallback e do modelo usado (Priority: P2)

**Goal**: Expor no trace o evento `fallback` com nó de origem e em `metrics.modelUsed` o modelo efetivo do turno, preservando determinismo e os campos de métricas existentes.

**Independent Test**: Executar turnos só com primário, com retry e com fallback no roteador/estratégia; comparar trace formatado, `modelUsed` e demais métricas, inclusive em turnos concorrentes.

### Tests for User Story 3

- [X] T019 [P] [US3] Adicionar testes em `src/tests/trace.test.ts` para formatação determinística/idempotente de `fallback` com `[node] fallback: <from> → <to>` e presença de `node` em todos os eventos
- [X] T020 [P] [US3] Adicionar testes em `src/tests/production-graph.test.ts` para `modelUsed` igual ao primário, ao reserva quando houve fallback e `null` sem chamada; ordem dos eventos `fallback`; exatamente um `route`/um `answer`; e isolamento de turnos concorrentes
- [X] T021 [P] [US3] Adicionar/ajustar asserções de `metrics.modelUsed` em `src/tests/http-chat-router.test.ts`, `src/tests/http-chat.test.ts`, `src/tests/chat-history.test.ts`, `src/tests/learning-chat.test.ts`, `src/tests/chat-token-metrics.test.ts`, `src/tests/chat-context-breakdown.test.ts` e `src/tests/conversa-longa-script.test.ts`, mantendo os demais campos do contrato `200`

### Implementation for User Story 3

- [X] T022 [US3] Adicionar `modelUsed: string | null` a `ProductionGraphResult` em `src/graph/production-graph.ts`, lendo o snapshot do tracker e usando o modelo primário configurado em `options.env` quando um dublê não expuser identidade e `llmCalls > 0` (ver `data-model.md` `ProductionGraphResult.modelUsed`; depende de T013)
- [X] T023 [US3] Adicionar `modelUsed: string | null` a `ChatMetrics` em `src/services/chat-service.ts` e propagar `result.modelUsed` no objeto de métricas do `ChatRunResult` retornado ao controller (ver `data-model.md` `ChatMetrics.modelUsed`; depende de T022)

**Checkpoint**: US3 funcional; todo `200` do `/chat` inclui `modelUsed` e o trace é auditável.

---

## Phase 6: User Story 4 - Configuração opcional do modelo reserva (Priority: P2)

**Goal**: `OPENROUTER_MODEL_FALLBACK` é opcional; ausente, em branco ou igual ao primário não cria reserva distinto, mantendo retry e validação das variáveis obrigatórias.

**Independent Test**: Construir o modelo com diferentes combinações de ambiente e validar criação do wrapper, ausência de reserva, erros obrigatórios e uso da fábrica por arena/bench.

### Tests for User Story 4

- [X] T024 [P] [US4] Atualizar `src/tests/model.test.ts` para validar `OPENROUTER_MODEL_FALLBACK` preenchido (reserva distinto), ausente, vazio/branco e igual ao primário após `trim`; preservar `ModelConfigError` para `OPENROUTER_API_KEY`/`OPENROUTER_MODEL` ausentes; validar `ResilientChatModel`, nomes dos modelos e configuração do primário (URL base, temperatura)
- [X] T025 [US4] Adicionar teste de regressão em `src/tests/model.test.ts` confirmando que o `ResilientChatModel` retornado pela fábrica preserva a interface `BaseChatModel` e é aceito por `createReactStrategy` (`src/agents/react.ts`), `createPlanAndExecuteStrategy` (`src/agents/plan-and-execute.ts`) e `withReflection` (`src/agents/reflection.ts`) sem alterar os contratos de saída que arena/bench consomem (depende de T024)

### Implementation for User Story 4

- [X] T026 [US4] Normalizar `OPENROUTER_MODEL_FALLBACK` em `src/agents/model.ts`: `trim`, valor vazio/branco ou igual ao primário normalizado resulta em `undefined`; só criar reserva quando houver nome distinto (ver `data-model.md` `ModelConfig.fallbackModel`; depende de T011)
- [X] T027 [US4] Ajustar tipos/retornos e integrações dos consumidores em `src/agents/model.ts` (`createModel`), `src/arena.ts`, `src/bench.ts` e `src/http/server.ts` para usar o modelo resiliente sem alterar contratos de saída (depende de T026)

**Checkpoint**: Ambientes existentes sem fallback continuam operando; o reserva é opcional e explícito.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Validação final, determinismo, segurança e quickstart.

- [X] T028 [P] Executar `npm run typecheck` e `npm test`, corrigindo regressões em `src/tests/**` para manter typecheck e suíte verdes
- [X] T029 [P] Auditar `src/agents/model.ts`, `src/agents/model-resilience.ts`, `src/agents/trace.ts` e `src/http/chat-controller.ts` para garantir ausência de leitura de `.env`/segredos em testes, resposta `503` sem detalhes do provedor, trace determinístico e isolamento de turnos concorrentes
- [X] T030 Executar os cenários de `specs/015-model-fallback-resilience/quickstart.md` e atualizar o próprio `quickstart.md` somente se algum comando ou cenário divergir da implementação (depende de T028)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: sem dependências.
- **Foundational (Phase 2)**: depende de Setup; bloqueia todas as histórias.
- **User Stories (Phase 3+)**: dependem da Phase 2; executar em prioridade `US1 → US2 → US3 → US4` (US1/US2 são P1; US3/US4 são P2).
- **Polish (Phase 7)**: depende das histórias desejadas completas; T030 depende de T028.

### User Story Dependencies

- **US1 (P1)**: depende da Phase 2; entrega o MVP de retry/fallback.
- **US2 (P1)**: depende da Phase 2 e da integração do grafo da US1 (T012) para o rethrow do roteador.
- **US3 (P2)**: depende da Phase 2 e da integração da US1 (T013) para eventos e `modelUsed`.
- **US4 (P2)**: depende do núcleo da fábrica da US1 (T011) e refina a opcionalidade/normalização.

### Within Each User Story

- Testes escritos primeiro e falhando antes da implementação correspondente.
- Tipos/erros antes do wrapper; wrapper antes da fábrica; fábrica antes do grafo; grafo antes do `modelUsed`/HTTP.
- Implementação antes das asserções de integração e do polish.

### Parallel Opportunities

- Phase 2: T002, T003, T005 e T006 são [P] (arquivos diferentes); T004 depende de T003; T007 depende de T002; T008 depende de T003/T005/T007.
- US1: T009 e T010 são [P] entre si; T011 é [P] com T009/T010 (arquivo `src/agents/model.ts`); T012 depende de T011; T013 depende de T012.
- US2: T014 e T015 são [P]; T016 é [P] e pode rodar junto de T014/T015; T017 depende de T016; T018 é [P] com T016/T017 (arquivo `production-graph.ts`), dependendo de T012.
- US3: T019, T020 e T021 são [P] entre si; T022 depende de T013; T023 depende de T022.
- US4: T024 é [P]; T025 usa o mesmo arquivo de teste e depende de T024; T026 depende de T011; T027 depende de T026.
- Polish: T028 e T029 são [P]; T030 depende de T028.

---

## Parallel Example: User Story 1

```bash
# Testes da US1 em arquivos diferentes (após a Phase 2):
Task: "T009 [US1] Testes unitários de retry/fallback em src/tests/model-resilience.test.ts"
Task: "T010 [US1] Testes de fallback por nó em src/tests/production-graph.test.ts"

# Fábrica e testes podem começar juntos após T008:
Task: "T011 [US1] Atualizar a fábrica resiliente em src/agents/model.ts"
```

## Parallel Example: User Story 3

```bash
# Asserções de observabilidade em paralelo:
Task: "T019 [US3] Testes de formatação de fallback em src/tests/trace.test.ts"
Task: "T020 [US3] Testes de modelUsed/ordem/concorrência em src/tests/production-graph.test.ts"
Task: "T021 [US3] Ajustar asserções de metrics.modelUsed nos testes HTTP"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Concluir Phase 1: Setup.
2. Concluir Phase 2: Foundational (tracker, erro, wrapper, tipos, helper de teste).
3. Concluir Phase 3: US1 (retry + fallback + integração no grafo).
4. **STOP and VALIDATE**: rodar `npm run typecheck` e os testes de `model-resilience.test.ts`/`production-graph.test.ts`; confirmar `200` com fallback e evento no trace.
5. Entregar o MVP incremental.

### Incremental Delivery

1. Setup + Foundational → base pronta.
2. US1 → retry/fallback funcionando → MVP.
3. US2 → falha total em `503 MODEL_UNAVAILABLE` sem persistência.
4. US3 → `modelUsed` e trace auditável em todo `200`.
5. US4 → configuração opcional e consumidores de runtime.
6. Polish → typecheck, suíte completa, auditoria e quickstart.

### Parallel Team Strategy

1. Time conclui Setup + Foundational junto.
2. Depois da Phase 2:
   - Pessoa A: US1 (fábrica + grafo + testes).
   - Pessoa B: US2 (erro HTTP + testes de `503`) após T012.
   - Pessoa C: US3 (observabilidade) após T013.
   - Pessoa D: US4 (normalização/config) após T011.
3. Integrar e validar cada checkpoint antes de seguir.

---

## Notes

- `[P]` indica tarefas em arquivos diferentes sem dependência pendente.
- Todo teste deve ser offline, determinístico, sem rede, banco ou leitura de `.env`.
- Nenhuma migração ou schema SQLite é criado nesta feature.
- `ModelUnavailableError` não expõe `cause`, stack, provedor ou payload bruto.
- Fallback de rota do roteador para `react` continua distinto do evento `fallback` de modelo.
- Consultar `data-model.md` para as restrições canônicas dos campos citados nas tarefas.
