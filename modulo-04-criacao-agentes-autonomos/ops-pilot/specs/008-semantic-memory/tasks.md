---
description: "Task list for semantic memory per user"
---

# Tasks: Memória Semântica por Usuário

**Input**: Design documents from `/specs/008-semantic-memory/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`

**Tests**: Included because a constituição exige teste para toda lógica nova e a spec pede explicitamente recall semântico, `":memory:"`, fake e testes de integração (FR-036 a FR-039).

**Organization**: Tarefas agrupadas por user story para que cada fatia possa ser implementada e validada de forma independente.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: pode rodar em paralelo (arquivos diferentes, sem dependência de tarefa incompleta)
- **[Story]**: `US1`, `US2` ou `US3`
- Toda tarefa tem caminho de arquivo ou alvo de comando concreto

## Path Conventions

- Projeto único: `src/`, `specs/008-semantic-memory/`
- Testes em `src/tests/**`, nunca junto do código de produção
- Contrato e persistência em `src/memory/**`
- DDL e queries em `src/memory/sqlite-memory-store.ts`

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Confirmar baseline verde e preparar dependência/cache antes de criar o módulo de memória.

- [x] T001 [P] Run `npm run typecheck` and `npm test` against the existing `src/**` suite and record the green baseline before changing code.
- [x] T002 [P] Add `@huggingface/transformers` `^4.3.2` to `package.json` dependencies and run `npm install`; confirm the package loads only via dynamic import and that no model is downloaded by install.
- [x] T003 [P] Add `.cache/` to `.gitignore` so local model weights are never committed.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Criar erros, contrato `MemoryStore`, matemática pura, provider de embeddings, schema SQLite, runtime e fakes compartilhados por todas as stories.

**⚠️ CRITICAL**: Nenhuma user story começa antes desta fase.

- [x] T004 [P] Create `src/memory/errors.ts` with `InvalidMemoryError` (`INVALID_MEMORY_INPUT`), `MemoryIntegrityError` (`MEMORY_INTEGRITY_ERROR`) and `EmbeddingError` (`EMBEDDING_FAILED`), all extending the project's `DomainError`; cite `data-model.md` `Memory.fact`, `Memory.userId` and `MemoryStore`.
- [x] T005 [P] Create `src/memory/memory-store.ts` with `Memory`, `RememberResult`, `RecalledMemory`, `MemoryStore`, `EMBEDDING_DIMENSIONS = 384`, `EMBEDDING_BYTES = 1536`, `DEDUP_THRESHOLD = 0.92`, `RECALL_LIMIT = 3` and `RECALL_MIN_SCORE = 0.3`; cite `data-model.md` `Memory.id`, `Memory.userId`, `Memory.fact`, `Memory.createdAt`, `RememberResult.memory`, `RememberResult.created`, `RecalledMemory.memory`, `RecalledMemory.score` and `MemoryStore`.
- [x] T006 [P] Create `src/memory/vector.ts` with pure `dotProduct`, `findMostSimilar`, `rankMemories`, `serializeEmbedding` and `deserializeEmbedding`, validating 384 finite floats and returning deterministic score/createdAt/id ordering; cite `data-model.md` `RecalledMemory.score` and `Memory.fact`.
- [x] T007 [P] Write `src/tests/memory-vector.test.ts` covering dot product, `>= 0.3` inclusive filter, top-3, score/createdAt/id tie-break, `> 0.92` strict dedup, BLOB round-trip of 1536 bytes and rejection of wrong-size/non-finite vectors; cite `data-model.md` `RecalledMemory.score` and `Memory.fact`.
- [x] T008 [P] Create `src/memory/embeddings.ts` with `EmbeddingProvider`, `createLazyEmbeddingProvider(loader)` and `getLocalEmbeddingProvider()`, using a dynamic import and cached promise that resets on rejection; cite `data-model.md` `EmbeddingProvider.dimensions`.
- [x] T009 [P] Write `src/tests/embeddings.test.ts` with a fake loader proving single initialization under concurrency, `{ pooling: "mean", normalize: true }` pass-through, retry after failure, 384-value validation and no real model import; cite `data-model.md` `EmbeddingProvider.dimensions`.
- [x] T010 Create `src/memory/sqlite-memory-store.ts` with constructor options (`path`, `connection`, `embeddings`, `idGenerator`, `now`), `resolveSqlitePath`, `PRAGMA foreign_keys = ON`, idempotent `memories` DDL, row mappers, `close`, a basic `remember` insert, and temporary `recall`/`forget` stubs for later stories; cite `data-model.md` `Memory.id`, `Memory.userId`, `Memory.fact`, `Memory.createdAt` and `MemoryStore`.
- [x] T011 Write `src/tests/memory-store.test.ts` covering `":memory:"`, DDL idempotency on the same connection, basic `remember` insert with 1536-byte BLOB round-trip, `CHECK` rejection of empty `user_id`/`fact`, and persistence across file-backed instances; cite `data-model.md` `Memory.id`, `Memory.userId`, `Memory.fact` and `Memory.createdAt`.
- [x] T012 Create `src/memory/runtime.ts` with `createSqliteMemoryStore(env = process.env)` using `OPSPILOT_DB`, the default path and the lazy local provider; cite `data-model.md` `MemoryStore` and `EmbeddingProvider.dimensions`.
- [x] T013 [P] Create `src/tests/helpers/memory-store.ts` with a deterministic `FakeEmbeddingProvider` and `FakeMemoryStore` implementing `remember`/`recall`/`forget`, recording calls and supporting forced recall failure; cite `data-model.md` `MemoryStore`, `RememberResult.created` and `RecalledMemory.score`.
- [x] T014 Run `src/tests/memory-vector.test.ts`, `src/tests/embeddings.test.ts`, `src/tests/memory-store.test.ts` and `npm run typecheck`; fix only foundational errors in `src/memory/**` and `src/tests/helpers/memory-store.ts`.

