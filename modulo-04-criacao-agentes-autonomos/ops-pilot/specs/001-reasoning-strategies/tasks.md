---
description: "Task list for Núcleo de Raciocínio e Arena de Estratégias"
---

# Tasks: Núcleo de Raciocínio e Arena de Estratégias

**Input**: Design documents from `/specs/001-reasoning-strategies/`

**Prerequisites**: `plan.md` (required), `spec.md` (required), `research.md`, `data-model.md`, `contracts/`, `quickstart.md`

**Tests**: Included. A spec exige testes determinísticos de store e formatação de trace (FR-016) e a constituição exige teste para toda lógica nova.

**Organization**: Tarefas agrupadas por user story para permitir implementação e validação independentes.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Pode rodar em paralelo (arquivos diferentes, sem dependência de tarefa incompleta)
- **[Story]**: User story correspondente (`US1`, `US2`, `US3`, `US4`)
- Todos os caminhos são relativos à raiz do repositório

## Path Conventions

- Projeto único: código em `src/`, testes em `src/tests/**` (conforme a constituição)
- Entradas CLI: `src/arena.ts` e `src/scripts/seed.ts`
- Design docs: `specs/001-reasoning-strategies/`

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Preparar comandos e configuração compartilhada.

- [X] T001 Add the `seed` npm script (`tsx src/scripts/seed.ts`) to `package.json` and confirm the required dependencies from `plan.md` are present.
- [X] T002 [P] Add a `DATABASE_URL=` placeholder (no secret values) to `.env.example`.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Contrato de estratégia, erros, trace, métricas, fábrica de modelo, store em memória, fixtures e ferramentas. Nenhuma user story começa antes desta fase.

**⚠️ CRITICAL**: Esta fase bloqueia todas as user stories.

- [X] T003 Create `src/agents/strategy.ts` with `ReasoningInput`, `RunOptions`, `TraceEvent`, `RunMetrics`, `StrategyResult` and `ReasoningStrategy`, citing `data-model.md` (`ReasoningInput.objective`, `ReasoningInput.context`, `TraceEvent.type`, `TraceEvent.content`, `TraceEvent.tool`, `TraceEvent.args`, `TraceEvent.steps`, `RunMetrics.llmCalls`, `RunMetrics.latencyMs`, `RunOptions.maxIterations`, `StrategyResult.answer`, `StrategyResult.trace`, `StrategyResult.metrics`, `ReasoningStrategy.name`, `ReasoningStrategy.run`).
- [X] T004 [P] Create `src/agents/errors.ts` with `DomainError` and the subclasses listed in `plan.md`; each error carries a stable `code` and a message.
- [X] T005 [P] Add failing deterministic trace tests in `src/tests/trace.test.ts` covering `data-model.md` (`TraceEvent.type`, `TraceEvent.content`, `TraceEvent.tool`, `TraceEvent.args`, `TraceEvent.steps`) for empty trace, all event types, sorted JSON args and multiline content.
- [X] T006 [P] Create `src/agents/trace.ts` with LangChain message-to-`TraceEvent` conversion and pure `formatTrace(events)`; format must be stable, numbered and free of timestamps.
- [X] T007 [P] Add failing model factory tests in `src/tests/model.test.ts` covering missing `OPENROUTER_API_KEY`/`OPENROUTER_MODEL`, `temperature: 0` and the OpenRouter base URL, without network calls.
- [X] T008 [P] Create `src/agents/model.ts` with `createChatModelFromEnv(env = process.env)`, zod validation and a single `ChatOpenAI` configuration path.
- [X] T009 [P] Create `src/agents/metrics.ts` with `CountingCallbackHandler` (`handleChatModelStart`), `IterationGuardCallback` and latency helpers, citing `data-model.md` (`RunMetrics.llmCalls`, `RunMetrics.latencyMs`).
- [X] T010 [P] Create `src/store/ops-store.ts` with the `OpsStore` interface, citing `data-model.md` (`Service.id`, `Service.name`, `Service.criticality`, `Service.createdAt`, `Service.updatedAt`, `Alert.id`, `Alert.serviceId`, `Alert.title`, `Alert.severity`, `Alert.status`, `Alert.createdAt`, `Alert.resolvedAt`, `Incident.id`, `Incident.title`, `Incident.serviceId`, `Incident.severity`, `Incident.status`, `Incident.openedAt`, `Incident.resolvedAt`, `Incident.createdAt`, `Incident.updatedAt`).
- [X] T011 [P] Create `src/store/fixtures.ts` with pure `buildSeedData()` and the exact seed rows from `data-model.md`: 5 services, 6 alerts (3 `firing`, 3 `resolved`) and 1 open incident (`inc-001`).
- [X] T012 [P] Add failing store and tool tests in `src/tests/store.test.ts` covering fixture counts, `Alert.status` filtering, `Service.id`/`Service.name` lookup, incident open/resolve transitions, `Incident.status` errors and defensive copies.
- [X] T013 Create `src/store/in-memory.ts` with `InMemoryOpsStore` implementing `OpsStore`, resolving services by ID or exact name and enforcing `data-model.md` state transitions (`open -> resolved`).
- [X] T014 Create `src/agents/tools.ts` with `list_alerts`, `open_incident` and `resolve_incident` using zod schemas from `contracts/tools.md`; return structured `{ ok: true }` or `{ ok: false, error }` results.
- [X] T015 [P] Create `src/tests/helpers/scripted-chat-model.ts` implementing `_generate`, `bindTools` and `withStructuredOutput` with scripted responses and no network access.

