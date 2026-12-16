# Implementation Plan: Instrumentação de Contexto e Tokens

**Branch**: `011-context-token-metrics` | **Date**: 2026-12-14 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/011-context-token-metrics/spec.md`

## Summary

Instrumentar a medição de contexto do OpsPilot sem alterar o comportamento de raciocínio. Um novo módulo puro `src/context/tokens.ts` centraliza `estimateTokens` (chars/4, teto), o cálculo de `contextBreakdown` por fonte e a extração do usage real de um `LLMResult` do LangChain. O `CountingCallbackHandler` passa a acumular `promptTokens` em `handleLLMEnd`, as estratégias transportam esse valor em `StrategyResult.usage` e a reflexão soma base, crítico e regenerações. O `chat-service` calcula o breakdown antes de executar a estratégia e devolve `promptTokens` e `contextBreakdown` dentro de `metrics`, de forma aditiva. Um script `scripts/conversa-longa.sh` conduz uma conversa de múltiplos turnos e imprime o `promptTokens` de cada turno. Toda a lógica nova nasce com testes offline.

## Technical Context

**Language/Version**: TypeScript ESM com `strict: true`, Node.js 24 LTS

**Primary Dependencies**: `@langchain/core` `0.3.80` (`BaseCallbackHandler`, `LLMResult`, `usage_metadata`), `@langchain/openai` `0.4.9` (`tokenUsage`/`usage_metadata`), `express` `^4.21.0`, `zod` `^3.25.76`, `node:test` via `tsx`; nenhuma dependência nova

**Storage**: Nenhuma persistência nova. Métricas existem apenas na resposta `200` do chat; conversas, memórias e SQLite permanecem inalterados

**Testing**: `node:test` via `tsx`; modelos scriptados com usage real, estratégias fake, servidor HTTP real em porta efêmera e script bash testado contra um stub local `node:http`; nenhum teste acessa rede externa ou `.env`

**Target Platform**: Servidor Linux com Node.js 24; script de validação em bash com `curl` e `jq`

**Project Type**: Projeto único (serviço web + CLI) em `src/`, com script de apoio em `scripts/`

**Performance Goals**: Estimativa O(n) sobre os caracteres do contexto, sem chamada extra ao modelo, sem IO adicional e sem alteração no número de chamadas de LLM; overhead desprezível em relação à latência do provedor

**Constraints**: `promptTokens` é real ou `null`, nunca estimado; `contextBreakdown` é somente numérico e não expõe conteúdo; contrato do chat é aditivo; respostas de erro não ganham métricas; arena, bench, CLIs e MCP não são alterados; `npm run typecheck` e `npm test` sempre verdes; nenhum segredo versionado ou lido de `.env`

**Scale/Scope**: Um breakdown e um usage por turno; histórico limitado à janela existente de 12 mensagens; script com 8 turnos por padrão; sem persistência, endpoint novo, dashboard ou retenção de métricas

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Princípio | Avaliação | Evidência no plano |
|-----------|-----------|--------------------|
| 1. Camadas explícitas (http/cli → controller → service → model) | PASS | `context/tokens` é utilitário puro; `agents/metrics` coleta usage; `agents/*` expõem resultado; `services/chat-service` orquestra breakdown e métricas; controller apenas serializa a resposta existente |
| 2. Validações na fronteira com `zod` | PASS | O corpo do `/chat` continua validado por `chatRequestSchema`; o script valida `TURNS` e dependências antes de enviar requisições; tipos internos são explícitos |
| 3. Erros são domínio | PASS | Erros existentes do chat permanecem; a extração de usage é defensiva e não lança; o script traduz falhas em mensagem stderr + exit code |
| 4. Teste é parte da tarefa | PASS | Testes unitários de tokens/usage, integração do `/chat`, reflexão, estratégias e script; typecheck/test como gates |
| 5. Segurança por padrão | PASS | Métricas expõem apenas inteiros; nenhum prompt, fato, mensagem ou segredo na resposta; script não lê `.env` nem imprime credenciais |
| 6. Spec antes de código | PASS | Spec `011-context-token-metrics` validada (16/16 itens) antes deste plano |
| 7. Pequeno e reversível | PASS | Fases atômicas: módulo puro → callback → estratégias/reflexão → serviço/HTTP → script → testes e gates |
| 8. Funções puras | PASS | `estimateTokens`, `estimateContextBreakdown`, `extractPromptTokens` e `sumUsage` são puras; o contador é estado isolado por turno |
| 9. Persistência SQLite local | PASS | Nenhuma tabela, DDL, query ou migração nova; a persistência de conversas e memórias não é tocada |

**Pós-design (Phase 1)**: Reavaliado após `research.md`, `data-model.md`, `contracts/` e `quickstart.md`; todos os nove princípios continuam PASS. Nenhuma entrada em Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/011-context-token-metrics/
├── plan.md                          # Este arquivo
├── research.md                      # Decisões técnicas (Phase 0)
├── data-model.md                    # Entidades, invariantes e ciclo do turno (Phase 1)
├── quickstart.md                    # Cenários de validação (Phase 1)
├── contracts/
│   ├── http-chat-metrics.md         # Contrato aditivo de metrics no /chat
│   ├── context-tokens.md            # Contrato do módulo de estimativa e usage
│   └── conversa-longa-script.md     # Contrato do script bash
├── checklists/requirements.md       # Checklist da spec (já existente)
└── tasks.md                         # Phase 2 (/speckit.tasks)
```

### Source Code (repository root)

```text
src/
├── context/
│   └── tokens.ts                    # NOVO: estimateTokens, breakdown, extractPromptTokens, sumUsage
├── agents/
│   ├── metrics.ts                   # ALTERADO: handleLLMEnd e usage no contador
│   ├── strategy.ts                  # ALTERADO: systemPrompt opcional e usage no StrategyResult
│   ├── react.ts                     # ALTERADO: expõe systemPrompt e usage
│   ├── plan-and-execute.ts          # ALTERADO: expõe PLANNER_PROMPT e usage
│   ├── reflection.ts                # ALTERADO: usage do crítico, sumUsage e systemPrompt herdado
│   └── history.ts                   # ALTERADO: normalizeMemories compartilhado
├── services/
│   └── chat-service.ts              # ALTERADO: contextBreakdown e promptTokens no ChatMetrics
└── tests/
    ├── tokens.test.ts               # NOVO: estimativa e breakdown (US2)
    ├── token-usage.test.ts          # NOVO: extração de usage, contador e sumUsage (US1)
    ├── chat-token-metrics.test.ts   # NOVO: promptTokens real, null, parcial e concorrência (US1)
    ├── chat-context-breakdown.test.ts # NOVO: breakdown por fonte no /chat (US2)
    ├── conversa-longa-script.test.ts# NOVO: stdout, n/a e falhas do script (US3)
    ├── history.test.ts              # ALTERADO: normalizeMemories
    ├── http-chat.test.ts            # ALTERADO: métricas aditivas
    ├── chat-history.test.ts         # ALTERADO: métricas aditivas
    ├── learning-chat.test.ts        # ALTERADO: conjunto de chaves de metrics
    ├── react.test.ts                # ALTERADO: uso real propagado
    ├── reflection.test.ts           # ALTERADO: sumUsage e agregação
    ├── plan-and-execute.test.ts     # ALTERADO: usage do modelo scriptado
    └── helpers/
        ├── scripted-chat-model.ts   # ALTERADO: propaga usage_metadata para llmOutput
        ├── http-chat.ts             # ALTERADO: fake com systemPrompt e usage
        └── scripted-critic.ts       # ALTERADO: verdict com usage opcional

scripts/
└── conversa-longa.sh                # NOVO: conversa de N turnos e impressão do promptTokens
```

**Structure Decision**: Projeto único existente. A medição pura fica em `src/context/`, a coleta de telemetria do LangChain fica em `src/agents/metrics.ts`, a orquestração do turno permanece em `src/services/chat-service.ts` e a borda HTTP não muda. O script de validação fica em `scripts/` para acompanhar o script de apoio existente. Nenhuma alteração é feita em arena, bench, CLIs ou MCP.

## Design Decisions

1. **Módulo puro e único para estimativa**: `estimateTokens` usa `Array.from(text).length` e `Math.ceil`; `estimateContextBreakdown` soma por item de histórico e memória. Isso evita contar rótulos/separadores e mantém a função testável sem IO.
2. **Usage via callback**: `CountingCallbackHandler.handleLLMEnd` extrai `llmOutput.tokenUsage.promptTokens` e, como fallback, `usage_metadata.input_tokens`. O valor `0` é válido; inválidos são ignorados; a mesma chamada não é contada duas vezes.
3. **Usage sem tocar em `RunMetrics`**: `StrategyResult` ganha `usage?: TokenUsage`. `react` e `plan-and-execute` retornam o contador; `withReflection` soma base, crítico e regenerações com `sumUsage`. Arena e bench continuam com `{ llmCalls, latencyMs }`.
4. **System prompt exposto pela estratégia**: `ReasoningStrategy.systemPrompt?: string`; React usa `SYSTEM_PROMPT`/custom, plan-and-execute usa `PLANNER_PROMPT`, reflexão herda a base. Fake sem prompt produz `system = 0`.
5. **Fatos normalizados uma vez**: `normalizeMemories` sai de dentro de `composePrompt` e passa a ser usado também pelo breakdown, garantindo que só fatos injetados sejam contados.
6. **Breakdown antes da execução**: o `chat-service` calcula o breakdown depois de carregar histórico, recuperar memórias e selecionar a estratégia, mas antes de executar. O `promptTokens` real é agregado durante a execução.
7. **Contrato aditivo**: `metrics` mantém `llmCalls`, `latencyMs` e `historyMessages` e ganha `promptTokens` e `contextBreakdown`. Erros não ganham métricas. Clientes que ignoram campos extras continuam funcionando.
8. **Script simples e verificável**: bash + `curl` + `jq`, `set -euo pipefail`, `BASE_URL`/`TURNS`, stdout com uma linha por turno e stderr para `conversationId`/erros. O teste automatizado usa um stub local `node:http`.
9. **Sem persistência**: métricas não vão para SQLite, não ganham endpoint e não alteram arena/bench/MCP.
10. **Limitação explícita**: o breakdown usa apenas a instrução principal da estratégia; instruções auxiliares de crítico/planner/executor ficam cobertas pelo `promptTokens` real.

## Implementation Order

1. Criar `src/context/tokens.ts` e `src/tests/tokens.test.ts` (estimativa + breakdown).
2. Estender `CountingCallbackHandler` e criar `src/tests/token-usage.test.ts` (extração, acumulação, `sumUsage`).
3. Adicionar `systemPrompt`/`usage` ao contrato interno e implementar em `react`, `plan-and-execute` e `reflection`; atualizar testes de estratégias e reflexão.
4. Extrair `normalizeMemories`, calcular breakdown no `chat-service` e atualizar `ChatMetrics`; criar `src/tests/tokens.test.ts` e `src/tests/chat-context-breakdown.test.ts`.
5. Criar `scripts/conversa-longa.sh` e `src/tests/conversa-longa-script.test.ts`.
6. Atualizar asserções de métricas existentes em `http-chat`, `chat-history` e `learning-chat`.
7. Rodar `npm run typecheck` e `npm test`; corrigir regressões e confirmar que `data/` não muda.

## Complexity Tracking

> Sem violações da constituição que precisem de justificativa.

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| Nenhuma | — | — |

## Phase Status

- [x] Phase 0 — Research (`research.md`)
- [x] Phase 1 — Data model, contracts e quickstart
- [x] Phase 2 — Tasks (`/speckit.tasks`)
- [x] Phase 3 — Implement (`/speckit.implement`)