**Checkpoint**: Contrato, vetores, embeddings lazy, schema SQLite, runtime e fakes prontos; stories podem começar.

---

## Phase 3: User Story 1 - Lembrar fatos relevantes no chat (Priority: P1) 🎯 MVP

**Goal**: `POST /chat` com `userId` recupera até 3 fatos relevantes (score `>= 0.3`) e injeta o bloco de memórias no prompt, depois do histórico e antes do pedido atual.

**Independent Test**: Com `FakeMemoryStore` e estratégia fake, enviar uma mensagem com `userId` e um fato relevante que não compartilha palavras com a mensagem; verificar que o fato aparece no prompt. Repetir sem `userId` e verificar que o prompt não muda. No store, semear fatos via `remember` e validar top-3, mínimo e ordem.

### Tests for User Story 1 (write first, expect failure) ⚠️

- [x] T015 [P] [US1] Write failing tests in `src/tests/memory-recall.test.ts` for top-3 limit, `>= 0.3` inclusive minimum, deterministic ordering, isolation between users, empty-user short-circuit without embedding, and a fact retrieved without any shared word; cite `data-model.md` `RecalledMemory.score`, `Memory.userId`, `Memory.fact` and `Memory.createdAt`.
- [x] T016 [P] [US1] Write failing integration tests in `src/tests/memory-chat.test.ts` for `userId` recall injection, no `userId` leaving the prompt unchanged, user with no memories, history-then-memories-then-current order, single injection with `reflect: true`, and the unchanged `200` response contract; cite `data-model.md` `ChatRequest.userId`, `Memory.userId`, `Memory.fact` and `RecalledMemory.score`.

### Implementation for User Story 1