**Checkpoint**: Foundation ready — US1, US2 and US4 can start in parallel.

---

## Phase 3: User Story 1 - Executar uma estratégia sobre o cenário de plantão (Priority: P1) 🎯 MVP

**Goal**: Executar a estratégia ReAct sobre o cenário semeado e devolver resposta, trace completo e métricas, respeitando o limite de iterações.

**Independent Test**: `node --import tsx --test src/tests/react.test.ts` com `ScriptedChatModel`, verificando `thought`/`action`/`observation`/`answer`, contagem de LLM e parada no limite.

### Tests for User Story 1

- [X] T016 [P] [US1] Add failing ReAct tests in `src/tests/react.test.ts` covering `data-model.md` (`TraceEvent.thought`, `TraceEvent.action`, `TraceEvent.observation`, `TraceEvent.answer`, `RunMetrics.llmCalls`, `RunOptions.maxIterations`), including a tool call followed by observation and a partial trace when the limit is hit.

### Implementation for User Story 1

- [X] T017 [US1] Implement `createReactStrategy` in `src/agents/react.ts` with `createReactAgent`, `streamMode: "values"`, injected `llm`/`tools`, message-to-trace conversion and the final `answer`, citing `data-model.md` (`ReasoningStrategy.name`, `ReasoningStrategy.run`, `ReasoningInput.objective`, `StrategyResult.answer`, `StrategyResult.trace`, `StrategyResult.metrics`).
- [X] T018 [US1] Add the iteration guard and partial-trace handling in `src/agents/react.ts`, using `CountingCallbackHandler`/`IterationGuardCallback` and `recursionLimit`, citing `data-model.md` (`RunOptions.maxIterations`, `RunMetrics.llmCalls`, `StrategyResult.answer`).

**Checkpoint**: US1 functional and independently testable; this is the MVP.

---

## Phase 4: User Story 2 - Planejar e executar com replanejamento (Priority: P2)

**Goal**: Executar Plan-and-Execute com planner, executor de um passo por iteração e replanner que revisa o restante, com máximo de 8 passos.

**Independent Test**: `node --import tsx --test src/tests/plan-and-execute.test.ts` com planner/executor/replanner roteirizados, verificando ordem dos eventos, um passo por iteração, replanejamento e cap de 8.

### Tests for User Story 2

- [X] T019 [P] [US2] Add failing Plan-and-Execute tests in `src/tests/plan-and-execute.test.ts` covering `data-model.md` (`TraceEvent.plan`, `TraceEvent.critique`, `TraceEvent.action`, `TraceEvent.observation`, `TraceEvent.answer`, `RunOptions.maxIterations`), including invalid plans and the 8-step cap.

### Implementation for User Story 2

