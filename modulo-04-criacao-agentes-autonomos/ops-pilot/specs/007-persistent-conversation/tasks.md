---
description: "Task list for persistent conversation history"
---

# Tasks: Conversa Persistente com Histórico

**Input**: Design documents from `/specs/007-persistent-conversation/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`

**Tests**: Included because a constituição exige teste para toda lógica nova e a spec pede explicitamente testes `":memory:"` e fake (FR-027 a FR-029).

**Organization**: Tarefas agrupadas por user story para que cada fatia possa ser implementada e validada de forma independente.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: pode rodar em paralelo (arquivos diferentes, sem dependência de tarefa incompleta)
- **[Story]**: `US1`, `US2` ou `US3`
- Toda tarefa tem caminho de arquivo ou alvo de comando concreto

## Path Conventions

- Projeto único: `src/`, `specs/007-persistent-conversation/`
- Testes em `src/tests/**`, nunca junto do código de produção
- DDL e queries em `src/store/**`

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Confirmar baseline verde e pré-requisitos de runtime antes de criar persistência.

- [X] T001 [P] Run `npm run typecheck` and `npm test` against the existing `src/**` suite and record the green baseline before changing code.
- [X] T002 [P] Confirm `node:sqlite` (`DatabaseSync`) is available in the target Node 24 runtime and that no new npm dependency is required; touch `package.json` only if the check fails.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Criar o contrato `ConversationStore`, a persistência SQLite, o fake determinístico e o campo de métrica compartilhado por todas as stories.

**⚠️ CRITICAL**: Nenhuma user story começa antes desta fase.

- [X] T003 [P] Add `ConversationNotFoundError` (`CONVERSATION_NOT_FOUND`) and `InvalidHistoryLimitError` (`INVALID_HISTORY_LIMIT`) to `src/agents/errors.ts`, preserving `DomainError` inheritance and stable codes.
- [X] T004 [P] Create `src/store/conversation-store.ts` with `MessageRole`, `Conversation`, `Message`, `AppendMessageInput`, `ConversationStore`, `HISTORY_WINDOW = 12` and the `create`/`append`/`lastMessages` contract; cite `data-model.md` `Conversation.id`, `Conversation.createdAt`, `Conversation.updatedAt`, `Message.id`, `Message.conversationId`, `Message.role`, `Message.content`, `Message.sequence`, `Message.createdAt`, `AppendMessageInput.role`, `AppendMessageInput.content` and `ConversationStore`.
- [X] T005 [P] Write failing tests in `src/tests/conversation-store.test.ts` for `create`, `append`, `lastMessages`, empty conversation, unknown conversation, isolation between conversations, DDL idempotency and ordered sequences; cite `data-model.md` `Conversation.id`, `Message.conversationId`, `Message.sequence` and `ConversationStore`. Use `":memory:"` and an injected `DatabaseSync`.
- [X] T006 Create `src/store/sqlite-conversation-store.ts` with constructor options (`path`, `connection`, `idGenerator`, `now`), path resolution via `resolveSqlitePath`, `PRAGMA foreign_keys = ON`, idempotent DDL for `conversations`/`messages` and pure row mappers; cite `data-model.md` `Conversation.id`, `Conversation.createdAt`, `Conversation.updatedAt`, `Message.id`, `Message.conversationId`, `Message.role`, `Message.content`, `Message.sequence` and `Message.createdAt`.
- [X] T007 Implement `create` and `lastMessages` in `src/store/sqlite-conversation-store.ts`, including conversation-existence checks, `HISTORY_WINDOW` default, `InvalidHistoryLimitError`, `ConversationNotFoundError`, prepared statements and chronological return order; cite `data-model.md` `Conversation.id`, `Message.conversationId`, `Message.sequence` and `ConversationStore.lastMessages`.
- [X] T008 Implement `append` in `src/store/sqlite-conversation-store.ts` with `BEGIN IMMEDIATE`, `MAX(sequence)+1`, prepared inserts, `conversations.updated_at` update, `COMMIT`/`ROLLBACK` and no partial turn; cite `data-model.md` `Message.id`, `Message.conversationId`, `Message.role`, `Message.content`, `Message.sequence`, `Message.createdAt` and `AppendMessageInput.role`.
- [X] T009 Add `createSqliteConversationStore(env = process.env)` to `src/store/sqlite-runtime.ts`, reusing `OPSPILOT_DB`, the default path and `":memory:"`; cite `data-model.md` `Conversation.id`.
- [X] T010 [P] Create `src/tests/helpers/conversation-store.ts` with a deterministic `FakeConversationStore` implementing `ConversationStore`, injectable `idGenerator`/`now`, recorded appends and the same errors/ordering as SQLite; cite `data-model.md` `ConversationStore`, `Conversation.id`, `Message.conversationId` and `Message.sequence`.
- [X] T011 [P] Define `ChatMetrics` in `src/services/chat-service.ts` as `RunMetrics & { historyMessages: number }`, without changing `RunMetrics`, `buildMetrics` or `sumMetrics`; cite `data-model.md` `ChatMetrics.llmCalls`, `ChatMetrics.latencyMs` and `ChatMetrics.historyMessages`.
- [X] T012 Run `src/tests/conversation-store.test.ts` and `npm run typecheck`; fix only foundational errors in `src/store/**`, `src/agents/errors.ts`, `src/services/chat-service.ts` and `src/tests/helpers/conversation-store.ts`.

