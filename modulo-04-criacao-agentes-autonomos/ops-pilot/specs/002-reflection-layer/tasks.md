---
description: "Task list for the reflection layer feature"
---

# Tasks: Camada Reflection para Estratégias de Raciocínio

**Input**: Design documents from `/specs/002-reflection-layer/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/reflection.md`, `contracts/arena-cli.md`, `quickstart.md`

**Tests**: Obrigatórios. A constituição do projeto exige que toda lógica nova nasça com teste (`src/tests/**`), e o plano inclui o plano de testes. As tarefas de teste precedem a implementação correspondente.

**Organization**: Tarefas agrupadas por história de usuário para permitir implementação e teste independentes.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Pode rodar em paralelo (arquivos diferentes, sem dependências pendentes)
- **[Story]**: História de usuário (`US1`, `US2`, `US3`)
- Caminhos de arquivo exatos em todas as descrições

## Path Conventions

- Projeto único: `src/` na raiz do repositório.
- Testes exclusivamente em `src/tests/**` (nunca junto do código de produção).
- Artefatos de design em `specs/002-reflection-layer/`.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Confirmar o baseline antes de qualquer mudança.

- [X] T001 [P] Confirmar baseline verde executando `npm run typecheck` e `npm test` a partir dos scripts em `package.json`; registrar contagem de testes.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Tipos, erros e duplos de teste compartilhados por todas as histórias.

**⚠️ CRITICAL**: Nenhuma história pode começar antes desta fase.

- [X] T002 Criar `InvalidReflectionLimitError` (código `INVALID_REFLECTION_LIMIT`) e `CriticOutputError` (código `CRITIC_OUTPUT_ERROR`) em `src/agents/errors.ts`, conforme `contracts/reflection.md`.
- [X] T003 [P] Adicionar `ReflectionSummary` e o campo opcional `reflection` em `StrategyResult`, mais a função pura `applyReflectionFeedback` em `src/agents/strategy.ts`; campos citados: `data-model.md` `StrategyResult.reflection`, `data-model.md` `ReflectionSummary.attempts`, `data-model.md` `ReflectionSummary.approved`, `data-model.md` `ReflectionSummary.exhausted`, `data-model.md` `ReflectionSummary.feedback`, `data-model.md` `ReasoningInput.context`.
- [X] T004 [P] Criar `ScriptedCritic` determinístico em `src/tests/helpers/scripted-critic.ts`, expondo os `CritiqueContext` recebidos e permitindo roteirizar `approved`/`feedback`/`metrics`.
- [X] T005 [P] Estender `ScriptedChatModel` em `src/tests/helpers/scripted-chat-model.ts` para registrar as mensagens recebidas em cada chamada, permitindo provar que o feedback chegou ao modelo.
- [X] T006 Escrever testes de fundação em `src/tests/reflection.test.ts`: `applyReflectionFeedback` com e sem feedback, imutabilidade do `input`, e códigos `INVALID_REFLECTION_LIMIT`/`CRITIC_OUTPUT_ERROR` (depende de T002, T003, T004).

**Checkpoint**: Tipos, erros e duplos prontos; histórias podem começar.

---

## Phase 3: User Story 1 - Revisão automática de respostas ReAct (Priority: P1) 🎯 MVP

**Goal**: Decorar a ReAct com crítico que avalia a resposta contra as observações, regenera com feedback em caso de reprovação e para em aprovação ou `maxReflections`.

**Independent Test**: Com `ScriptedChatModel` e `ScriptedCritic`, executar `withReflection(createReactStrategy(...), { llm, maxReflections: 2 })` e verificar aprovação imediata, reprovação→aprovação, esgotamento, `maxReflections = 0`, trace e métricas — tudo offline.

### Tests for User Story 1 ⚠️

> **NOTE: escrever primeiro e ver falhar antes da implementação**

- [X] T007 [US1] Escrever em `src/tests/reflection.test.ts` os cenários de aprovação imediata (1 `critique`, 0 regenerações), reprovação→aprovação (2 `critique`, 1 regeneração, feedback no input da base), reprovação contínua com `maxReflections = 2` (`exhausted = true`), `maxReflections = 0` (0 `critique`), `maxReflections` inválido (`-1`, `1.5`), veredito malformado (`CriticOutputError`), ordem do trace (base → `critique` → regeneração → … → `answer`) e soma exata de `llmCalls`/`latencyMs`.

