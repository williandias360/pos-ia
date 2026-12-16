# Implementation Plan: Sumarização de Histórico (Pruning)

**Branch**: `012-history-summarizer` | **Date**: 2026-12-14 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/012-history-summarizer/spec.md`

## Summary

Instrumentar a condensação automática do histórico de conversas longas em resumos de até ~150 tokens que preservam decisões, fatos, incidentes e pendências conforme `SUMMARIZER_PROMPT`. O resumo incorpora o anterior e é persistido na tabela `conversation_summaries`. Só atualiza quando pelo menos 8 mensagens novas saíram da janela; depois é injetado no próximo contexto junto às mensagens ativas. Um evento `"summarize"` é emitido como JSON Lines e callback opcional. Em falha, o chat preserva o resumo anterior e segue sem degradação.

## Technical Context

**Language/Version**: TypeScript ESM com `strict: true`, Node.js 24 LTS

**Primary Dependencies**: `@langchain/core` `0.3.80` (chat model invocation), `@langchain/openai` `0.4.9` (geração textual), `express` `^4.21.0`, `zod` `^3.25.76`, `node:test` via `tsx`; nenhuma dependência nova

**Storage**: Nova tabela SQLite `conversation_summaries` (uma linha por conversationId, chave primária e watermark `through_sequence`). Nenhuma coluna adicional em tabelas existentes (`conversations` ou `messages`). Evento é JSON Lines + callback, sem tabela de eventos.

**Testing**: `node:test` via `tsx`; `ScriptedChatModel` com respostas determinísticas; stores em memória para integração e `":memory:"` para SQLite; servidor HTTP local para endpoint; nenhum teste acessa rede externa ou `.env`

**Target Platform**: Servidor Linux com Node.js 24; banco SQLite local; sumário executável bash opcional

**Project Type**: Projeto único (serviço web + CLI) em `src/`, com scripts de apoio em `scripts/`

**Performance Goals**: Sumarização limitada por timeout (15 s por padrão); consulta ao summary endpoint é somente leitura do store; zero regressão no comportamento de falha do chat

**Constraints**: Sumarizar sincronamente antes da chamada LLM principal; em falha, manter resumo anterior e janela ativa; `HISTORY_WINDOW` muda de 12 para 8; redigir credenciais/email antes de persistir; eventos contêm apenas metadados; contrato aditivo

**Scale/Scope**: Uma linha `conversation_summaries` por conversa; atualiza quando pelo menos 8 mensagens novas saem da janela; resumo consolidado até ~150 tokens; uma chamada LLM por atualização

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Princípio | Avaliação | Evidência no plano |
|-----------|-----------|--------------------|
| 1. Camadas explícitas (http/cli → controller → service → model) | PASS | `SummarizationService` orquestra leitura de store, chamada LLM e escrita DB; controller expõe endpoint GET; store lida com DDL |
| 2. Validações na fronteira com `zod` | PASS | ID da conversa validado na borda HTTP; tipos internos explícitos |
| 3. Erros são domínio | PASS | `SummarizationFailedError` traduzido na borda; fallback silencioso (não lança stack trace) |
| 4. Teste é parte da tarefa | PASS | Testes de prompt/service, contexto, persistência, endpoint HTTP, concorrência e eventos; typecheck/test como gates |
| 5. Segurança por padrão | PASS | Credenciais identificadas e emails são removidos antes de persistir; evento sem conteúdo; nunca lê `.env` |
| 6. Spec antes de código | PASS | Spec `012-history-summarizer` validada (16/16 itens) antes deste plano |
| 7. Pequeno e reversível | PASS | Fases atômicas: DDL → service → prompt composition → endpoint → testes → gates |
| 8. Funções puras | PASS | `buildSummarizerPrompt`, `capSummary` e detecção de batch operam sobre entradas sem mutação; IO fica no service/store |
| 9. Persistência SQLite local | PASS | Nova tabela criada com DDL idempotente; prepared statements sempre; mock `":memory:"` para testes |

**Pós-design (Phase 1)**: Reavaliado após `research.md`, `data-model.md`, `contracts/` e `quickstart.md`; todos os nove princípios continuam PASS. Nenhuma entrada em Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/012-history-summarizer/
├── plan.md                          # Este arquivo
├── research.md                      # Decisões técnicas (Phase 0)
├── data-model.md                    # Entidades, invariantes e ciclo do turno (Phase 1)
├── quickstart.md                    # Cenários de validação (Phase 1)
├── contracts/
│   ├── summary-read.md              # Contrato de GET /conversations/:id/summary (US2)
│   └── summarize-event.md           # Contrato do evento "summarize" (US3)
├── checklists/requirements.md       # Checklist da spec (já existente)
└── tasks.md                         # Phase 2 (/speckit.tasks)
```

### Source Code (repository root)