**Checkpoint**: Contrato, store SQLite `":memory:"`, fake e campo de métrica prontos; stories podem começar.

---

## Phase 3: User Story 1 - Manter a conversa entre requisições (Priority: P1) 🎯 MVP

**Goal**: `POST /chat` cria ou continua conversas, injeta o histórico anterior no prompt e devolve `conversationId`.

**Independent Test**: Com `FakeConversationStore` e estratégia fake, enviar uma mensagem sem `conversationId`, reenviar com o id recebido e verificar que a segunda execução recebeu as mensagens anteriores e devolveu o mesmo id; repetir com duas conversas para provar isolamento.

### Tests for User Story 1 (write first, expect failure) ⚠️

- [X] T013 [P] [US1] Write failing integration tests in `src/tests/chat-conversation.test.ts` for new conversation creation, response `conversationId`, follow-up using the same id, prior messages visible to the fake strategy, and isolation between two conversations; cite `data-model.md` `ChatRequest.conversationId`, `ChatResponse.conversationId` and `HistoryComposition`.
- [X] T014 [P] [US1] Write failing unit tests in `src/tests/history.test.ts` for `composeHistory` identity without history, chronological block with `Usuário:`/`Assistente:` labels, and no mutation of inputs; cite `data-model.md` `HistoryComposition` and `Message.role`.

### Implementation for User Story 1

- [X] T015 [US1] Implement `composeHistory` in `src/agents/history.ts` as a pure function that returns the objective unchanged for an empty history and otherwise prepends the history block; cite `data-model.md` `HistoryComposition`, `Message.role` and `Message.content`.
- [X] T016 [US1] Add optional trimmed non-empty `conversationId` to `chatRequestSchema` in `src/http/schemas.ts`; cite `data-model.md` `ChatRequest.message`, `ChatRequest.strategy`, `ChatRequest.reflect` and `ChatRequest.conversationId`.
- [X] T017 [US1] Update `runChat` in `src/services/chat-service.ts` to accept a `ConversationStore`, create a conversation when `conversationId` is absent, load `lastMessages` when present, compose the prompt, execute the strategy and append `[user, assistant]` after success, returning `conversationId` alongside `answer`/`trace`/`metrics`; cite `data-model.md` `Conversation.id`, `Message.conversationId`, `Message.role`, `Message.content` and `HistoryComposition`.
- [X] T018 [US1] Update `src/http/chat-controller.ts` to receive `conversationStore`, pass it to `runChat` and include `conversationId` in the `200` body; cite `data-model.md` `ChatResponse.answer`, `ChatResponse.trace`, `ChatResponse.metrics` and `ChatResponse.conversationId`.
- [X] T019 [US1] Update `src/http/server.ts` so `AppDependencies` and `startServer` provide the conversation store and runtime composition wires `createSqliteConversationStore`; cite `data-model.md` `Conversation.id` and `ConversationStore`.
- [X] T020 [US1] Update `src/tests/http-chat.test.ts` and `src/tests/helpers/http-chat.ts` to pass a `FakeConversationStore`, expect `conversationId` in the response, and keep existing strategy/reflect assertions green; cite `data-model.md` `ChatResponse.conversationId` and `ChatResponse.metrics`.
- [X] T021 [US1] Run `src/tests/chat-conversation.test.ts`, `src/tests/history.test.ts`, `src/tests/http-chat.test.ts` and `npm run typecheck`; fix only US1 paths until green.

**Checkpoint**: US1 entrega o MVP: conversa criada/retomada, histórico no prompt e `conversationId` na resposta.

---

## Phase 4: User Story 2 - Limitar e observar o histórico enviado (Priority: P2)

**Goal**: Enviar no máximo as 12 mensagens mais recentes e expor `metrics.historyMessages` sem duplicação pela reflexão.