- [X] T020 [US2] Add plan/replan zod schemas and pure `capSteps`/`validatePlan` helpers in `src/agents/plan-and-execute.ts`, citing `data-model.md` (`TraceEvent.steps`, `RunOptions.maxIterations`).
- [X] T021 [US2] Implement the planner and replanner adapters in `src/agents/plan-and-execute.ts` using `llm.withStructuredOutput(...)`, recording `TraceEvent.plan` and `TraceEvent.critique`.
- [X] T022 [US2] Implement the executor adapter in `src/agents/plan-and-execute.ts` to run exactly one plan step per iteration with the injected tools, recording `TraceEvent.action` and `TraceEvent.observation`.
- [X] T023 [US2] Build the `StateGraph` in `src/agents/plan-and-execute.ts` with `planner`, `executor`, `replanner` and a conditional edge that ends when there are no remaining steps, when done, or when the iteration limit is reached.
- [X] T024 [US2] Implement the strategy wrapper in `src/agents/plan-and-execute.ts`, enforcing `min(maxIterations, 8)`, producing the final `answer` and returning `StrategyResult` with `TraceEvent.answer` and metrics.

**Checkpoint**: US2 functional and independently testable; US1 remains green.

---

## Phase 5: User Story 4 - Semear o cenário de demonstração (Priority: P2)

**Goal**: Criar e executar o seed determinístico com 5 serviços, 6 alertas (3 firing/3 resolved) e 1 incidente aberto, persistido em Postgres via Sequelize.

**Independent Test**: `node --import tsx --test src/tests/seed.test.ts` e `npm run seed` com `DATABASE_URL`, verificando o resumo e as contagens.

### Tests for User Story 4

- [X] T025 [P] [US4] Add failing seed tests in `src/tests/seed.test.ts` covering fixture summary counts, `data-model.md` (`Alert.status`, `Service.id`, `Incident.status`) and the production guard.

### Implementation for User Story 4

- [X] T026 [P] [US4] Create `src/models/service.ts` with the Sequelize `ServiceModel`, citing `data-model.md` (`Service.id`, `Service.name`, `Service.criticality`, `Service.createdAt`, `Service.updatedAt`).
- [X] T027 [P] [US4] Create `src/models/alert.ts` with the Sequelize `AlertModel`, citing `data-model.md` (`Alert.id`, `Alert.serviceId`, `Alert.title`, `Alert.severity`, `Alert.status`, `Alert.createdAt`, `Alert.resolvedAt`).
- [X] T028 [P] [US4] Create `src/models/incident.ts` with the Sequelize `IncidentModel`, citing `data-model.md` (`Incident.id`, `Incident.title`, `Incident.serviceId`, `Incident.severity`, `Incident.status`, `Incident.openedAt`, `Incident.resolvedAt`, `Incident.createdAt`, `Incident.updatedAt`).
- [X] T029 [US4] Create `src/models/index.ts` with the Sequelize instance from `DATABASE_URL`, associations between services/alerts/incidents and `DatabaseConfigError` when the variable is absent.
- [X] T030 [US4] Create `src/store/sequelize-store.ts` with `SequelizeOpsStore` implementing `OpsStore` over the models.
- [X] T031 [US4] Create `src/services/seed-service.ts` with a transaction, `sequelize.sync({ force: true })`, production refusal unless `--force`, fixture insertion and the summary `services=5`, `alerts=6` (`firing=3`, `resolved=3`), `incidents=1`.
- [X] T032 [US4] Create `src/scripts/seed.ts` as the seed CLI entry, validate configuration, call the seed service and print the summary without exposing `DATABASE_URL`.
- [X] T033 [US4] Run `npm run seed` through `src/scripts/seed.ts` with `DATABASE_URL` exported, verify the printed counts and record any environment blocker if Postgres is unavailable.

**Checkpoint**: US4 functional and independently testable; seed counts match the spec.

---

## Phase 6: User Story 3 - Comparar estratégias na arena (Priority: P3)

**Goal**: Executar uma ou mais estratégias sobre o mesmo objetivo, com `--strategies` e `--max-iterations`, e imprimir trace e métricas de cada uma.

**Independent Test**: `node --import tsx --test src/tests/arena.test.ts` com registry de estratégias fake, verificando mesmo input, saída por estratégia e falha rápida para estratégia inválida.

### Tests for User Story 3

- [X] T034 [P] [US3] Add failing arena tests in `src/tests/arena.test.ts` covering `data-model.md` (`ReasoningStrategy.name`, `ReasoningStrategy.run`, `RunOptions.maxIterations`), same objective for all strategies, output sections and invalid-strategy failure.

