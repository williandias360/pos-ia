# Tasks: Orçamento de Contexto por Seção (ContextBuilder)

**Input**: Design documents from `/specs/013-context-section-budget/`

**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/

**Tests**: Incluídos porque a especificação exige explicitamente testes automatizados (FR-014, "Teste: tetos baixos cortam na ordem certa"). Escrever cada teste antes da implementação correspondente e confirmar falha.

**Organization**: Tarefas agrupadas por user story para permitir implementação e teste independentes.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Pode rodar em paralelo (arquivos diferentes, sem dependências)
- **[Story]**: US1, US2, US3
- Caminhos exatos de arquivo em todas as tarefas

## Path Conventions

- Projeto único: `src/` na raiz do repositório; testes em `src/tests/**` (nunca junto do código de produção); specs em `specs/`.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Confirmar a linha de base do projeto antes de criar o novo módulo.

- [X] T001 Confirmar os gates atuais com `npm run typecheck` e `npm test`, e revisar a montagem de prompt e o contrato de métricas em `src/services/chat-service.ts`, `src/context/tokens.ts` e `src/tests/chat-context-breakdown.test.ts`; registrar achados sem alterar código.

**Checkpoint**: Suite atual verde e pontos de integração conhecidos.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Núcleo puro do ContextBuilder (tipos, configuração, cortes, composição e breakdown) compartilhado por todas as user stories.

**⚠️ CRITICAL**: Nenhuma user story pode ser integrada antes deste núcleo existir.

- [X] T002 [P] Criar `src/context/context-builder.ts` com `ContextBudget`, defaults (`200`/`1200`/`300`), `ScoredMemory`, `BuildContextInput`, `ContextSections`, `BuiltContext` e `parseContextBudget(env)` validado com zod (`CONTEXT_BUDGET_SUMMARY`, `CONTEXT_BUDGET_WINDOW`, `CONTEXT_BUDGET_MEMORIES`; inválidos/ausentes caem no padrão sem lançar). Honrar `data-model.md ContextBudget.summary`, `data-model.md ContextBudget.window`, `data-model.md ContextBudget.memories`, `data-model.md ScoredMemory.fact`, `data-model.md ScoredMemory.score` e `contracts/context-budget-env.md`.
- [X] T003 [P] Estender `src/tests/helpers/memory-store.ts` para permitir scores explícitos no recall (via `recallHandler` já existente ou opção dedicada) sem alterar o comportamento padrão dos testes atuais. Honrar `data-model.md ScoredMemory.score` e `data-model.md ScoredMemory.fact`.
- [X] T004 Implementar em `src/context/context-builder.ts` as funções puras de corte: `truncateSummary` (preserva início, limite `budget * 4` code points), `selectWindow` (remove mais antigas por inteiro) e `selectMemories` (remove menor score; empate pelo maior índice). Honrar `data-model.md ContextSections.summary`, `data-model.md ContextSections.history`, `data-model.md ContextSections.memories`, `data-model.md ContextBudget.summary`, `data-model.md ContextBudget.window`, `data-model.md ContextBudget.memories` e `contracts/context-builder.md`.
- [X] T005 Implementar `buildContext(input, budget)` em `src/context/context-builder.ts`: monta prompt na ordem canônica com os rótulos atuais, omite blocos vazios, mantém `system`/`objective` intactos e calcula `breakdown` (`history` = resumo retido + janela retida). Honrar `data-model.md BuiltContext.prompt`, `data-model.md BuiltContext.sections`, `data-model.md BuiltContext.breakdown`, `data-model.md ContextSections.summary`, `data-model.md ContextSections.history` e `data-model.md ContextSections.memories`.
- [X] T006 Atualizar `composePrompt` em `src/agents/history.ts` para delegar a formatação ao builder (ou compartilhar a mesma composição) preservando o formato e o comportamento atuais quando chamado sem budget. Honrar `data-model.md BuiltContext.prompt` e `contracts/context-builder.md`.

**Checkpoint**: Builder puro compila e mantém o formato de prompt existente; helpers de teste prontos.

---

