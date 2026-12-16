# Implementation Plan: Orçamento de Contexto por Seção (ContextBuilder)

**Branch**: `013-context-section-budget` | **Date**: 2026-12-15 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/013-context-section-budget/spec.md`

## Summary

Centralizar a montagem do prompt de contexto em `src/context/context-builder.ts` com tetos independentes por seção configurados por `CONTEXT_BUDGET_*` (padrões: resumo 200, janela 1200, memórias 300 tokens estimados). Instruções de sistema e pedido atual permanecem intocados; o resumo é truncado preservando o início; a janela descarta as mensagens mais antigas por inteiro; as memórias descartam as de menor score primeiro, com desempate determinístico. O `runChat` passa a usar o builder para todas as estratégias (React, plano e execução e variantes com reflexão) e o breakdown de métricas reflete apenas as seções efetivamente incluídas. Testes determinísticos com tetos baixos cobrem a ordem exata dos cortes.

## Technical Context

**Language/Version**: TypeScript ESM com `strict: true`, Node.js 24 LTS

**Primary Dependencies**: `zod` `^3.25.76` (validação da configuração de ambiente e entrada do builder), `@langchain/core`/`@langchain/langgraph` (inalterados), `node:test` via `tsx`; nenhuma dependência nova

**Storage**: Sem alteração de persistência. Resumo continua vindo de `conversation_summaries` via `conversationStore.getSummary`; histórico via `conversationStore.lastMessages`; memórias via `memoryStore.recall` com score

**Testing**: `node:test` via `tsx`; testes unitários puros do builder com budgets explícitos e tetos baixos; integração via `runChat`/HTTP com `FakeConversationStore`, `FakeMemoryStore` e estratégias fake; sem rede, sem `.env`

**Target Platform**: Servidor Linux com Node.js 24; serviço HTTP existente

**Project Type**: Projeto único (serviço web + CLIs) em `src/`

**Performance Goals**: Custo de montagem linear/quadrático pequeno no número de mensagens e memórias (limites atuais: janela 8 mensagens, recall até 3 memórias); zero chamadas extras de rede ou IO

**Constraints**: Funções puras para todo corte e formatação; não mutar entradas; `system` e `objective` nunca cortados; formato canônico do prompt preservado; comportamento padrão não altera prompts já cobertos por testes existentes; orçamento lido por turno a partir do ambiente injetável para testes

**Scale/Scope**: Um arquivo novo em `src/context/`; alteração concentrada em `src/services/chat-service.ts` e composição em `src/agents/history.ts`; testes novos em `src/tests/`; nenhum endpoint novo, nenhuma mudança em arena/bench/MCP/learning

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Princípio | Avaliação | Evidência no plano |
|-----------|-----------|--------------------|
| 1. Camadas explícitas (http/cli → controller → service → model) | PASS | Builder puro em `src/context/`; `ChatService` orquestra store, memória e estratégia; sem IO no domínio do builder |
| 2. Validações na fronteira com `zod` | PASS | Configuração `CONTEXT_BUDGET_*` validada com schema zod; entradas internas tipadas |
| 3. Erros são domínio | PASS | Valores de budget inválidos não lançam: fallback para o padrão por seção, sem novo erro de domínio |
| 4. Teste é parte da tarefa | PASS | Testes unitários de budget/corte/ordem/imutabilidade e integração de chat por estratégia; gates `typecheck` e `test` |
| 5. Segurança por padrão | PASS | Não lê `.env`; nunca imprime prompts, fatos ou segredos; testes determinísticos sem rede |
| 6. Spec antes de código | PASS | Spec `013-context-section-budget` validada antes deste plano |
| 7. Pequeno e reversível | PASS | Tarefas atômicas: schema/config → funções de corte → builder → integração chat → testes/gates |
| 8. Funções puras | PASS | Parsing de budget, truncamento de resumo, seleção de janela e memórias e formatação operam sem mutação e sem IO |
| 9. Persistência SQLite local | PASS | Nenhuma migração ou query nova; apenas leitura existente via stores |

**Pós-design (Phase 1)**: Reavaliado após `research.md`, `data-model.md`, `contracts/` e `quickstart.md`; todos os nove princípios permanecem PASS. Nenhuma entrada em Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/013-context-section-budget/
├── plan.md                          # Este arquivo
├── research.md                      # Decisões técnicas (Phase 0)
├── data-model.md                    # Entidades, orçamento e algoritmo de corte (Phase 1)
├── quickstart.md                    # Cenários de validação (Phase 1)
├── contracts/
│   ├── context-builder.md           # Contrato interno do builder puro
│   └── context-budget-env.md        # Contrato das variáveis CONTEXT_BUDGET_*
├── checklists/requirements.md       # Checklist da spec (já existente)
└── tasks.md                         # Phase 2 (/speckit.tasks)
```