### Implementation for User Story 1

- [X] T008 [US1] Implementar `Critic`, `CritiqueContext`, `CritiqueResult` e `ModelCritic` com `llm.withStructuredOutput(critiqueSchema, { name: "critique" })` em `src/agents/reflection.ts`; campos citados: `data-model.md` `ReflectionOptions.llm`, `data-model.md` `ReflectionOptions.critic`, `data-model.md` `CritiqueContext.objective`, `data-model.md` `CritiqueContext.answer`, `data-model.md` `CritiqueContext.observations`, `data-model.md` `CritiqueContext.previousFeedback`, `data-model.md` `CritiqueContext.attempt`, `data-model.md` `CritiqueResult.approved`, `data-model.md` `CritiqueResult.feedback`, `data-model.md` `CritiqueResult.metrics`.
- [X] T009 [US1] Implementar `withReflection` em `src/agents/reflection.ts`: validar `maxReflections` (inteiro `>= 0`, padrão 2), executar base → crítico → regeneração, anexar `critique`, somar métricas e preencher `reflection`; campos citados: `data-model.md` `ReflectionOptions.maxReflections`, `data-model.md` `ReflectionSummary.attempts`, `data-model.md` `ReflectionSummary.approved`, `data-model.md` `ReflectionSummary.exhausted`, `data-model.md` `ReflectionSummary.feedback`; regras de trace em `data-model.md` (`TraceEvent — uso de critique`).
- [X] T010 [US1] Usar `applyReflectionFeedback(input)` como mensagem do usuário em `createReactStrategy` em `src/agents/react.ts`, sem alterar o comportamento quando não há feedback.

**Checkpoint**: US1 funcional e testável isoladamente (MVP).

---

## Phase 4: User Story 2 - Reflection sobre qualquer estratégia, incluindo Plan-and-Execute (Priority: P2)

**Goal**: Garantir que o decorador funciona para qualquer `ReasoningStrategy` e preserva o trace de Plan-and-Execute.

**Independent Test**: Decorar uma estratégia fake e `createPlanAndExecuteStrategy` com `ScriptedCritic`; verificar nome `reflect:<base>`, contrato inalterado, `plan`/`action`/`observation` preservados e `critique` anexado na ordem.

### Tests for User Story 2 ⚠️

- [X] T011 [US2] Escrever em `src/tests/reflection.test.ts` os cenários de estratégia fake (nome `reflect:fake`, mesma entrada/opções, `maxReflections = 0` retorna o resultado base intacto) e de Plan-and-Execute (trace com `plan`, `action` e `observation` preservados; `critique` após o trace avaliado; último evento `answer`).

### Implementation for User Story 2

- [X] T012 [US2] Passar `applyReflectionFeedback(input)` como `input` do grafo em `createPlanAndExecuteStrategy` em `src/agents/plan-and-execute.ts`, para planner/executor/replanner enxergarem a correção sem mudar o comportamento sem feedback.

**Checkpoint**: US1 e US2 funcionam independentemente e em conjunto.

---

## Phase 5: User Story 3 - Comparar estratégias refletidas na arena (Priority: P3)

**Goal**: Expor `reflect:react` e `reflect:plan-and-execute` na arena, mantendo as versões base como padrão.

**Independent Test**: Executar `runArena` com um registry de quatro entradas fake; verificar quatro nomes válidos, padrão apenas base, deduplicação, rejeição de nome desconhecido antes de qualquer execução e seção com `critique` e métricas somadas.

### Tests for User Story 3 ⚠️

- [X] T013 [P] [US3] Atualizar `src/tests/arena.test.ts`: `ALL_STRATEGY_NAMES` com os quatro nomes, `resolveStrategyNames` aceitando `reflect:*`, deduplicação, nome desconhecido listando os quatro, padrão restrito às base, e `formatStrategySection` exibindo `critique` e métricas somadas.

### Implementation for User Story 3

- [X] T014 [US3] Adicionar `BASE_STRATEGY_NAMES`, `REFLECTED_STRATEGY_NAMES` e `ALL_STRATEGY_NAMES` em `src/services/arena-service.ts`, mantendo `STRATEGY_NAMES` como alias das base; citar `data-model.md` `Strategy registry`.
- [X] T015 [US3] Registrar as quatro estratégias com um único `llm`, `store` e `tools` em `src/arena.ts`; validar contra `ALL_STRATEGY_NAMES` antes de criar o modelo e atualizar `USAGE`.