## Phase 3: User Story 1 - Montar o contexto dentro de tetos por seção, em todas as estratégias (Priority: P1) 🎯 MVP

**Goal**: `runChat` usa o ContextBuilder para todas as estratégias (React, plano e execução e variantes refletidas), mantendo system e pedido atual intocados e reportando breakdown coerente.

**Independent Test**: `node --import tsx --test src/tests/chat-context-budget.test.ts` — com resumo, histórico e memórias grandes e tetos configurados, todas as estratégias recebem o mesmo prompt dentro dos tetos, com system/pedido intactos e breakdown consistente.

### Tests for User Story 1

> **NOTE: Escrever estes testes PRIMEIRO, confirmar que falham antes da implementação.**

- [X] T007 [P] [US1] Criar `src/tests/chat-context-budget.test.ts` cobrindo: mesmo `objective` orçado para `react`, `plan-and-execute`, `reflect:react` e `reflect:plan-and-execute`; `systemPrompt` e mensagem do usuário preservados byte a byte; ordem canônica dos blocos; `metrics.contextBreakdown` reflete apenas resumo/janela/memórias retidos com `total` exato; `historyMessages` permanece o total carregado; budgets padrão não alteram prompts pequenos existentes. Honrar `data-model.md BuiltContext.prompt`, `data-model.md BuiltContext.breakdown` e `contracts/context-builder.md`.
- [X] T008 [P] [US1] Adicionar em `src/tests/chat-context-budget.test.ts` caso com estratégia refletida rejeitada uma vez, verificando que a nova tentativa reutiliza o mesmo `objective` orçado e que o breakdown não muda entre tentativas. Honrar `data-model.md BuiltContext.prompt` e `contracts/context-builder.md`.

### Implementation for User Story 1

- [X] T009 [US1] Integrar o builder em `runChat` (`src/services/chat-service.ts`): coletar memórias com score do `recall`, montar o contexto uma vez após `selectStrategy`, usar `built.prompt` como `objective`, atribuir `built.breakdown` a `metrics.contextBreakdown` e manter `historyMessages` como total do store. Honrar `data-model.md BuiltContext.prompt`, `data-model.md BuiltContext.breakdown`, `data-model.md ContextSections.summary`, `data-model.md ContextSections.history` e `data-model.md ContextSections.memories`.
- [X] T010 [US1] Ajustar `src/services/chat-service.ts` para aceitar `env?: NodeJS.ProcessEnv` em `ChatRunOptions` (default `process.env`) e repassar ao `parseContextBudget` por turno, sem estado global. Honrar `contracts/context-builder.md` e `contracts/context-budget-env.md`.
- [X] T011 [US1] Garantir em `src/agents/history.ts` e `src/services/chat-service.ts` que chamadas existentes a `composePrompt` e o fluxo de resumo da feature 012 continuam compatíveis (resumo antes da janela; formato sem blocos vazios). Honrar `data-model.md BuiltContext.prompt`.

**Checkpoint**: US1 funcional — todas as estratégias recebem contexto orçado com breakdown coerente, sem regressão nas features 011/012.

---

## Phase 4: User Story 2 - Cortar excesso na ordem correta, com tetos baixos (Priority: P1)

**Goal**: Verificar e garantir a semântica exata de corte com tetos baixos: resumo truncado, janela mais antiga primeiro, memórias de menor score primeiro, empate determinístico, unidades indivisíveis e pureza.

**Independent Test**: `node --import tsx --test src/tests/context-builder.test.ts` — com tetos baixos e entradas identificáveis, verificar exatamente o que foi retido, descartado ou truncado em cada seção.

### Tests for User Story 2

> **NOTE: Escrever estes testes PRIMEIRO, confirmar que falham antes da implementação.**