### Source Code (repository root)

```text
src/
├── context/
│   ├── context-builder.ts           # NOVO: budget env, cortes puros, montagem do prompt e breakdown
│   └── tokens.ts                    # ALTERADO (se necessário): reexportar/usar estimateTokens
├── agents/
│   └── history.ts                   # ALTERADO: composePrompt delega ao builder (compatibilidade)
├── services/
│   └── chat-service.ts              # ALTERADO: usa builder para todas as estratégias e injeta env
├── http/
│   └── server.ts                    # ALTERADO (mínimo): repassa opção de env/budget se necessário para testes HTTP
└── tests/
    ├── context-builder.test.ts      # NOVO: tetos baixos, ordem de corte, resumo, imutabilidade
    ├── chat-context-budget.test.ts  # NOVO: integração runChat/HTTP, disposição por estratégia, breakdown
    └── helpers/
        └── memory-store.ts          # ALTERADO: suporte a scores explícitos no recall fake, se necessário
```

**Structure Decision**: Projeto único existente. `src/context/context-builder.ts` concentra toda a lógica pura de orçamento e composição. `chat-service.ts` continua sendo o orquestrador que coleta resumo, histórico e memórias (já com score) e entrega ao builder. `composePrompt` em `src/agents/history.ts` é mantido como fachada compatível para testes/chamadores existentes.

## Design Decisions

1. **Environment parsing com zod**: `CONTEXT_BUDGET_SUMMARY`, `CONTEXT_BUDGET_WINDOW`, `CONTEXT_BUDGET_MEMORIES` lidos de `NodeJS.ProcessEnv` (injetável). Aceita apenas inteiros não negativos; qualquer valor ausente/inválido usa o padrão da seção (200/1200/300).
2. **Corte do resumo**: texto único reduzido por code points a `budget * 4` caracteres (garante `estimateTokens <= budget`); orçamento 0 ou texto vazio omitem o bloco.
3. **Corte da janela**: remove mensagens da mais antiga à mais recente, uma mensagem inteira por vez, até a soma estimada caber no teto; mantém ordem cronológica. Se nem a mais recente couber, janela vazia.
4. **Corte de memórias**: normaliza fatos (trim, descarta vazios) preservando score e ordem; enquanto a soma exceder o teto, remove o item de menor score; em empate, remove o que aparece depois (maior índice) na ordem recebida; preserva a ordem relativa dos remanescentes.
5. **System e pedido atual intocados**: `systemPrompt` da estratégia e `message` do usuário nunca passam por corte; participam apenas da estimativa do breakdown.
6. **Todas as estratégias**: `runChat` seleciona a estratégia e chama o builder uma única vez antes de `strategy.run({ objective })`; reflexão reutiliza o mesmo `objective` orçado. Assim React, plano e execução e variantes refletidas herdam o mesmo comportamento.
7. **Breakdown compatível**: manter o formato público `ContextBreakdown` (`system`, `history`, `memories`, `request`, `total`). O campo `history` agrega o resumo retido + as mensagens retidas da janela, como já ocorre hoje, para não quebrar o contrato de métricas; os valores refletem somente o que entrou no prompt orçado.
8. **Sem quebra de formato**: com budgets padrão e entradas pequenas, o prompt gerado é idêntico ao atual (`[Resumo...]`, `[Histórico...]`, `[Memórias...]`, `[Pedido atual]`), preservando testes existentes.
9. **Testabilidade**: builder aceita budget explícito; `runChat` aceita `env` opcional para testes de configuração sem mutar `process.env` global.

## Implementation Order

1. Criar `src/context/context-builder.ts` com schema zod de env, `parseContextBudget`, defaults e tipos (`ContextBudget`, `ScoredMemory`, `BuildContextInput`, `BuiltContext`).
2. Implementar funções puras de corte: `truncateSummary`, `selectWindow`, `selectMemories` e composição do prompt com os mesmos rótulos atuais.
3. Implementar `buildContext` retornando `{ prompt, sections, breakdown }`; atualizar `composePrompt` para delegar/continuar compatível.
4. Integrar em `runChat`: coletar resumo/histórico/memórias com score, chamar builder com `env` injetável, usar prompt como `objective` e breakdown real nas métricas.
5. Ajustar `FakeMemoryStore` (se necessário) para permitir scores explícitos em testes de ordem de corte.
6. Criar `src/tests/context-builder.test.ts`: tetos baixos para resumo, janela e memórias, empates, orçamento zero, mensagem indivisível, imutabilidade, defaults e valores inválidos.
7. Criar `src/tests/chat-context-budget.test.ts`: aplicação a todas as estratégias, preservação de system/pedido, breakdown coerente, reflexão reutilizando prompt orçado.
8. Rodar `npm run typecheck` e `npm test`; corrigir regressões mantendo todos os testes existentes verdes.