- [x] T017 [US1] Replace the `recall` stub in `src/memory/sqlite-memory-store.ts` with existence short-circuit, query embedding, user-scoped read, `>= 0.3` filter, deterministic ordering and top-3 limit; cite `data-model.md` `RecalledMemory.score`, `Memory.userId` and `Memory.fact`.
- [x] T018 [US1] Add pure `composePrompt({ history, memories, objective })` to `src/agents/history.ts`, delegating `composeHistory` to it, with history → memories → current order and empty blocks omitted; cite `data-model.md` `MemoryComposition` and `Memory.fact`.
- [x] T019 [US1] Add optional trimmed non-empty `userId` (maximum 200 characters) to `chatRequestSchema` in `src/http/schemas.ts`; cite `data-model.md` `ChatRequest.userId`.
- [x] T020 [US1] Update `runChat` in `src/services/chat-service.ts` to require a `MemoryStore`, select the strategy, recall with `request.message` only when `userId` is present, compose the prompt once and pass it to the strategy; cite `data-model.md` `Memory.userId`, `Memory.fact`, `RecalledMemory.score` and `ChatRequest.userId`.
- [x] T021 [US1] Update `src/http/chat-controller.ts` to receive `memoryStore` in `ChatControllerDependencies` and pass it to `runChat`, leaving the `200` body and error mappings unchanged; cite `data-model.md` `MemoryStore` and `ChatRequest.userId`.
- [x] T022 [US1] Update `src/http/server.ts` so `AppDependencies` accepts `memoryStore`, `createApp` injects it into the controller and `startServer` composes `createSqliteMemoryStore()`; cite `data-model.md` `MemoryStore` and `Memory.userId`.
- [x] T023 [US1] Update `src/tests/http-chat.test.ts`, `src/tests/chat-conversation.test.ts`, `src/tests/chat-history.test.ts`, `src/tests/chat-errors.test.ts` and `src/tests/helpers/http-chat.ts` to provide a `FakeMemoryStore` and keep existing chat assertions green; cite `data-model.md` `MemoryStore`.
- [x] T024 [US1] Run `src/tests/memory-recall.test.ts`, `src/tests/memory-chat.test.ts`, `src/tests/history.test.ts`, `src/tests/http-chat.test.ts` and `npm run typecheck`; fix only US1 paths until green.

**Checkpoint**: US1 entrega o MVP: recall semântico injetado no prompt via `userId`, com contrato HTTP e comportamento sem `userId` preservados.

---

## Phase 4: User Story 2 - Registrar fatos com deduplicação (Priority: P2)

**Goal**: `remember` grava fatos por usuário e deduplica semanticamente quando a similaridade é estritamente maior que 0,92, de forma atômica.

**Independent Test**: Com `SqliteMemoryStore` em `":memory:"` e embeddings fake, registrar o mesmo fato duas vezes e um fato distinto; verificar uma linha para o duplicado, uma para o distinto, `created` correto e isolamento entre usuários.

### Tests for User Story 2 (write first, expect failure) ⚠️

- [x] T025 [P] [US2] Write failing tests in `src/tests/memory-remember.test.ts` for new fact creation, duplicate `> 0.92` returning the existing memory with `created: false`, exactly `0.92` creating a new row, per-user deduplication, concurrent duplicate yielding one row, trim of `userId`/`fact`, and rejection of empty values; cite `data-model.md` `Memory.id`, `Memory.userId`, `Memory.fact`, `Memory.createdAt`, `RememberResult.memory` and `RememberResult.created`.

### Implementation for User Story 2

- [x] T026 [US2] Replace the basic insert path in `remember` in `src/memory/sqlite-memory-store.ts` with `BEGIN IMMEDIATE`, user-scoped load, `findMostSimilar`, strict `> 0.92` dedup, insert-or-return-existing, `COMMIT`/`ROLLBACK` and no partial write; cite `data-model.md` `Memory.id`, `Memory.userId`, `Memory.fact`, `Memory.createdAt` and `RememberResult.created`.
- [x] T027 [US2] Validate the provider output in `remember` (384 finite floats), serialize the 1536-byte little-endian BLOB and preserve the trimmed fact/user in the stored row; cite `data-model.md` `Memory.fact` and `Memory.createdAt`.
- [x] T028 [US2] Run `src/tests/memory-remember.test.ts`, `src/tests/memory-store.test.ts` and `npm run typecheck`; fix only US2 paths until green.

**Checkpoint**: Fatos são registrados com deduplicação atômica e isolamento por usuário, sem duplicatas concorrentes.

---

## Phase 5: User Story 3 - Esquecer e isolar memórias (Priority: P3)

**Goal**: `forget` remove somente o fato alvo do usuário informado, memórias nunca cruzam usuários e falha de recall no chat não executa estratégia nem grava turno.