### Implementation for User Story 3

- [X] T035 [P] [US3] Create `src/services/arena-service.ts` with the strategy registry, whole-list validation before execution, sequential runs over the same `ReasoningInput` and section formatting for answer/trace/metrics.
- [X] T036 [P] [US3] Create `src/arena.ts` with `parseArgs` from `node:util` and zod validation for the positional objective, `--strategies`, `--max-iterations` (1..32) and `--help`, citing `data-model.md` (`ReasoningInput.objective`, `RunOptions.maxIterations`).
- [X] T037 [US3] Wire `src/arena.ts` to `createChatModelFromEnv`, `InMemoryOpsStore` and the `react`/`plan-and-execute` strategies, ensuring a single model instance is shared.
- [X] T038 [US3] Add `DomainError` translation, exit codes and secret-safe output in `src/arena.ts`, citing `data-model.md` validation rules (`ModelConfigError`, `UnknownStrategyError`, `InvalidIterationLimitError`).

**Checkpoint**: US3 functional; US1 and US2 can be compared end-to-end.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Validação final e garantias de qualidade.

- [X] T039 [P] Run `npm run typecheck` over `src/**/*.ts` and `src/tests/**/*.ts`, fixing all TypeScript strict errors.
- [X] T040 [P] Run `npm test` across `src/tests/**/*.test.ts`, fixing all deterministic offline test failures.
- [X] T041 [P] Review `.gitignore` and `git status` to verify that no `.env`, secret or credential is staged or covered by a missing ignore rule.
- [X] T042 Run the offline scenarios in `specs/001-reasoning-strategies/quickstart.md` (sections 1 and 5) and record the results.
- [X] T043 Run the live arena scenario in `specs/001-reasoning-strategies/quickstart.md` if `OPENROUTER_API_KEY`/`OPENROUTER_MODEL` are available; otherwise document that offline validation is the completed gate.

---

## Phase 8: Increment — Plan-and-Execute de referência + base JSON

**Purpose**: Alinhar o Plan-and-Execute ao estado de referência (`input`, `plan`, `done: [passo, resultado][]`, `answer`) e usar um arquivo JSON de seeds como base em memória.

- [X] T044 [US2] Refatorar `PEState` em `src/agents/plan-and-execute.ts` para `input`, `plan`, `done: [string, string][]`, `answer`, `finished`, `iterations`, `maxIterations` e `trace`.
- [X] T045 [US2] Fazer o executor rodar um passo por iteração com as tools e acumular `[passo, resultado]` em `done`, citando `data-model.md` (`TraceEvent.action`, `TraceEvent.observation`).
- [X] T046 [US2] Implementar as decisões do replanner `continue | adjust | finish`, com replanejamento do restante e cap total de 8 passos, citando `data-model.md` (`TraceEvent.plan`, `TraceEvent.critique`, `RunOptions.maxIterations`).
- [X] T047 [US4] Criar `src/store/seed-file.ts` com schemas zod, `loadSeedFile`/`saveSeedFile` e o caminho padrão `data/ops-store.json`.
- [X] T048 [US4] Persistir o store em memória no arquivo JSON (`InMemoryOpsStore.filePath`) ao abrir/resolver incidentes, permitindo ao modelo ler itens existentes e gravar novos.
- [X] T049 [US4] Fazer `src/scripts/seed.ts` gravar `data/ops-store.json` por padrão e manter o caminho Postgres via `--database`.
- [X] T050 [US2/US4] Atualizar os testes de Plan-and-Execute e seed para o novo contrato e para a persistência JSON.
- [X] T051 [US4] Executar `npm run seed` e validar o arquivo `data/ops-store.json` com 5 serviços, 6 alertas (3 firing/3 resolved) e 1 incidente aberto.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies; can start immediately.
- **Foundational (Phase 2)**: Depends on Setup; blocks all user stories.
- **US1 (Phase 3)**: Depends on Foundational.
- **US2 (Phase 4)**: Depends on Foundational; independent of US1.
- **US4 (Phase 5)**: Depends on Foundational; independent of US1/US2.
- **US3 (Phase 6)**: Depends on Foundational; core can be built with fake strategies, but end-to-end comparison requires US1 and US2.
- **Polish (Phase 7)**: Depends on the desired user stories being complete.