- [X] T012 [P] [US2] Criar `src/tests/context-builder.test.ts` cobrindo tetos baixos: janela `m1..m6` mantém apenas as mais recentes em ordem cronológica; mensagem individual maior que o teto é descartada inteira; memórias com scores distintos descartam o menor primeiro; empate descarta o item de maior índice; memórias retidas preservam ordem relativa. Honrar `data-model.md ContextSections.history`, `data-model.md ContextSections.memories`, `data-model.md ScoredMemory.score` e `contracts/context-builder.md`.
- [X] T013 [P] [US2] Adicionar em `src/tests/context-builder.test.ts` casos de resumo maior que o teto (preserva início, `estimateTokens <= teto`, Unicode/emoji seguro), resumo/fatos só com espaços, teto `0` omitindo seção, seção vazia sem cabeçalho, `objective` vazio e `system`/`objective` maiores que qualquer teto permanecendo intactos. Honrar `data-model.md ContextSections.summary`, `data-model.md ContextBudget.summary`, `data-model.md ContextBudget.window`, `data-model.md ContextBudget.memories` e `data-model.md BuiltContext.prompt`.
- [X] T014 [P] [US2] Adicionar em `src/tests/context-builder.test.ts` testes de pureza e determinismo com entradas congeladas (`Object.freeze`) e builds repetidos, confirmando saída idêntica e ausência de mutação de `history`, `memories`, `summary`, `objective` e `budget`. Honrar `data-model.md BuiltContext` e `contracts/context-builder.md`.

### Implementation for User Story 2

- [X] T015 [US2] Ajustar `src/context/context-builder.ts` para passar todos os cenários de tetos baixos: remoção iterativa de memórias até caber (inclusive quando o maior score sozinho excede), desempate pelo maior índice, truncamento de resumo por code points e omissão de blocos vazios. Honrar `data-model.md ContextSections.summary`, `data-model.md ContextSections.history`, `data-model.md ContextSections.memories` e `data-model.md ScoredMemory.score`.

**Checkpoint**: US2 funcional — cortes determinísticos e na ordem correta para todas as seções, com tetos baixos validados.

---

## Phase 5: User Story 3 - Ajustar orçamentos sem alterar o código (Priority: P2)

**Goal**: Validar e expor a configuração via `CONTEXT_BUDGET_*` em todos os pontos de entrada, com fallback seguro e orçamento zero.

**Independent Test**: `node --import tsx --test src/tests/context-budget-config.test.ts` — sem variáveis valem 200/1200/300; variáveis válidas alteram os tetos; valores inválidos usam padrão sem falhar; `0` omite a seção.

### Tests for User Story 3

> **NOTE: Escrever estes testes PRIMEIRO, confirmar que falham antes da implementação.**

- [X] T016 [P] [US3] Criar `src/tests/context-budget-config.test.ts` cobrindo `parseContextBudget`: defaults com env vazio, inteiros válidos (incluindo `0`), e fallback para negativo, fracionário, texto, espaços, vazio, sinal e acima do inteiro seguro, sem lançar. Honrar `data-model.md ContextBudget.summary`, `data-model.md ContextBudget.window`, `data-model.md ContextBudget.memories` e `contracts/context-budget-env.md`.
- [X] T017 [P] [US3] Adicionar em `src/tests/context-budget-config.test.ts` integração via `runChat`/HTTP com `env` injetado: tetos baixos alteram prompt e breakdown; variável inválida mantém padrão e turno responde 200; teto `0` omite a seção correspondente. Honrar `contracts/context-budget-env.md`, `contracts/context-builder.md` e `data-model.md BuiltContext.breakdown`.

### Implementation for User Story 3

- [X] T018 [US3] Repassar opção opcional `env`/dependências de `createApp` em `src/http/server.ts` até `runChat` (`src/services/chat-service.ts`), preservando o default `process.env` em produção e permitindo injeção determinística em testes HTTP. Honrar `contracts/context-budget-env.md`.
- [X] T019 [US3] Garantir em `src/context/context-builder.ts` e `src/services/chat-service.ts` que configuração inválida nunca lança nem afeta outras seções, e que teto `0` omite a seção sem cabeçalho/separador. Honrar `data-model.md ContextBudget` e `contracts/context-budget-env.md`.

**Checkpoint**: US3 funcional — orçamentos ajustáveis por ambiente com fallback seguro e zero regressão.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Fechar validação end-to-end, regressões e documentação.