**Independent Test**: Com conversa de 14 mensagens e estratégia fake, verificar que o prompt contém exatamente as 12 mais recentes em ordem cronológica e que `metrics.historyMessages = 12`; verificar `0`, `2` e `12` nos limites e com `reflect: true`.

### Tests for User Story 2 (write first, expect failure) ⚠️

- [X] T022 [P] [US2] Write failing integration tests in `src/tests/chat-history.test.ts` for `historyMessages` equal to `0`, `2`, `12` and capped at `12` for 14 prior messages, chronological prompt order and non-duplication with `reflect: true`; cite `data-model.md` `ChatMetrics.historyMessages`, `HistoryComposition` and `Message.sequence`.
- [X] T023 [P] [US2] Extend `src/tests/conversation-store.test.ts` with explicit `lastMessages` window tests for exactly 12, 14 messages (oldest dropped), chronological output and a custom positive limit; cite `data-model.md` `Message.sequence`, `Message.createdAt` and `ConversationStore.lastMessages`.

### Implementation for User Story 2

- [X] T024 [US2] Set the final `ChatMetrics` in `src/services/chat-service.ts` by composing `{ ...result.metrics, historyMessages: history.length }`, independently of strategy and reflection executions; cite `data-model.md` `ChatMetrics.llmCalls`, `ChatMetrics.latencyMs` and `ChatMetrics.historyMessages`.
- [X] T025 [US2] Ensure `src/services/chat-service.ts` and `src/store/sqlite-conversation-store.ts` use `HISTORY_WINDOW` as the default window, `src/http/chat-controller.ts` surfaces the resulting metric in the `200` body, and `src/tests/http-chat.test.ts` asserts the three metrics keys; cite `data-model.md` `ChatResponse.metrics`, `ChatMetrics.historyMessages` and `ConversationStore.lastMessages`.
- [X] T026 [US2] Run `src/tests/chat-history.test.ts`, `src/tests/conversation-store.test.ts`, `src/tests/http-chat.test.ts`, `src/tests/reflection.test.ts` and `npm run typecheck`; fix only US2 paths until green.

**Checkpoint**: Janela de 12 e métrica `historyMessages` funcionam independentemente, inclusive com reflexão.

---

## Phase 5: User Story 3 - Falhar de forma clara e não corromper a conversa (Priority: P3)

**Goal**: Traduzir conversa inexistente em `404`, rejeitar id vazio em `400` e garantir que falha/timeout/erro de append não deixe turno parcial.

**Independent Test**: Enviar `conversationId` inexistente, id vazio, estratégia que lança erro e estratégia que estoura o timeout; verificar `404`, `400`, `500`/`504` e que o fake não registrou append.

### Tests for User Story 3 (write first, expect failure) ⚠️

- [X] T027 [P] [US3] Write failing tests in `src/tests/chat-errors.test.ts` for `404 CONVERSATION_NOT_FOUND`, `400` with `path: "conversationId"`, strategy failure without append, timeout without append and append failure returning `500` without partial turn; cite `data-model.md` `ChatRequest.conversationId`, `Message.conversationId`, `Message.role` and `Message.content`.

### Implementation for User Story 3

- [X] T028 [US3] Map `ConversationNotFoundError` to `404` with `{code: "CONVERSATION_NOT_FOUND", message}` in `src/http/chat-controller.ts`, keeping `400` validation before any store access; cite `data-model.md` `ChatRequest.conversationId`.
- [X] T029 [US3] Harden `src/services/chat-service.ts` so conversation existence is resolved before strategy selection/execution and `append` receives exactly the successful `[user, assistant]` pair only after the strategy completes; cite `data-model.md` `Message.conversationId`, `Message.role`, `Message.content` and `Message.sequence`.
- [X] T030 [US3] Ensure `src/http/chat-controller.ts` and `src/services/chat-service.ts` return `500 INTERNAL_ERROR` without internal details on append failure, and that no partial turn is readable; cite `data-model.md` `ChatResponse.answer`, `ChatResponse.trace` and `ChatResponse.metrics`.
- [X] T031 [US3] Run `src/tests/chat-errors.test.ts`, `src/tests/chat-conversation.test.ts` and `npm run typecheck`; fix only US3 paths until green.

**Checkpoint**: Falhas previsíveis têm status/código estáveis e a conversa nunca expõe turno parcial.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Auditoria final, documentação e validação end-to-end.

