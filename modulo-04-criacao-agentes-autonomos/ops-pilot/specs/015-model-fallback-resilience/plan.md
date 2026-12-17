# Implementation Plan: Resiliência de Modelo com Fallback

**Branch**: `015-model-fallback-resilience` | **Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/015-model-fallback-resilience/spec.md`

## Summary

Adicionar resiliência de modelo à fábrica `src/agents/model.ts`: o modelo primário passa a ser executado com `withRetry` e, quando configurado, recebe um modelo reserva via `withFallbacks([reserva])`. A fábrica continua devolvendo um `BaseChatModel`, preservando `bindTools` e `withStructuredOutput` usados pelas estratégias e pelo roteador. Quando o reserva atende uma chamada, o trace do turno recebe um evento `fallback` com modelo de origem, destino e nó; `metrics.modelUsed` informa o modelo efetivo do `/chat`. Se o primário esgotar as tentativas e não houver reserva ou o reserva também falhar, o erro de domínio `ModelUnavailableError` é traduzido na borda HTTP para `503 MODEL_UNAVAILABLE`, sem persistir o turno e sem expor detalhes do provedor. `OPENROUTER_MODEL_FALLBACK` é opcional e valores ausentes, vazios ou iguais ao primário não criam um reserva distinto.

## Technical Context

**Language/Version**: TypeScript ESM com `strict: true`, Node.js 24 LTS

**Primary Dependencies**: `@langchain/core` (`BaseChatModel`, `Runnable`, `withRetry`, `withFallbacks`, mensagens), `@langchain/openai` (`ChatOpenAI`), `zod` `^3.25.76`, `node:async_hooks` (`AsyncLocalStorage`, já usado pelo projeto), `express`, `node:test` via `tsx`; nenhuma dependência nova

**Storage**: Sem tabela, migração ou schema novo. Persistência de conversa, memórias, resumo e aprendizado continua nos stores existentes e fora do modelo

**Testing**: `node:test` via `tsx`, offline e determinístico. `ScriptedChatModel`/modelos fake com falhas roteirizadas para exercitar retry, fallback e falha total; integração HTTP via `createApp`; testes existentes de métricas/trace ajustados ao novo evento e campo `modelUsed`

**Target Platform**: Servidor Linux com Node.js 24; serviço HTTP Express existente e CLIs arena/bench

**Project Type**: Projeto único (serviço web + CLIs) em `src/`

**Performance Goals**: Primário com duas tentativas totais por padrão (uma repetição); reserva acionado no máximo uma vez por chamada; overhead do wrapper desprezível frente à chamada de rede; timeout total do `/chat` inalterado (180 s padrão)

**Constraints**: Preservar a interface `BaseChatModel` (`bindTools`, `withStructuredOutput`, `invoke`/`stream`) para não quebrar ReAct, Plan-and-Execute, Reflexão, roteador, aprendizado e sumarização; nenhuma leitura de `.env` em testes; nenhum detalhe de provedor no `503`; trace determinístico e com `node` obrigatório; `modelUsed` só é `null` quando não houve chamada de modelo; fallback de rota do roteador continua distinto do fallback de modelo

**Scale/Scope**: Alterações concentradas em `src/agents/model.ts`, novo `src/agents/model-resilience.ts`, `src/agents/errors.ts`, `src/agents/strategy.ts`, `src/agents/trace.ts`, `src/graph/production-graph.ts`, `src/services/chat-service.ts` e `src/http/chat-controller.ts`; testes em `src/tests/**`; arena, bench e MCP ganham resiliência pela fábrica sem mudança de formato de saída

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Princípio | Avaliação | Evidência no plano |
|-----------|-----------|--------------------|
| 1. Camadas explícitas (http/cli → controller → service → model) | PASS | A fábrica/wrapper fica em `agents` (modelo); o grafo apenas orquestra; `runChat` mantém IO e persistência; o controller traduz `ModelUnavailableError` em `503` |
| 2. Validações na fronteira com `zod` | PASS | `OPENROUTER_MODEL_FALLBACK` é validado no schema de ambiente; entradas HTTP existentes permanecem em `chatRequestSchema`; a saída estruturada do roteador continua revalidada |
| 3. Erros são domínio | PASS | Novo `ModelUnavailableError` (`MODEL_UNAVAILABLE`) traduzido para `503`; `ChatTimeoutError` continua `504`; `UnknownStrategyError` continua `422`; erros internos continuam `500` |
| 4. Teste é parte da tarefa | PASS | Testes unitários da fábrica/wrapper, fallback, trace, métricas e `503`, além de integração HTTP offline; suíte existente ajustada |
| 5. Segurança por padrão | PASS | Nenhum segredo em log/teste; mensagem pública do `503` é genérica; `cause` interna não é serializada; testes usam objetos de ambiente, nunca `.env` |
| 6. Spec antes de código | PASS | Spec `015-model-fallback-resilience` validada antes deste plano |
| 7. Pequeno e reversível | PASS | Sequência atômica: contrato de tipos/erro → fábrica/wrapper → tracker de fallback → grafo/`runChat` → HTTP → testes |
| 8. Funções puras | PASS | Parsing de ambiente, resolução de nomes, montagem de evento `fallback`, consolidação de trace, payload de erro e cálculo de `modelUsed` são helpers puros; efeitos de IO ficam no wrapper e stores |
| 9. Persistência SQLite local | PASS | Nenhuma DDL/query nova; o turno continua sendo persistido apenas após sucesso do grafo |

**Pós-design (Phase 1)**: Reavaliado após `research.md`, `data-model.md`, `contracts/` e `quickstart.md`; todos os nove princípios permanecem PASS. Nenhuma entrada em Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/015-model-fallback-resilience/
├── plan.md                              # Este arquivo
├── research.md                          # Decisões técnicas (Phase 0)
├── data-model.md                        # Entidades, tracker, estado e invariantes (Phase 1)
├── quickstart.md                        # Cenários de validação (Phase 1)
├── contracts/
│   ├── http-chat.md                     # Contrato atualizado de POST /chat (200 com modelUsed e 503)
│   ├── model-factory.md                 # Contrato da fábrica/wrapper resiliente
│   └── trace.md                         # Contrato do TraceEvent com fallback e node
└── checklists/requirements.md           # Checklist da spec (já existente)
```

### Source Code (repository root)

```text
src/
├── agents/
│   ├── model.ts                         # ALTERADO: OPENROUTER_MODEL_FALLBACK, validação e criação do wrapper resiliente
│   ├── model-resilience.ts              # NOVO: wrapper BaseChatModel, tracker AsyncLocalStorage e helpers puros
│   ├── errors.ts                        # ALTERADO: ModelUnavailableError (MODEL_UNAVAILABLE)
│   ├── strategy.ts                      # ALTERADO: TraceEvent com variante fallback
│   ├── trace.ts                         # ALTERADO: formatação determinística do evento fallback
│   ├── metrics.ts                       # INALTERADO: contagem/latência existentes continuam válidas
│   ├── react.ts                         # INALTERADO no fluxo; passa a usar o modelo resiliente injetado
│   ├── plan-and-execute.ts              # INALTERADO no fluxo; passa a usar o modelo resiliente injetado
│   ├── reflection.ts                    # INALTERADO no fluxo; passa a usar o modelo resiliente injetado
│   └── index.ts                         # INALTERADO: registry existente
├── graph/
│   └── production-graph.ts              # ALTERADO: contexto de tracker por turno, evento fallback, modelUsed e rethrow de ModelUnavailableError
├── services/
│   └── chat-service.ts                  # ALTERADO: propaga modelUsed para ChatMetrics; mantém persistência/timeout
├── http/
│   ├── chat-controller.ts               # ALTERADO: mapeia ModelUnavailableError para 503
│   ├── error-payloads.ts                # ALTERADO: payload modelUnavailable
│   └── schemas.ts                       # INALTERADO
└── tests/
    ├── model.test.ts                    # ALTERADO: fallback opcional, validação de ambiente e wrapper
    ├── model-resilience.test.ts         # NOVO: retry, fallback, modelUsed, bindTools/structured output, falha total
    ├── production-graph.test.ts         # ALTERADO: fallback no roteador/estratégia, evento fallback e modelUsed
    ├── http-chat-router.test.ts         # ALTERADO: 503, precedência de erros e modelUsed no /chat
    ├── chat-errors.test.ts              # ALTERADO: 503 sem persistência e sem detalhes internos
    ├── chat-token-metrics.test.ts       # ALTERADO: metrics.modelUsed no contrato de 200
    └── helpers/
        ├── scripted-chat-model.ts       # ALTERADO: respostas roteirizadas com falha/erro
        └── http-chat.ts                 # REUTILIZADO/ajustado apenas se necessário para modelos resilientes
```

**Structure Decision**: Projeto único em `src/`, mantendo `http → service → agents/domain` e persistência fora do modelo. O wrapper resiliente fica na camada de modelo (`src/agents/model-resilience.ts`) e é criado pela fábrica `src/agents/model.ts`; o grafo apenas orquestra e coleta observabilidade do turno. O `ModelUnavailableError` nasce na camada de modelo, atravessa o serviço e é traduzido no controller HTTP.

## Complexity Tracking

Nenhuma violação da constituição; nenhuma justificativa necessária.