**Independent Test**: Registrar fatos para dois usuários, esquecer um fato do primeiro, verificar que ele desaparece do recall, que o outro fato permanece e que o segundo usuário não é afetado. Forçar falha de recall no chat e verificar `500`, nenhuma execução e nenhum append.

### Tests for User Story 3 (write first, expect failure) ⚠️

- [x] T029 [P] [US3] Write failing tests in `src/tests/memory-forget.test.ts` for own-fact removal returning `true`, unknown id returning `false`, cross-user id returning `false` without deletion, isolation across remember/recall/forget, and persistence of remaining facts across file-backed instances; cite `data-model.md` `Memory.id`, `Memory.userId` and `Memory.fact`.
- [x] T030 [P] [US3] Write failing tests in `src/tests/memory-failure.test.ts` for recall failure returning `500 INTERNAL_ERROR` without details, no strategy execution and no conversation append; also assert chat isolation between two `userId` values; cite `data-model.md` `ChatRequest.userId`, `Memory.userId` and `Memory.fact`.

### Implementation for User Story 3

- [x] T031 [US3] Replace the `forget` stub in `src/memory/sqlite-memory-store.ts` with a prepared `DELETE ... WHERE id = ? AND user_id = ?` and return `changes > 0`; cite `data-model.md` `Memory.id` and `Memory.userId`.
- [x] T032 [US3] Audit every `src/memory/sqlite-memory-store.ts` query to ensure it filters by `user_id` where applicable, uses positional prepared statements and never concatenates values; cite `data-model.md` `Memory.userId` and `Memory.id`.
- [x] T033 [US3] Verify in `src/services/chat-service.ts` and `src/http/chat-controller.ts` that memory errors propagate to `500 INTERNAL_ERROR` without internal details, before strategy execution and before conversation append; adjust only if the current generic path exposes or orders errors incorrectly; cite `data-model.md` `ChatRequest.userId` and `MemoryStore`.
- [x] T034 [US3] Run `src/tests/memory-forget.test.ts`, `src/tests/memory-failure.test.ts`, `src/tests/memory-chat.test.ts` and `npm run typecheck`; fix only US3 paths until green.

**Checkpoint**: Esquecimento, isolamento e falha de memória têm comportamento estável e nenhum turno parcial é gravado.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Auditoria final, coexistência de stores, documentação e validação end-to-end.

- [x] T035 [P] Audit `src/memory/sqlite-memory-store.ts` and `src/memory/vector.ts` for prepared statements, 1536-byte BLOB validation, little-endian serialization and absence of SQL string concatenation.
- [x] T036 [P] Verify coexistence: construct `SqliteOpsStore`, `SqliteConversationStore` and `SqliteMemoryStore` on the same temporary file twice and confirm operational data, conversations and memories all survive.
- [x] T037 [P] Update `specs/008-semantic-memory/quickstart.md` with final test counts, file names and any command adjustments after the suite passes.
- [x] T038 [P] Verify `.cache/`, `data/` and model weights do not appear in `git status --short`, and that no fact, embedding or secret is logged or returned in errors.
- [x] T039 Run `npm run typecheck` and `npm test` for the full suite; fix regressions in `src/**` and keep all tests green.
- [x] T040 Run the offline quickstart scenarios from `specs/008-semantic-memory/quickstart.md` (`":memory:"`, fake embeddings, semantic recall, dedup boundaries, HTTP fake and failure isolation).

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: sem dependências; T001, T002 e T003 em paralelo.
- **Foundational (Phase 2)**: depende do Setup; T004/T005 podem começar juntos; T006/T007 dependem de T005; T008/T009 são independentes; T010 depende de T005/T006/T008; T011 depende de T010; T012 depende de T008/T010; T013 depende de T005; T014 valida tudo.
- **US1 (Phase 3)**: depende da Foundational; entrega o MVP.
- **US2 (Phase 4)**: depende da Foundational e do arquivo `src/memory/sqlite-memory-store.ts` criado na Foundational; compartilha o arquivo com US1, então roda depois de T017.
- **US3 (Phase 5)**: depende da Foundational e do fluxo HTTP da US1; compartilha o store com US1/US2, então roda depois de T026.
- **Polish (Phase 6)**: depende de todas as stories desejadas.

