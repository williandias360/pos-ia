# Implementation Plan: Camada Reflection para Estratégias de Raciocínio

**Branch**: `002-reflection-layer` | **Date**: 2026-11-30 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/002-reflection-layer/spec.md`

## Summary

Adicionar uma camada de reflexão que decora qualquer `ReasoningStrategy`: executa a estratégia base, um crítico com o mesmo modelo avalia a resposta contra as observações do trace e devolve `{approved, feedback}`, e, se reprovar, a base é regenerada com o feedback no contexto até aprovação ou `maxReflections` (padrão 2). Cada avaliação anexa um evento `critique` ao trace e as métricas somam as chamadas extras. A arena passa a expor `reflect:react` e `reflect:plan-and-execute`, mantendo `react` e `plan-and-execute` como padrão.

## Technical Context

**Language/Version**: Node.js 24 LTS, TypeScript ESM com `strict: true`

**Primary Dependencies**: `@langchain/core` 0.3.80, `@langchain/langgraph` 0.2.74, `@langchain/openai` 0.4.9, `zod` 3.25, `node:test` via `tsx`

**Storage**: N/A para reflexão (trace e métricas em memória); o store JSON/Postgres existente não é alterado

**Testing**: `node:test` com `ScriptedChatModel`, estratégias fake e crítico fake; sem rede e sem banco

**Target Platform**: Node.js (biblioteca + CLI da arena)

**Project Type**: Projeto único, sem frontend

**Performance Goals**: zero chamadas extras com `maxReflections = 0`; no máximo `maxReflections` ciclos de crítica/regeneração; sem alterar o limite de iterações da base

**Constraints**: mesmo modelo e configuração para base e crítico; nenhuma variável de ambiente nova; `StrategyResult` retrocompatível; testes determinísticos; nenhuma quebra nas estratégias existentes

**Scale/Scope**: 1 decorador, 1 crítico padrão, 2 nomes refletidos na arena, 2 erros de domínio novos, 1 helper puro de feedback

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Princípio | Status | Evidência |
|-----------|--------|-----------|
| Camadas explícitas | PASS | `src/agents/reflection.ts` é camada de serviço/agente; helpers puros em `strategy.ts`; CLI apenas orquestra. Domínio não faz IO além das chamadas de modelo já existentes. |
| Validações na fronteira | PASS | `maxReflections` e a saída do crítico são validados com zod antes de virar domínio. |
| Erros são domínios | PASS | Novos `InvalidReflectionLimitError` e `CriticOutputError`; tradução na borda da arena. |
| Teste é parte da tarefa | PASS | `src/tests/reflection.test.ts` e atualizações em `src/tests/arena.test.ts`; typecheck e test sempre verdes. |
| Segurança por padrão | PASS | Nenhum segredo novo; o crítico reutiliza o modelo da base; nenhuma leitura de `.env` no código de reflexão. |
| Spec antes de código | PASS | `spec.md` aprovada e este plano antecedem a implementação. |
| Pequeno e reversível | PASS | Decorador aditivo, sem alterar o contrato `ReasoningStrategy`; mudanças pequenas em React/Plan-and-Execute e na arena. |
| Funções puras | PASS | `applyReflectionFeedback`, `sumMetrics`, `extractObservations` e a composição de feedback do crítico são funções puras. |

Nenhuma violação; `Complexity Tracking` fica vazio.

### Re-check pós-design (Phase 1)

Após gerar `research.md`, `data-model.md`, `contracts/` e `quickstart.md`, os gates foram reavaliados:

| Gate | Resultado | Observação |
|------|-----------|------------|
| Camadas explícitas | PASS | Nenhum artefato de design introduz IO novo; `reflection.ts` só orquestra modelo/estratégia. |
| Validações na fronteira | PASS | `maxReflections` e `CritiqueResult` têm schema zod definido em `data-model.md`. |
| Erros são domínios | PASS | Dois erros mapeados em `contracts/reflection.md`, sem `Error` genérico. |
| Teste é parte da tarefa | PASS | `quickstart.md` lista os cenários offline que viram `src/tests/reflection.test.ts`. |
| Segurança por padrão | PASS | Contrato não lê `.env` nem imprime segredos; modelo é injetado. |
| Spec antes de código | PASS | Todos os FRs/SCs têm artefato de design correspondente. |
| Pequeno e reversível | PASS | Campo `reflection` opcional e nomes refletidos opt-in. |
| Funções puras | PASS | `applyReflectionFeedback`, `sumMetrics` e `extractObservations` isolados e testáveis. |

Sem violações. O design está pronto para `/speckit.tasks`.

## Phase Status

| Fase | Artefato | Status |
|------|----------|--------|
| 0 — Research | `research.md` | Completo; nenhum `NEEDS CLARIFICATION` |
| 1 — Design & Contracts | `data-model.md`, `contracts/reflection.md`, `contracts/arena-cli.md`, `quickstart.md` | Completo |
| 2 — Tasks | `tasks.md` | Completo (20 tarefas, todas `[X]`) |

## Project Structure

### Documentation (this feature)

```text
specs/002-reflection-layer/
├── plan.md              # Este arquivo
├── research.md          # Phase 0
├── data-model.md        # Phase 1
├── quickstart.md        # Phase 1
├── contracts/
│   ├── reflection.md    # Contrato do decorador e do crítico
│   └── arena-cli.md     # Delta da arena com nomes refletidos
└── tasks.md             # Phase 2 (/speckit.tasks)
```

### Source Code (repository root)

```text
src/
├── agents/
│   ├── errors.ts             # + InvalidReflectionLimitError, CriticOutputError
│   ├── reflection.ts         # + withReflection, ModelCritic, schemas, helpers
│   ├── strategy.ts           # + ReflectionSummary opcional, applyReflectionFeedback
│   ├── react.ts              # usa feedback do contexto na mensagem
│   ├── plan-and-execute.ts   # usa feedback do contexto no input do grafo
│   └── metrics.ts            # reutilizado pelo crítico
├── services/
│   └── arena-service.ts      # + BASE_/REFLECTED_/ALL_STRATEGY_NAMES
├── arena.ts                  # registry com as quatro estratégias
└── tests/
    ├── reflection.test.ts    # novo
    ├── arena.test.ts         # atualizado
    └── helpers/
        └── scripted-chat-model.ts  # opcionalmente captura mensagens