**Checkpoint**: As três histórias estão funcionais e independentes.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Validação final e documentação.

- [X] T016 [P] Rodar os cenários offline do `specs/002-reflection-layer/quickstart.md` (seções 1 e 4) e registrar os resultados.
- [X] T017 [P] Executar `npm run typecheck` e `npm test` em `package.json`; corrigir todas as falhas até ambos verdes.
- [X] T018 [P] Executar o cenário live do `specs/002-reflection-layer/quickstart.md` (seção 2) se `OPENROUTER_API_KEY`/`OPENROUTER_MODEL` estiverem disponíveis; caso contrário, documentar a validação offline como gate concluído.
- [X] T019 [P] Revisar `.gitignore` e `git status` para garantir que nenhum `.env`, segredo ou credencial está rastreado.
- [X] T020 Atualizar `specs/002-reflection-layer/quickstart.md` com os nomes finais dos testes e quaisquer ajustes observados na implementação.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: sem dependências.
- **Foundational (Phase 2)**: depende de T001; **bloqueia** todas as histórias.
- **US1 (Phase 3)**: depende de T002–T006.
- **US2 (Phase 4)**: depende de T002–T006; reutiliza o decorador de US1 (T008/T009) para os testes de composição.
- **US3 (Phase 5)**: depende de T002–T006 e de T008/T009 (precisa de `withReflection` para registrar as variantes).
- **Polish (Phase 6)**: depende das histórias desejadas.

### User Story Dependencies

- **US1 (P1)**: independente; entrega o MVP.
- **US2 (P2)**: depende do decorador de US1 para validar composição, mas o suporte a feedback em Plan-and-Execute (T012) é isolado.
- **US3 (P3)**: depende de US1 e US2 para as variantes refletidas; a validação de nomes é isolada.

### Within Each User Story

- Testes primeiro (T007, T011, T013) e falhando antes da implementação.
- Tipos/crítico antes do decorador (T008 → T009).
- Decorador antes da integração na arena (T009 → T014/T015).
- Typecheck e testes verdes ao final de cada fase.

### Parallel Opportunities

- T002, T003, T004 e T005 tocam arquivos diferentes.
- T013 (`arena.test.ts`) pode ser escrita em paralelo com T011 (`reflection.test.ts`) após a fundação.
- T016, T017, T018 e T019 são independentes entre si.
- T006 depende de T003 e T004; T007 depende de T004 e T005.

---

## Parallel Example: User Story 1

```bash
# Infra de teste em paralelo (após T002/T003):
Task: "Criar ScriptedCritic em src/tests/helpers/scripted-critic.ts"          # T004
Task: "Estender ScriptedChatModel em src/tests/helpers/scripted-chat-model.ts" # T005
```

## Parallel Example: User Stories 2 e 3

```bash
# Após a fundação e o decorador de US1:
Task: "Testes de composição e Plan-and-Execute em src/tests/reflection.test.ts" # T011
Task: "Testes da arena refletida em src/tests/arena.test.ts"                    # T013
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Phase 1: T001.
2. Phase 2: T002–T006.
3. Phase 3: T007–T010.
4. **STOP e VALIDAR**: `npm run typecheck` + `npm test` com os cenários de US1.
5. Demonstrar a ReAct refletida com modelo roteirizado.

### Incremental Delivery

1. Fundação → tipos, erros e duplos.
2. US1 → decorador + ReAct com feedback (MVP).
3. US2 → composição genérica + Plan-and-Execute com feedback.
4. US3 → quatro nomes na arena.
5. Polish → quickstart, typecheck/test e auditoria de segredos.

### Parallel Team Strategy

1. Time conclui Setup + Foundational.
2. Após a fundação:
   - Dev A: US1 (crítico + decorador).
   - Dev B: US2 (Plan-and-Execute + testes de composição).
   - Dev C: US3 (arena) — depende de US1 para as variantes refletidas.
3. Integração e polish ao final.

---

## Notes

- `[P]` = arquivos diferentes, sem dependência pendente.
- Todo campo com restrição em `data-model.md` é citado na tarefa que o implementa.
- Nenhum teste usa rede ou banco; `ScriptedChatModel` e `ScriptedCritic` são determinísticos.
- Nenhuma tarefa altera o contrato `ReasoningStrategy`; `reflection` é opcional.
- Commitar após cada tarefa ou grupo lógico.