```text
src/
├── agents/
│   ├── history.ts                   # ALTERADO: composePrompt recebe summary opcional
│   └── errors.ts                    # ALTERADO: SummarizationFailedError
├── services/
│   ├── summarization-service.ts     # NOVO: prompt, watermark, geração, sanitização e evento
├── store/
│   ├── sqlite-conversation-store.ts # ALTERADO: initTables() cria conversation_summaries
├── http/
│   ├── server.ts                    # ALTERADO: rota GET /conversations/:conversationId/summary + dependências
│   └── summary-controller.ts        # NOVO: controller para GET /conversations/:conversationId/summary
├── tests/
│   ├── history-summary.test.ts      # NOVO: gerar, mesclar, detectar overflow, falha segura
│   ├── summarize-event.test.ts      # NOVO: emit event, payload, zero-on-empty
│   ├── chat-context-summary.test.ts # NOVO: composePrompt com summary
│   ├── summary-controller.test.ts   # NOVO: endpoint GET, null case, 400
│   └── helpers/
│       └── conversation-store.ts    # ALTERADO: getConversationTotalMessages(), getLastSummary()
└── types/
    └── summarize-events.ts          # NOVO: interface SummarizeEvent

data/
└── opspilot.db                       # CONTINUADA: conversation_summaries será criada aqui
```

**Structure Decision**: Projeto único existente. A lógica de sumarização fica isolada em `src/services/summarization-service.ts`, que lê de `conversation-store`, chama o LLM via opções injetadas, e escreve em `sqlite-conversation-store`. O endpoint aditivo herda o padrão dos controllers existentes (`memory-controller.ts`). Nenhum arquivo em arena, bench, MCP, CLIs ou módulos de learning/memória é alterado.

## Design Decisions

1. **Síncrono vs. assíncrono**: Sumarização é síncrona durante `runChat` (antes do modelo principal), garantindo que o próximo turno já tenha o resumo disponível. Falha → continue sem resumo.
2. **Detecção de overflow**: `displacedThrough = totalMessages - HISTORY_WINDOW`; o watermark persistido `throughSequence` define o ponto já resumido. Gera somente quando `displacedThrough - throughSequence >= 8`.
3. **Single-pass LLM**: O `SUMMARIZER_PROMPT` fornecido pelo usuário condensa mensagens deslocadas e incorpora o resumo anterior em uma única chamada, com limite de ~150 tokens.
4. **DDL idempotente**: `CREATE TABLE IF NOT EXISTS conversation_summaries` na inicialização; atualização preparada da linha por conversa, incluindo watermark. Nada modifica `conversations`.
5. **Injeção via `composePrompt`**: Estender função existente para prefixo `[Resumo da conversa anterior]`; mantém pureza e centralização.
6. **Evento mínimo em stdout JSON + callback**: Sem tabela obrigatória no MVP; consumidor externo pode pipear stdout ou injetar callback em teste.
7. **HISTORY_WINDOW = 8**: Alterar constante global de 12→8 e ajustar asserts antigos. Janela única para exibição e pruning.
8. **Testes fake e determinísticos**: `ScriptedChatModel`, `FakeConversationStore` e callback de evento permitem validar sem modelo real ou rede.

## Implementation Order

1. Criar tabela `conversation_summaries` com watermark `through_sequence` via DDL idempotente em `sqlite-conversation-store.ts`.
2. Criar funções do serviço em `src/services/summarization-service.ts`: detecção por watermark, geração single-pass, limpeza/limite de saída e persistência.
3. Adicionar `SummarizeEvent` interface e função `emitSummarize()` com saída JSON no stdout + callback injectável.
4. Criar `SummarizationFailedError` em `errors.ts` e garantir tratamento graceful nos chamadores.
5. Estender `composePrompt` para receber `summary?: string`.
6. Adaptar `runChat` para detectar overflow, chamar service, injetar summary e capturar eventos.
7. Criar `summary-controller.ts`, registrar rota `GET /conversations/:conversationId/summary` em `server.ts`.
8. Atualizar `FakeConversationStore` com métodos auxiliares (`getConversationTotalMessages`, `getLastSummary`).
9. Criar testes: unitários de service, integração de contexto, endpoint HTTP, eventos, concorrência.
10. Corrigir asserts antigos (`conversation-store.test.ts` HISTOR_WINDOW, outros).
11. Rodar `npm run typecheck` e `npm test`; corrigir regressões.

## Complexity Tracking

> Sem violações da constituição que precisem de justificativa.

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| HISTORY_WINDOW 12→8 | Spec define explicitamente 8 mensagens ativas | Manter 12 quebraria o contrato e adiaria o pruning |
| Nova tabela `conversation_summaries` | FR-005 exige persistência; uma linha por conversa é mais performática que JSON embutido | Inserir JSON em `conversations.summary` violaria Assumption ("nunca modificar rows conversations") |
| Evento stdout JSON Lines | US3 requer canal externo sem exigir retenção permanente | Uma tabela de eventos adicionaria DDL e retenção não especificadas |

## Phase Status

- [x] Phase 0 — Research (`research.md`)
- [x] Phase 1 — Data model, contracts e quickstart
- [x] Phase 2 — Tasks (`tasks.md`)
- [x] Phase 3 — Implement