- [X] T020 Executar `npm run typecheck` e `npm test`; corrigir quaisquer regressões em testes existentes de breakdown, histórico e sumarização (`src/tests/chat-context-breakdown.test.ts`, `src/tests/chat-context-summary.test.ts`, `src/tests/chat-history.test.ts`) sem enfraquecer asserts. Honrar `data-model.md BuiltContext.breakdown`.
- [X] T021 [P] Validar os cenários de `specs/013-context-section-budget/quickstart.md` via comandos de teste listados e revisar `src/context/context-builder.ts` para confirmar ausência de IO, de leitura implícita de `.env` e de mutação de entradas. Honrar `contracts/context-builder.md` e `contracts/context-budget-env.md`.
- [X] T022 [P] Revisar que `src/context/context-builder.ts` e os testes novos não imprimem prompts, fatos ou segredos, e que nenhum arquivo em `data/` é criado pela suíte.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: sem dependências; inicia imediatamente.
- **Foundational (Phase 2)**: depende do Setup; bloqueia todas as user stories.
- **User Stories (Phase 3–5)**: dependem do Foundational.
  - US1 e US2 são P1 e podem evoluir em paralelo sobre arquivos diferentes de teste, mas compartilham `src/context/context-builder.ts` (T015 ajusta o núcleo).
  - US3 depende do núcleo (T002) e da integração de `runChat` (T009/T010) para o teste HTTP.
- **Polish (Phase 6)**: depende de todas as user stories concluídas.

### User Story Dependencies

- **US1 (P1)**: após Foundational; independente de US2/US3 (testa integração por estratégia com budget padrão/explicitamente injetado).
- **US2 (P1)**: após Foundational; testa o núcleo puro com tetos baixos, independente de US1/US3.
- **US3 (P2)**: após Foundational + integração de `runChat` (T010); adiciona parsing/fiação de ambiente e testes de configuração.

### Within Each User Story

- Testes primeiro, falhando antes da implementação.
- Núcleo puro antes da integração no serviço.
- Serviço antes da fiação HTTP.

### Parallel Opportunities

- T002 e T003 em paralelo (arquivos diferentes).
- T007 e T008 em paralelo (mesmo arquivo de teste, blocos distintos — coordenar edição; ou rodar em sequência se preferir).
- T012, T013 e T014 em paralelo (mesmo arquivo de teste — coordenar edição; idealmente escritos em uma única passada).
- T016 e T017 em paralelo (mesmo arquivo de teste — coordenar edição).
- T021 e T022 em paralelo após T020.

---

## Parallel Example: Foundational

```bash
Task: "Criar src/context/context-builder.ts com tipos e parseContextBudget (T002)"
Task: "Estender src/tests/helpers/memory-store.ts com scores explícitos (T003)"
```

## Parallel Example: User Story 1 and 2 unit tests

```bash
Task: "Criar src/tests/chat-context-budget.test.ts (T007/T008)"
Task: "Criar src/tests/context-builder.test.ts com tetos baixos (T012/T013/T014)"
```

---

## Implementation Strategy

### MVP First (User Story 1)

1. Completar Phase 1 (Setup).
2. Completar Phase 2 (Foundational — núcleo puro do builder).
3. Completar Phase 3 (US1 — integração no chat para todas as estratégias).
4. **PARAR e VALIDAR**: rodar `src/tests/chat-context-budget.test.ts` e os testes existentes de métricas/histórico.
5. Demonstrar o MVP: contexto orçado por seção em todas as estratégias.

### Incremental Delivery

1. Setup + Foundational → núcleo puro pronto.
2. US1 → integração no chat (MVP).
3. US2 → validação exaustiva de cortes com tetos baixos.
4. US3 → configuração por ambiente e fallback.
5. Polish → gates completos e validação do quickstart.

---

## Notes

- [P] = arquivos diferentes, sem dependências pendentes.
- Testes ficam em `src/tests/**`, conforme constituição.
- Nenhuma migração de banco ou alteração em arena/bench/MCP/learning.
- O breakdown mantém o formato público atual (`history` agrega resumo retido + janela retida).
- Evitar tarefas vagas e conflitos no mesmo arquivo sem coordenação.
