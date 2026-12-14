# Implementation Plan: Conversa Persistente com Histórico

**Branch**: `007-persistent-conversation` | **Date**: 2026-12-08 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/007-persistent-conversation/spec.md`

## Summary

Adicionar memória de conversa ao `POST /chat`. Um novo `ConversationStore` (`create`, `append`, `lastMessages`) é implementado sobre o mesmo SQLite local do `SqliteOpsStore`, com as tabelas idempotentes `conversations` e `messages`. O endpoint passa a aceitar `conversationId` opcional e devolvê-lo na resposta; quando omitido, uma conversa nova é criada. Antes de executar a estratégia, o serviço de chat carrega as 12 mensagens mais recentes, compõe um bloco de histórico por uma função pura e injeta no objetivo atual. A métrica `historyMessages` informa quantas mensagens foram usadas, sem duplicação pela reflexão. A gravação do par usuário/assistente é atômica e só ocorre após execução bem-sucedida. Testes usam `":memory:"` e uma implementação fake determinística.

## Technical Context

**Language/Version**: Node.js 24 LTS, TypeScript ESM com `strict: true`

**Primary Dependencies**: `node:sqlite` (`DatabaseSync`, built-in), `zod` 3.25, `express` 4.21, `node:test` via `tsx`, `@langchain/*` existentes. Nenhuma dependência npm nova.

**Storage**: SQLite local via `node:sqlite`, no mesmo banco e caminho do `SqliteOpsStore` (`OPSPILOT_DB`, default `./data/opspilot.db`, `":memory:"` nos testes). Novas tabelas: `conversations` e `messages`.

**Testing**: `node:test` com `SqliteConversationStore(":memory:")`, conexão `DatabaseSync` injetada para violações de `CHECK`/FK, diretório temporário para persistência entre instâncias, e `FakeConversationStore` determinístico nos testes HTTP do chat.

**Target Platform**: Serviço Node.js em Linux; processo único, banco local no mesmo host.

**Project Type**: Projeto único, web service (API HTTP) e CLIs (`arena`, `bench`, `seed`) sobre a biblioteca de agentes existente.

**Performance Goals**: Leitura local síncrona das 12 mensagens mais recentes em sub-milissegundo para o volume do plantão; append transacional com custo O(1) no tamanho da conversa. Sem meta de throughput nesta iteração.

**Constraints**: DDL idempotente; toda query com prepared statement; zero SQL concatenado; `CHECK` no papel (`user | assistant`) e conteúdo não vazio; FK de mensagem para conversa; append atômico; histórico limitado a 12; `historyMessages` contado uma única vez; resposta `200` com exatamente `answer`, `trace`, `metrics` e `conversationId`; nenhum segredo no banco ou nas mensagens de erro.

**Scale/Scope**: Conversas pequenas e locais; janela fixa de 12 mensagens por turno; um `ConversationStore` persistente e um fake restrito a testes. Sem listagem, expiração, autenticação ou migração de conversas antigas nesta iteração.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Princípio | Status | Evidência |
|-----------|--------|-----------|
| Camadas explícitas | PASS | `ConversationStore` fica em `src/store`; `chat-service` orquestra; controller traduz HTTP; composição pura em `src/agents/history.ts`. IO não vaza para o domínio. |
| Validações na fronteira | PASS | `conversationId` é validado e normalizado no schema zod; o store recebe tipos de domínio já validados. |
| Erros são domínios | PASS | `ConversationNotFoundError` (`CONVERSATION_NOT_FOUND`) e `InvalidHistoryLimitError` são classes de domínio; falhas de SQLite viram `PersistenceError`; a borda traduz em status. |
| Teste é parte da tarefa | PASS | Cada FR tem cenário em `src/tests/**`: store `":memory:"`, composição pura, chat HTTP com fake, janela de 12, métrica e falhas. |
| Segurança por padrão | PASS | Nenhum segredo novo; SQL parametrizado; erros de `500` não expõem detalhes internos; conteúdo só é gravado após validação. |
| Spec antes de código | PASS | `spec.md` aprovada e este plano antecedem a implementação. |
| Pequeno e reversível | PASS | Mudanças concentradas em store, chat-service, schemas/controller e testes; estratégias e tools existentes permanecem. |
| Funções puras | PASS | `composeHistory` é pura; mapeadores `rowToConversation`/`rowToMessage` são puros; IO fica encapsulado no store. |
| Persistência local em SQLite | PASS | `node:sqlite` com `DatabaseSync`, DDL idempotente, prepared statements, `CHECK`, FK e `":memory:"` nos testes. |

Nenhuma violação; `Complexity Tracking` fica vazio.

### Re-check pós-design (Phase 1)

Após gerar `research.md`, `data-model.md`, `contracts/` e `quickstart.md`, os gates foram reavaliados:

| Gate | Resultado | Observação |
|------|-----------|------------|
| Camadas explícitas | PASS | `ConversationStore` é a fronteira de persistência; `chat-service` depende da interface, não de `node:sqlite`. |
| Validações na fronteira | PASS | `conversationId` documentado no contrato HTTP; papel e conteúdo validados também no banco. |
| Erros são domínios | PASS | `CONVERSATION_NOT_FOUND` mapeado para `404`; `PERSISTENCE_ERROR` vira `500` sem vazamento. |
| Teste é parte da tarefa | PASS | Quickstart cobre store `":memory:"`, persistência em arquivo, janela de 12 e métrica. |
| Segurança por padrão | PASS | Contrato SQL proíbe concatenação; append transacional evita turno parcial. |
| Spec antes de código | PASS | Cada FR/SC tem artefato de design correspondente. |
| Pequeno e reversível | PASS | Resposta do chat ganha um campo e uma métrica; contrato anterior é preservado no restante. |
| Funções puras | PASS | Formato do histórico e contagem de mensagens são testáveis sem banco. |
| Persistência local em SQLite | PASS | DDL, constraints e prepared statements documentados em `contracts/sqlite-conversations-schema.md`. |

Sem violações. O design está pronto para `/speckit.tasks`.

## Phase Status

| Fase | Artefato | Status |
|------|----------|--------|
| 0 — Research | `research.md` | Completo; nenhum `NEEDS CLARIFICATION` |
| 1 — Design & Contracts | `data-model.md`, `contracts/conversation-store.md`, `contracts/sqlite-conversations-schema.md`, `contracts/http-chat.md`, `contracts/prompt-composition.md`, `quickstart.md` | Completo |
| 2 — Tasks | `tasks.md` | Pendente (`/speckit.tasks`) |

## Project Structure

### Documentation (this feature)

```text
specs/007-persistent-conversation/
├── plan.md                                    # Este arquivo
├── research.md                                # Phase 0
├── data-model.md                              # Phase 1
├── quickstart.md                              # Phase 1
├── contracts/
│   ├── conversation-store.md                  # Contrato do store
│   ├── sqlite-conversations-schema.md         # DDL, constraints e transações
│   ├── http-chat.md                           # Contrato atualizado do endpoint
│   └── prompt-composition.md                  # Composição pura e métrica
├── checklists/
│   └── requirements.md                        # Gerado pelo /speckit.specify
└── tasks.md                                   # Phase 2 (/speckit.tasks)
```

### Source Code (repository root)

```text
src/
├── agents/
│   ├── errors.ts                    # ALTERADO: ConversationNotFoundError, InvalidHistoryLimitError
│   └── history.ts                   # NOVO: composeHistory puro
├── http/
│   ├── chat-controller.ts           # ALTERADO: injeta ConversationStore; 404 CONVERSATION_NOT_FOUND
│   ├── schemas.ts                   # ALTERADO: conversationId opcional
│   └── server.ts                    # ALTERADO: AppDependencies + composição do store
├── services/
│   └── chat-service.ts              # ALTERADO: ChatMetrics, resolve conversa, compõe histórico, grava turno
├── store/
│   ├── conversation-store.ts        # NOVO: tipos, interface e HISTORY_WINDOW
│   ├── sqlite-conversation-store.ts # NOVO: implementação DatabaseSync
│   └── sqlite-runtime.ts            # ALTERADO: factory createSqliteConversationStore
└── tests/
    ├── conversation-store.test.ts   # NOVO: create/append/lastMessages, janela, isolamento, CHECK/FK
    ├── history.test.ts              # NOVO: composição pura, ordem e identidade sem histórico
    ├── chat-conversation.test.ts    # NOVO: HTTP com fake, conversationId e isolamento (US1)
    ├── chat-history.test.ts         # NOVO: janela 12, ordem e historyMessages (US2)
    ├── chat-errors.test.ts          # NOVO: 404/400, falha/timeout sem append (US3)
    ├── helpers/conversation-store.ts# NOVO: FakeConversationStore determinístico
    ├── helpers/http-chat.ts         # ALTERADO: helper de app com conversation store
    └── http-chat.test.ts            # ALTERADO: resposta com conversationId e historyMessages
```

**Structure Decision**: projeto único já existente. A persistência de conversa fica em `src/store`, ao lado de `OpsStore`, usando o mesmo SQLite. `chat-service` é o ponto de orquestração entre HTTP, store e estratégia. A composição do histórico é uma função pura em `src/agents/history.ts`, sem IO. `server.ts` monta o runtime com os dois stores.

## Design Decisions

1. **Interface mínima de três operações**: `ConversationStore` expõe `create()`, `append(conversationId, messages)` e `lastMessages(conversationId, limit = 12)`. A existência da conversa é verificada por `lastMessages`/`append`, que lançam `ConversationNotFoundError` quando o identificador não existe e devolvem lista vazia quando a conversa existe sem mensagens.
2. **Append atômico com sequência por conversa**: `append` abre `BEGIN IMMEDIATE`, confere a conversa, obtém `MAX(sequence)+1`, insere cada mensagem com prepared statement e atualiza `conversations.updated_at`; qualquer falha faz `ROLLBACK`. `UNIQUE(conversation_id, sequence)` protege a ordenação.
3. **Janela de 12 e ordem cronológica**: a constante `HISTORY_WINDOW = 12` vive no contrato `src/store/conversation-store.ts`, evitando que o store dependa de `src/agents`. `lastMessages` consulta as N mais recentes por `sequence DESC` e o mapeador puro devolve em ordem crescente, pronta para o prompt.
4. **Composição pura antes da estratégia**: `composeHistory(messages, objective)` devolve o objetivo inalterado sem histórico; com histórico, produz um bloco `[Histórico recente da conversa]` com `Usuário:`/`Assistente:` antes de `[Pedido atual]`. As mensagens e o objetivo não são mutados.
5. **Conversa nova é criada no início da requisição**: sem `conversationId`, `chat-service` chama `create()` antes de executar a estratégia. Se a execução falhar, a conversa pode ficar vazia, mas nunca com turno parcial; o cliente recebe erro sem `conversationId`.
6. **Identificador desconhecido é erro, não criação silenciosa**: `conversationId` informado e inexistente resulta em `404 CONVERSATION_NOT_FOUND` antes de qualquer execução de estratégia, evitando mascarar erros de cliente.
7. **Gravação somente após sucesso**: a mensagem do usuário e a resposta do assistente são gravadas juntas, após a estratégia concluir. Timeout, exceção da estratégia ou falha de gravação não deixam turno parcial legível.
8. **`historyMessages` em `ChatMetrics`, não em `RunMetrics`**: `ChatMetrics extends RunMetrics` e adiciona `historyMessages: number`; as estratégias continuam devolvendo apenas `llmCalls`/`latencyMs`. `chat-service` compõe `metrics: { ...result.metrics, historyMessages: history.length }` uma única vez (0..12), garantindo contagem sem duplicação pela reflexão e sem alterar os testes existentes de estratégias.
9. **Resposta do chat evolui de forma explícita**: `200` passa a conter exatamente `answer`, `trace`, `metrics` e `conversationId`; `metrics` contém `llmCalls`, `latencyMs` e `historyMessages`. Testes antigos que comparam chaves são ajustados.
10. **Injeção de dependência na borda**: `AppDependencies` e `ChatControllerDependencies` recebem `conversationStore`. `createApp` não cria store; `startServer` monta o runtime. Testes passam fake ou SQLite `":memory:"`.
11. **Mesmo banco do `SqliteOpsStore`**: `createSqliteConversationStore(env)` reutiliza `resolveSqlitePath`, `OPSPILOT_DB` e `":memory:"`. O DDL de conversas é idempotente e convive com as tabelas operacionais existentes. Em produção, cada store pode ter sua própria conexão `DatabaseSync` para o mesmo arquivo; nos testes, a conexão pode ser injetada.
12. **Legado preservado**: nenhuma mudança em `OpsStore`, ferramentas, `RunMetrics`, estratégias, reflexão, arena ou bench. `ChatMetrics` é uma extensão local da borda de chat; o histórico é ortogonal ao raciocínio.

## Complexity Tracking

> Nenhuma violação constitucional a justificar.