```

**Structure Decision**: Projeto único. O decorador fica em `src/agents/reflection.ts` porque opera sobre o contrato de estratégia, não sobre HTTP/CLI. A arena apenas registra as variantes e permanece a única camada de apresentação. Nenhum model ou store novo é necessário.

## Implementation Workstreams

### 0. Research e decisões

Consolidar em `research.md` as decisões sobre composição, transporte de feedback, métricas, merge de trace, condição de parada, registry da arena e tratamento de erros. Nenhum `NEEDS CLARIFICATION` pendente.

### 1. Contratos de domínio e erros

- Adicionar `ReflectionSummary` e o campo opcional `reflection?: ReflectionSummary` em `StrategyResult` (`src/agents/strategy.ts`), preservando compatibilidade.
- Adicionar `applyReflectionFeedback(input: ReasoningInput): string`, que anexa `input.context.reflectionFeedback` ao objetivo de forma determinística, sem alterar o objetivo original quando não há feedback.
- Adicionar `InvalidReflectionLimitError` (`INVALID_REFLECTION_LIMIT`) e `CriticOutputError` (`CRITIC_OUTPUT_ERROR`) em `src/agents/errors.ts`.

### 2. Crítico

- Definir `CritiqueContext` (objetivo, resposta, observações, feedback anterior, tentativa), `CritiqueResult` (`approved`, `feedback`, `metrics?`) e a interface `Critic`.
- Implementar `ModelCritic` com `llm.withStructuredOutput(critiqueSchema)`, usando o mesmo modelo da base.
- O prompt do crítico recebe objetivo, resposta e observações extraídas do trace; quando não houver observações, registra explicitamente a ausência de evidências.
- Medir as chamadas do crítico com `CountingCallbackHandler`/`buildMetrics` e devolver `metrics` no resultado.

### 3. Decorador `withReflection`

- `withReflection(strategy, options)` valida `maxReflections` (inteiro `>= 0`, padrão 2) e devolve `{ name: "reflect:<base>", run }`. `maxReflections` conta **avaliações do crítico**; logo, no máximo `maxReflections - 1` regenerações.
- `run` executa a base, avalia com o crítico, anexa `critique` ao trace e, se reprovar com orçamento, regenera chamando a base com `context.reflectionFeedback` e `context.reflectionAttempt`.
- Soma métricas de todas as execuções e do crítico; preserva a ordem do trace (base → critique → regeneração → critique → …).
- Para em aprovação ou quando `reflectionsUsed >= maxReflections`; em esgotamento, devolve a última resposta com feedback e `reflection.exhausted = true`.
- `maxReflections = 0` retorna o resultado base sem chamar o crítico.
- Saída malformada do crítico vira `CriticOutputError`; erros de domínio sobem para a borda.

### 4. Feedback nas estratégias base

- `src/agents/react.ts` passa a compor a mensagem do usuário com `applyReflectionFeedback(input)`.
- `src/agents/plan-and-execute.ts` passa o objetivo composto com feedback como `input` do grafo, para planner/executor/replanner enxergarem a correção.
- Sem feedback, o comportamento atual permanece idêntico.

### 5. Arena

- Em `src/services/arena-service.ts`, separar `BASE_STRATEGY_NAMES` (`react`, `plan-and-execute`) e `REFLECTED_STRATEGY_NAMES` (`reflect:react`, `reflect:plan-and-execute`) de `ALL_STRATEGY_NAMES`; `STRATEGY_NAMES` permanece como alias das base para compatibilidade.
- `src/arena.ts` registra as quatro estratégias com uma única instância de modelo e store; valida nomes contra `ALL_STRATEGY_NAMES` antes de criar o modelo; sem `--strategies`, usa apenas as base.
- A saída continua usando `formatTrace`/`formatMetrics`, agora exibindo eventos `critique` e métricas somadas.

### 6. Testes e validação

- `src/tests/reflection.test.ts`: aprovação imediata, reprovação→aprovação, esgotamento, `maxReflections=0`, limite inválido, crítico malformado, preservação de trace, soma de métricas, estratégia fake e Plan-and-Execute.
- `src/tests/arena.test.ts`: nomes refletidos disponíveis, padrão base, objetivo/opções iguais, nome desconhecido rejeitado antes de executar.
- Teste puro de `applyReflectionFeedback`.
- Rodar `npm run typecheck` e `npm test`; validar a arena offline com `--strategies reflect:react` e `reflect:plan-and-execute`.

## Testing Plan

| Arquivo | Cobertura | Rede/DB |
|---------|-----------|---------|
| `src/tests/reflection.test.ts` | Aprovação, regeneração, esgotamento, `maxReflections=0`, erros, trace, métricas, fake + Plan-and-Execute | Não |
| `src/tests/arena.test.ts` | Registry refletido, padrão base, validação prévia, mesmo input | Não |
| `src/tests/trace.test.ts` | Formatação de `critique` já coberta | Não |
| `src/tests/react.test.ts` | Base ReAct continua verde | Não |
| `src/tests/plan-and-execute.test.ts` | Base Plan-and-Execute continua verde | Não |

## Risks & Mitigations

| Risco | Mitigação |
|-------|-----------|
| Off-by-one em `maxReflections` | Definir `reflectionsUsed` como número de avaliações do crítico e testar 0, 1 e 2. |
| Métricas duplicadas | Somar componentes (base + crítico + regenerações); crítico devolve suas próprias métricas. |
| Feedback não chega à base | Helper puro testado e estratégias base compostas com `applyReflectionFeedback`; teste de integração com fake que captura `context`. |
| Trace duplicado/perdido | Concatenar base + `critique` + regeneração em ordem; teste explícito de preservação. |
| Custo padrão da arena dobrar | Manter `DEFAULT_STRATEGY_NAMES` só com as base; refletidas são opt-in. |
| Saída malformada do crítico | `CriticOutputError` com teste; arena traduz para exit code 1. |
| Quebra das estratégias base | Campo `reflection` opcional e comportamento idêntico sem feedback; suíte existente permanece verde. |

## Complexity Tracking

Nenhuma violação constitucional. Não há complexidade adicional a justificar.
