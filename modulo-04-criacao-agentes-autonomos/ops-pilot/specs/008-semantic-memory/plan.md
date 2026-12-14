# Implementation Plan: Memória Semântica por Usuário

**Branch**: `008-semantic-memory` | **Date**: 2026-12-09 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/008-semantic-memory/spec.md`

## Summary

Adicionar memória semântica por usuário ao OpsPilot. Um novo `MemoryStore` (`remember`, `recall`, `forget`) persiste fatos na tabela SQLite `memories`, com embeddings de 384 dimensões gerados localmente pelo modelo `all-MiniLM-L6-v2` via `@huggingface/transformers` (pooling por média e normalização) e guardados como BLOB. `remember` deduplica fatos do mesmo usuário quando a similaridade é estritamente maior que 0,92; `recall` devolve no máximo 3 fatos com produto escalar maior ou igual a 0,3. O `POST /chat` ganha `userId` opcional e injeta os fatos recuperados no prompt, depois do histórico da conversa e antes do pedido atual. Testes usam embeddings e estratégia fake, `":memory:"` e não baixam modelo.

## Technical Context

**Language/Version**: TypeScript ESM com `strict: true`, Node.js 24 LTS

**Primary Dependencies**: `@huggingface/transformers` `^4.3.2` (modelo `onnx-community/all-MiniLM-L6-v2-ONNX`), `zod`, `express`, `node:sqlite` (`DatabaseSync`), `@langchain/*` existentes

**Storage**: SQLite local via `node:sqlite`, mesmo banco e resolvedor de caminho do `SqliteOpsStore` (`OPSPILOT_DB`, default `./data/opspilot.db`, `":memory:"` aceito); tabela `memories` com embedding BLOB de 384 floats de 32 bits

**Testing**: `node:test` via `tsx`, com provedor de embeddings fake determinístico, `MemoryStore` em `":memory:"`, `FakeMemoryStore` para o chat e estratégia fake; nenhum teste carrega o modelo real ou acessa a rede

**Target Platform**: Servidor Linux com Node.js 24; CLI existente (`dev`, `arena`, `bench`)

**Project Type**: Projeto único (serviço web + CLI) em `src/`

**Performance Goals**: Recall adiciona uma geração de embedding por turno com `userId` e produto escalar em memória sobre os fatos do usuário; modelo carregado uma única vez por processo; sem meta numérica rígida nesta iteração

**Constraints**: Modelo e cache locais (primeira execução pode baixar pesos; testes nunca); BLOB de 1536 bytes; ordenação determinística; sem segredos; deduplicação atômica; `npm run typecheck` e `npm test` sempre verdes

**Scale/Scope**: Conjunto de memórias por usuário assumido pequeno (centenas de fatos); todas as linhas do usuário são carregadas para comparação em JS; sem paginação, expiração ou busca vetorial nativa nesta iteração

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Princípio | Avaliação | Evidência no plano |
|-----------|-----------|--------------------|
| 1. Camadas explícitas (http/cli → controller → service → model) | PASS | `http` valida `userId`; `chat-service` orquestra recall/composição/execução; `memory` concentra contrato, store SQLite e vetores; domínio não faz IO |
| 2. Validações na fronteira com `zod` | PASS | `chatRequestSchema` ganha `userId` opcional, trim, não vazio e limite de tamanho; store valida `userId`, fato e consulta |
| 3. Erros são domínio | PASS | `src/memory/errors.ts` com erros tipados para entrada inválida, integridade e embedding; borda traduz falha de recall em `500` sem detalhes |
| 4. Teste é parte da tarefa | PASS | Testes de vetores, store `":memory:"`, lazy singleton, integração HTTP e isolamento por usuário; typecheck/test gates |
| 5. Segurança por padrão | PASS | Sem segredos; modelo/cache fora do versionamento; memórias isoladas por `userId`; erros não expõem detalhes internos |
| 6. Spec antes de código | PASS | Spec `008-semantic-memory` aprovada e validada antes deste plano |
| 7. Pequeno e reversível | PASS | Fases e tarefas atômicas: contrato → store → embeddings → composição → HTTP → testes |
| 8. Funções puras | PASS | Produto escalar, ranking, deduplicação, serialização BLOB e composição do prompt são funções puras; IO fica no store |
| 9. Persistência SQLite local | PASS | `node:sqlite`, DDL idempotente, prepared statements, `CHECK` de conteúdo e tamanho do BLOB, testes em `":memory:"` |

**Pós-design (Phase 1)**: Reavaliado após `research.md`, `data-model.md`, `contracts/` e `quickstart.md`; todos os nove princípios continuam PASS. A dependência `@huggingface/transformers` é uma escolha explícita do usuário para embeddings locais e não conflita com a stack obrigatória. Nenhuma entrada em Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/008-semantic-memory/
├── plan.md                          # Este arquivo
├── research.md                      # Decisões técnicas (Phase 0)
├── data-model.md                    # Entidades, validações e schema (Phase 1)
├── quickstart.md                    # Cenários de validação (Phase 1)
├── contracts/
│   ├── memory-store.md              # Contrato remember/recall/forget
│   ├── sqlite-memories-schema.md    # DDL, BLOB e transações
│   ├── embeddings.md                # Provedor local e lazy singleton
│   ├── http-chat.md                 # Contrato atualizado do /chat
│   └── prompt-composition.md        # Blocos de histórico, memória e pedido
├── checklists/requirements.md       # Checklist da spec (já existente)
└── tasks.md                         # Phase 2 (/speckit.tasks — não criado aqui)
```

### Source Code (repository root)

```text
src/
├── memory/
│   ├── memory-store.ts              # NOVO: MemoryStore, Memory, resultados, constantes
│   ├── sqlite-memory-store.ts       # NOVO: implementação SQLite + dedup atômica
│   ├── embeddings.ts                # NOVO: EmbeddingProvider + lazy singleton local
│   ├── vector.ts                    # NOVO: dot product, ranking, serialização BLOB
│   ├── errors.ts                    # NOVO: InvalidMemoryError, MemoryIntegrityError, EmbeddingError
│   └── runtime.ts                   # NOVO: createSqliteMemoryStore(env)
├── agents/
│   └── history.ts                   # ALTERADO: composePrompt (histórico + memórias + pedido)
├── http/
│   ├── schemas.ts                   # ALTERADO: userId opcional no chatRequestSchema
│   ├── chat-controller.ts           # ALTERADO: recebe memoryStore e repassa ao serviço
│   └── server.ts                    # ALTERADO: AppDependencies/startServer compõem memória
├── services/
│   └── chat-service.ts              # ALTERADO: recall antes da estratégia + composição
└── tests/
    ├── memory-vector.test.ts        # NOVO: similaridade, ranking, dedup e BLOB puros
    ├── memory-store.test.ts         # NOVO: schema/DDL e insert básico em ":memory:"
    ├── memory-recall.test.ts        # NOVO: top-3, mínimo, ordem e sem palavra em comum (US1)
    ├── memory-remember.test.ts      # NOVO: dedup, limiar e concorrência (US2)
    ├── memory-forget.test.ts        # NOVO: forget, isolamento e persistência (US3)
    ├── memory-failure.test.ts       # NOVO: falha de recall sem execução/append (US3)
    ├── embeddings.test.ts           # NOVO: lazy singleton e normalização com loader fake
    ├── memory-chat.test.ts          # NOVO: injeção no prompt via HTTP (US1)
    ├── http-chat.test.ts            # ALTERADO: injeta FakeMemoryStore
    ├── chat-*.test.ts               # ALTERADOS: injetam FakeMemoryStore no createApp
    └── helpers/
        ├── memory-store.ts          # NOVO: FakeMemoryStore + fake embeddings
        └── http-chat.ts             # ALTERADO se necessário para dependências
```

**Structure Decision**: Projeto único existente. O módulo `src/memory/` segue o padrão de `src/store/` (contrato separado da implementação SQLite) e concentra embeddings, vetores e persistência. `src/agents/history.ts` mantém a composição pura já usada pelo chat.

## Design Decisions

1. **Contrato separado da implementação**: `memory-store.ts` declara `Memory`, `RememberResult`, `RecalledMemory`, `MemoryStore` e constantes (`DEDUP_THRESHOLD = 0.92`, `RECALL_LIMIT = 3`, `RECALL_MIN_SCORE = 0.3`, `EMBEDDING_DIMENSIONS = 384`); `sqlite-memory-store.ts` implementa com `DatabaseSync`. Isso preserva o padrão de `ConversationStore`/`SqliteConversationStore` e permite fake nos testes.
2. **Modelo e biblioteca**: `@huggingface/transformers` `^4.3.2` com `pipeline("feature-extraction", "onnx-community/all-MiniLM-L6-v2-ONNX")` e opções `{ pooling: "mean", normalize: true }`. O modelo oficial da documentação atual garante 384 dimensões e vetores normalizados.
3. **Lazy singleton testável**: `embeddings.ts` expõe `EmbeddingProvider` e `getLocalEmbeddingProvider()`. A biblioteca é importada dinamicamente apenas no primeiro `embed`, o pipeline fica em uma promise em cache e uma rejeição limpa o cache para permitir nova tentativa. Uma fábrica `createLazyEmbeddingProvider(loader)` permite testar carregamento único, normalização e reset sem baixar modelo.
4. **BLOB determinístico**: cada embedding é `Float32Array(384)` serializado em little-endian, 1536 bytes, guardado como BLOB. A leitura valida tamanho e finitude; BLOB corrompido vira `MemoryIntegrityError`, nunca é ignorado.
5. **Similaridade**: `dotProduct` puro sobre vetores normalizados; dedup compara todos os fatos do usuário e usa `> 0.92` estrito; recall filtra `>= 0.3`, ordena por score decrescente e desempata por `createdAt` e `id` crescentes, limitando a 3.
6. **Dedup atômica**: `remember` gera o embedding fora da transação (operação assíncrona) e então abre `BEGIN IMMEDIATE`, lê os embeddings do usuário, decide duplicidade e insere ou devolve o existente, com `COMMIT`/`ROLLBACK`. Chamadas concorrentes serializam na transação e não criam duplicata.
7. **Recall com curto-circuito**: `recall` verifica se o usuário tem alguma memória antes de gerar embedding; sem linhas, devolve `[]` sem carregar o modelo. Isso mantém o chat funcional para usuários novos e evita custo desnecessário.
8. **Esquecimento escopado**: `forget(userId, memoryId)` executa `DELETE ... WHERE id = ? AND user_id = ?` com prepared statement e retorna `changes > 0`; nunca remove fato de outro usuário e não lança para id inexistente.
9. **`userId` opcional no chat**: `chatRequestSchema` adiciona `userId` textual, trim, mínimo 1 e máximo 200. Ausente significa nenhum acesso à memória; vazio/inválido resulta em `400` com issue no campo `userId`.
10. **Composição unificada e pura**: `composePrompt({ history, memories, objective })` em `src/agents/history.ts` gera, na ordem, `[Histórico recente da conversa]`, `[Memórias relevantes do usuário]` (fatos como bullets) e `[Pedido atual]`, omitindo blocos vazios. Sem histórico nem memórias, devolve o objetivo inalterado. `composeHistory` passa a delegar para essa função, preservando o contrato existente.
11. **Recall uma vez por turno**: `runChat` valida a conversa, seleciona a estratégia e então executa `recall(userId, request.message)` antes de rodar a estratégia; compõe o objetivo uma única vez e a reflexão reutiliza o mesmo objetivo, sem recall ou injeção duplicada. Essa ordem preserva a precedência `404` → `422` → falha de memória (`500`).
12. **Falha de memória falha o turno**: erros do store/embedding sobem para o controller e viram `500 INTERNAL_ERROR` sem detalhes; a estratégia não executa e o turno não é gravado. Não há degradação silenciosa.
13. **Contrato HTTP inalterado**: a resposta `200` continua com `answer`, `trace`, `metrics` e `conversationId`; nenhuma métrica nova é adicionada nesta iteração. Requisições sem `userId` mantêm o comportamento atual.
14. **Runtime e cache**: `startServer` injeta `createSqliteMemoryStore()`; o cache default do modelo (`.cache/`) é ignorado pelo git e nunca versionado. Testes constroem o store com embeddings fake e `":memory:"`.
15. **Dependência externa controlada**: `@huggingface/transformers` é adicionado apenas para embeddings locais; o restante da stack permanece. O teste de typecheck garante que os tipos do pacote estão corretos.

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