- [X] T032 [P] Audit `src/store/sqlite-conversation-store.ts` to prove every query uses `prepare(...)` with positional parameters and no SQL string concatenation with values.
- [X] T033 [P] Verify idempotent coexistence: constructing `SqliteOpsStore` and `SqliteConversationStore` on the same temporary file twice preserves operational data and conversation history.
- [X] T034 [P] Update `specs/007-persistent-conversation/quickstart.md` with final test counts and any command adjustments after the suite passes.
- [X] T035 [P] Verify `data/` and `data/opspilot.db` do not appear in `git status --short` after runtime composition; keep secrets out of messages, logs and the database.
- [X] T036 Run `npm run typecheck` and `npm test` for the full suite; fix regressions in `src/**` and keep all tests green.
- [X] T037 Run the offline quickstart scenarios from `specs/007-persistent-conversation/quickstart.md` (`":memory:"`, temporary file, window/metric, HTTP fake, failure isolation).

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: sem dependências; T001 e T002 em paralelo.
- **Foundational (Phase 2)**: depende do Setup; T003/T004 podem começar juntos, T005 depois de T004, T006–T008 depois de T005, T009 depois de T008, T010/T011 em paralelo, T012 valida tudo.
- **US1 (Phase 3)**: depende da Foundational; entrega o MVP.
- **US2 (Phase 4)**: depende da Foundational e do fluxo de `chat-service` da US1.
- **US3 (Phase 5)**: depende da Foundational e do fluxo HTTP da US1.
- **Polish (Phase 6)**: depende de todas as stories desejadas.

### User Story Dependencies

- **US1 (P1)**: independente após a Foundational; não depende de US2/US3.
- **US2 (P2)**: depende do `chat-service` da US1 para medir o histórico injetado, mas tem teste próprio.
- **US3 (P3)**: depende do endpoint da US1 para traduzir erros e provar ausência de append, mas tem teste próprio.

### Within Each User Story

1. Escrever os testes primeiro e confirmar falha pelo motivo esperado.
2. Testes → modelos/contrato → store/serviço → controller → integração.
3. Rodar `npm run typecheck` e os testes da story antes de avançar.
4. Commitar após cada tarefa ou grupo lógico.

### Parallel Opportunities

- Setup: T001, T002.
- Foundational: T003, T004; depois T010, T011.
- US1: T013 e T014 em arquivos diferentes; T016 pode rodar em paralelo com T015 após os testes.
- US2: T022 e T023 em arquivos diferentes.
- US3: T027 isolado antes da implementação.
- Polish: T032, T033, T034, T035.

---

## Parallel Example: User Story 1

```bash
# Testes em arquivos diferentes:
Task: "T013 chat-conversation.test.ts: criar/retomar conversa e isolamento"
Task: "T014 history.test.ts: composição pura e ordem"

# Após os testes falharem:
Task: "T015 history.ts: composeHistory"
Task: "T016 schemas.ts: conversationId opcional"
```

## Parallel Example: User Story 2

```bash
# Testes em arquivos diferentes:
Task: "T022 chat-history.test.ts: janela 12 e historyMessages"
Task: "T023 conversation-store.test.ts: lastMessages com 12/14 mensagens"
```

## Parallel Example: User Story 3

```bash
# Teste de falhas antes da implementação:
Task: "T027 chat-errors.test.ts: 404, 400, falha/timeout sem append"
```

---

## Implementation Strategy

### MVP First (US1 Only)

1. Complete Phase 1: Setup.
2. Complete Phase 2: Foundational.
3. Complete Phase 3: US1.
4. **STOP and VALIDATE**: criar conversa, reenviar o id e confirmar que o prompt contém o histórico; testar isolamento entre duas conversas.
5. Demo do MVP antes de janela/métrica e tratamento de falhas.

### Incremental Delivery

1. Setup + Foundational → contrato, SQLite, fake e métrica base prontos.
2. US1 → conversa persistente e histórico básico; demo.
3. US2 → janela de 12 e `historyMessages`; demo.
4. US3 → 404/400, falha/timeout sem turno parcial; demo.
5. Polish → suíte completa, quickstart e auditoria SQL.

---

## Notes

- **[P]** significa arquivos diferentes e nenhuma dependência de tarefa incompleta.
- Testes usam `":memory:"` ou `FakeConversationStore`; nenhum depende de rede/modelo real.
- O append só acontece após sucesso da estratégia; timeout/erro não deixam turno parcial.
- `historyMessages` é definido uma única vez pelo `chat-service`, nunca somado pela reflexão.
- `OpsStore`, ferramentas, `RunMetrics`, estratégias, reflexão, arena e bench permanecem inalterados; `ChatMetrics` é local à borda de chat.
- Todo campo restrito de `data-model.md` é citado em pelo menos uma tarefa de implementação.
- Manter `npm run typecheck` e `npm test` verdes após cada grupo lógico.