### User Story Dependencies

- **US1 (P1)**: independente da Foundational; não depende de US2/US3 para o teste de recall sem palavra em comum, pois usa o insert básico/fake para semear.
- **US2 (P2)**: melhora o `remember` criado na Foundational; tem teste próprio e não depende do chat.
- **US3 (P3)**: tem teste de store próprio; o teste de falha no chat depende da integração HTTP entregue por US1.
- Como US1, US2 e US3 editam `src/memory/sqlite-memory-store.ts`, a implementação do store deve ser sequencial na ordem US1 → US2 → US3. Os testes de cada story podem ser escritos em paralelo.

### Within Each User Story

1. Escrever os testes primeiro e confirmar falha pelo motivo esperado.
2. Testes → contrato/vetores → store/serviço → controller → integração.
3. Rodar `npm run typecheck` e os testes da story antes de avançar.
4. Commitar após cada tarefa ou grupo lógico.

### Parallel Opportunities

- Setup: T001, T002 e T003.
- Foundational: T004/T005, T006/T007, T008/T009, T013.
- US1: T015 e T016 em arquivos diferentes.
- US2: T025 isolado antes da implementação.
- US3: T029 e T030 em arquivos diferentes.
- Polish: T035, T036, T037 e T038.

---

## Parallel Example: User Story 1

```bash
# Testes em arquivos diferentes:
Task: "T015 memory-recall.test.ts: top-3, mínimo, ordem e fato sem palavra em comum"
Task: "T016 memory-chat.test.ts: injeção via userId, histórico e reflexão"

# Após os testes falharem:
Task: "T017 sqlite-memory-store.ts: implementar recall"
Task: "T018 history.ts: composePrompt"
```

## Parallel Example: User Story 2

```bash
# Teste de dedup antes da implementação:
Task: "T025 memory-remember.test.ts: > 0.92, exatamente 0.92, concorrência e isolamento"
```

## Parallel Example: User Story 3

```bash
# Testes em arquivos diferentes:
Task: "T029 memory-forget.test.ts: forget próprio, inexistente e cruzado"
Task: "T030 memory-failure.test.ts: 500 sem execução nem append"
```

---

## Implementation Strategy

### MVP First (US1 Only)

1. Complete Phase 1: Setup.
2. Complete Phase 2: Foundational.
3. Complete Phase 3: US1.
4. **STOP and VALIDATE**: enviar mensagem com `userId` e fato sem palavra em comum; confirmar injeção no prompt; confirmar que sem `userId` nada muda.
5. Demo do MVP antes de dedup e esquecimento.

### Incremental Delivery

1. Setup + Foundational → contrato, vetores, embeddings, schema e fakes prontos.
2. US1 → recall semântico e injeção no chat; demo.
3. US2 → `remember` com dedup atômica; demo.
4. US3 → `forget`, isolamento e falha sem turno parcial; demo.
5. Polish → suíte completa, coexistência e quickstart.

---

## Notes

- **[P]** significa arquivos diferentes e nenhuma dependência de tarefa incompleta.
- Testes usam `":memory:"`, `FakeEmbeddingProvider`, `FakeMemoryStore` ou loader fake; nenhum depende de rede/modelo real.
- `remember` nasce como insert simples na Foundational e ganha dedup na US2; `recall` e `forget` nascem como stubs e são implementados em US1/US3.
- `src/memory/sqlite-memory-store.ts` é compartilhado por US1, US2 e US3; a implementação do store é sequencial.
- O recall usa somente a mensagem atual, uma vez por turno, inclusive com reflexão.
- Falha de memória no chat vira `500` sem detalhes, sem executar estratégia e sem gravar turno.
- Nenhuma métrica nova e nenhum campo novo na resposta `200`; `ChatRequest.userId` é opcional.
- `@huggingface/transformers` é importado dinamicamente; testes e CI nunca baixam modelo.
- Todo campo restrito de `data-model.md` é citado em pelo menos uma tarefa de implementação.
- Manter `npm run typecheck` e `npm test` verdes após cada grupo lógico.