### User Story Dependencies

- **US1 (P1)**: No dependency on other stories.
- **US2 (P2)**: No dependency on US1; shares only foundational contracts.
- **US4 (P2)**: No dependency on US1/US2; uses the same fixtures and `OpsStore`.
- **US3 (P3)**: Integrates US1 and US2 for real runs; its tests use a fake registry and can run before integration.

### Within Each User Story

- Test tasks come first and must fail before implementation.
- Models before stores/services.
- Adapters before graph/CLI wiring.
- Story complete before moving to the next priority.

### Parallel Opportunities

- Foundational: T005, T007, T009, T011, T012 and T015 can run in parallel after T003/T004 where needed.
- US4: T026, T027 and T028 are separate model files and can run in parallel.
- US3: T034 (tests), T035 (arena service) and T036 (CLI parsing) touch different files and can run in parallel.
- After Foundational, US1, US2 and US4 can be developed in parallel by different developers.
- US3 can start in parallel with US1/US2 using a fake registry, then integrate.

---

## Parallel Example: User Story 4

```bash
# Launch the three Sequelize model tasks together:
Task: "Create src/models/service.ts with ServiceModel"
Task: "Create src/models/alert.ts with AlertModel"
Task: "Create src/models/incident.ts with IncidentModel"
```

## Parallel Example: User Story 3

```bash
# Launch tests and independent files together:
Task: "Add src/tests/arena.test.ts"
Task: "Create src/services/arena-service.ts"
Task: "Create src/arena.ts with parseArgs and zod validation"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup.
2. Complete Phase 2: Foundational.
3. Complete Phase 3: US1.
4. **STOP and VALIDATE**: run `src/tests/react.test.ts` and confirm trace, metrics and iteration limit.
5. Deploy/demo the ReAct strategy.

### Incremental Delivery

1. Setup + Foundational → shared core ready.
2. US1 → MVP with ReAct.
3. US2 → Plan-and-Execute with replanning.
4. US4 → deterministic Postgres seed and demo scenario.
5. US3 → arena comparison.
6. Polish → typecheck, tests, quickstart validation and secret audit.

### Parallel Team Strategy

1. Team completes Setup + Foundational together.
2. Once Foundational is done:
   - Developer A: US1 (ReAct).
   - Developer B: US2 (Plan-and-Execute).
   - Developer C: US4 (Sequelize + seed).
   - Developer D: US3 core with a fake registry, then integrate.
3. Each story validates independently before integration.

---

## Data Model Traceability

| Constrained fields | Implementing task(s) |
|--------------------|----------------------|
| `Service.id`, `Service.name`, `Service.criticality`, `Service.createdAt`, `Service.updatedAt` | T010, T011, T026 |
| `Alert.id`, `Alert.serviceId`, `Alert.title`, `Alert.severity`, `Alert.status`, `Alert.createdAt`, `Alert.resolvedAt` | T010, T011, T012, T027 |
| `Incident.id`, `Incident.title`, `Incident.serviceId`, `Incident.severity`, `Incident.status`, `Incident.openedAt`, `Incident.resolvedAt`, `Incident.createdAt`, `Incident.updatedAt` | T010, T011, T012, T028 |
| `ReasoningInput.objective`, `ReasoningInput.context` | T003, T017, T036 |
| `TraceEvent.type`, `TraceEvent.content`, `TraceEvent.tool`, `TraceEvent.args`, `TraceEvent.steps` | T003, T005, T006, T016, T019, T020, T021, T022, T024 |
| `RunMetrics.llmCalls`, `RunMetrics.latencyMs` | T003, T009, T016, T024 |
| `RunOptions.maxIterations` | T003, T016, T018, T019, T020, T024, T034, T036 |
| `StrategyResult.answer`, `StrategyResult.trace`, `StrategyResult.metrics` | T003, T017, T024, T035 |
| `ReasoningStrategy.name`, `ReasoningStrategy.run` | T003, T017, T034, T035 |

---

## Notes

- `[P]` tasks touch different files and have no incomplete dependency.
- Tests are included because FR-016 and the constitution require them.
- Each user story has its own independent test command.
- Commit after each task or logical group; never commit `.env` or secrets.
- The seed execution (T033) is part of US4 delivery and is also validated again in Polish.
