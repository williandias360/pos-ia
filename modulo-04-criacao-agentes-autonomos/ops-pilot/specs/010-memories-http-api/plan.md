# Implementation Plan: API HTTP de Memórias

**Branch**: `010-memories-http-api` | **Date**: 2026-12-11 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/010-memories-http-api/spec.md`

## Summary

Adicionar uma API HTTP manual para gerenciar memórias por `userId`, complementando o aprendizado automático da feature 009. Três rotas são expostas: `POST /memories` cria um fato reutilizando `MemoryStore.remember`, `GET /memories` lista os fatos do usuário com ordem determinística e limite, e `DELETE /memories/:memoryId` remove pelo identificador usando `MemoryStore.forget`. A criação passa pelas mesmas barreiras da feature 009 (`normalizeLearnedFact` e `containsSecret`), então a API não vira um bypass para gravar segredos. O store ganha apenas `list`; não há migração de schema. Validação fica na borda com zod, a orquestração em um novo `memory-service`, e erros de domínio são traduzidos em `400`, `404`, `422` ou `500` sem expor fatos, `userId` ou detalhes internos.

## Technical Context

**Language/Version**: TypeScript ESM com `strict: true`, Node.js 24 LTS

**Primary Dependencies**: `express` `^4.21.0`, `zod` `^3.25.76`, `node:sqlite` (`DatabaseSync`), módulos existentes `src/memory/`, `src/learning/fact.ts` e `src/learning/secrets.ts`; nenhuma dependência nova

**Storage**: SQLite local existente via `node:sqlite`; reutiliza a tabela `memories` (`id`, `user_id`, `fact`, `embedding`, `created_at`) da feature 008; nenhuma migração de schema, apenas a consulta de listagem por usuário

**Testing**: `node:test` via `tsx`, com `FakeMemoryStore` estendido, `SqliteMemoryStore` em `":memory:"`, embeddings fake determinísticos e servidor HTTP real em porta efêmera; nenhum teste baixa modelo ou acessa a rede

**Target Platform**: Servidor Linux com Node.js 24; CLI existente (`dev`, `arena`, `bench`)

**Project Type**: Projeto único (serviço web + CLI) em `src/`

**Performance Goals**: Listagem limitada a 50 itens por padrão e 200 no máximo, com uma query preparada por usuário; criação e remoção reaproveitam operações já existentes, sem busca vetorial na API

**Constraints**: Sem autenticação; `userId` é confiado ao chamador como nas features 008/009; sem alteração do contrato do chat; sem métricas novas; segredos recusados com `422`; sem migração; `npm run typecheck` e `npm test` sempre verdes

**Scale/Scope**: Conjunto de memórias por usuário assumido pequeno (centenas de fatos); sem paginação por `offset`, TTL, edição, remoção em massa ou rate limiting nesta iteração

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Princípio | Avaliação | Evidência no plano |
|-----------|-----------|--------------------|
| 1. Camadas explícitas (http/cli → controller → service → model) | PASS | `memory-schemas` valida a borda; `memory-controller` traduz HTTP; `memory-service` aplica guards e orquestra; `MemoryStore` faz IO |
| 2. Validações na fronteira com `zod` | PASS | Schemas de corpo, query e parâmetro com trim, limites, `limit` inteiro e `1..200`; `userId` 1..200 e `fact` 1..500 em uma linha |
| 3. Erros são domínio | PASS | `SensitiveMemoryError`, `MemoryNotFoundError` e `InvalidMemoryError` são classes tipadas; a borda traduz para `422`, `404`, `400` e `500` genérico |
| 4. Teste é parte da tarefa | PASS | Testes de schemas, serviço, store SQLite, fake, controller e integração HTTP por rota; typecheck/test gates |
| 5. Segurança por padrão | PASS | Reutiliza `containsSecret` antes de gravar; erros e logs não ecoam fato, `userId` ou SQL; remoção cruzada responde `404` |
| 6. Spec antes de código | PASS | Spec `010-memories-http-api` validada (16/16 itens) antes deste plano |
| 7. Pequeno e reversível | PASS | Fases atômicas: contrato/store → serviço → schemas/controller → rotas → testes |
| 8. Funções puras | PASS | Normalização de fato, detecção de segredo e montagem de payloads são puras; IO fica no store e a orquestração no serviço |
| 9. Persistência SQLite local | PASS | `node:sqlite`, prepared statement para listagem, `CHECK` existente, nenhuma DDL nova e testes em `":memory:"` |

**Pós-design (Phase 1)**: Reavaliado após `research.md`, `data-model.md`, `contracts/` e `quickstart.md`; todos os nove princípios continuam PASS. Nenhuma entrada em Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/010-memories-http-api/
├── plan.md                          # Este arquivo
├── research.md                      # Decisões técnicas (Phase 0)
├── data-model.md                    # Entidades, validações e SQL (Phase 1)
├── quickstart.md                    # Cenários de validação (Phase 1)
├── contracts/
│   ├── http-memories.md             # Rotas, payloads e status
│   ├── memory-service.md            # Guards, dedup e erros de domínio
│   └── memory-store-list.md         # Contrato de listagem e SQL
├── checklists/requirements.md       # Checklist da spec (já existente)
└── tasks.md                         # Phase 2 (/speckit.tasks)
```

### Source Code (repository root)

```text
src/
├── http/
│   ├── error-payloads.ts            # NOVO: envelope e payloads genéricos compartilhados
│   ├── memory-schemas.ts            # NOVO: schemas zod de corpo, query e parâmetro
│   ├── memory-controller.ts         # NOVO: handlers POST/GET/DELETE com tradução de erros
│   ├── chat-controller.ts           # ALTERADO: reutiliza payloads genéricos
│   └── server.ts                    # ALTERADO: registra as três rotas e injeta o serviço
├── services/
│   └── memory-service.ts            # NOVO: create/list/remove + guards de fato
├── memory/
│   ├── memory-store.ts              # ALTERADO: list, limites e resultado de listagem
│   ├── sqlite-memory-store.ts       # ALTERADO: list com prepared statement e ordem
│   └── errors.ts                    # ALTERADO: SensitiveMemoryError e MemoryNotFoundError
└── tests/
    ├── memory-api-create.test.ts    # NOVO: POST, dedup, segredo e validação (US1)
    ├── memory-api-list.test.ts      # NOVO: GET, escopo, ordem e limite (US2)
    ├── memory-api-delete.test.ts    # NOVO: DELETE, isolamento e 404 (US3)
    ├── memory-api-errors.test.ts    # NOVO: envelope, JSON inválido e falhas do store
    ├── memory-service.test.ts       # NOVO: normalização, segredo, dedup e erros
    ├── memory-list.test.ts          # NOVO: list no SQLite `":memory:"` e no fake
    └── helpers/
        ├── memory-store.ts          # ALTERADO: list, listCalls, falhas e ordenação
        └── http-memories.ts         # NOVO: helpers de POST/GET/DELETE e servidor
```

**Structure Decision**: Projeto único existente. A feature segue o mesmo desenho do chat: schemas zod e controller em `src/http/`, orquestração em `src/services/`, contrato e SQLite em `src/memory/`. A extração de `error-payloads.ts` evita que o controller de memória dependa do controller de chat e mantém o envelope de erro consistente. Nenhuma alteração é feita em arena, bench, CLIs ou MCP.

## Design Decisions

1. **Rotas dedicadas registradas no `server.ts`**: `app.post("/memories")`, `app.get("/memories")` e `app.delete("/memories/:memoryId?")`, todas com handlers de `createMemoryController`. O parâmetro opcional permite responder `400` quando `memoryId` está ausente, em vez de cair no `404` padrão do Express. Não há router separado nem dependência nova; as rotas ficam antes do middleware global de erro.
2. **Schemas próprios em `memory-schemas.ts`**: `createMemoryRequestSchema`, `listMemoriesQuerySchema`, `deleteMemoryQuerySchema` e `memoryIdParamSchema`. `userId` usa `MAX_USER_ID_LENGTH`; `fact` usa `MAX_LEARNED_FACT_LENGTH` e uma `refine` para rejeitar `\n`/`\r`; `limit` usa `z.coerce.number().int().min(1).max(200).default(50)`.
3. **Serviço como camada de orquestração**: `createMemoryService({ memoryStore })` expõe `create`, `list` e `remove`. O controller não chama o store diretamente. Isso mantém a regra MVC e permite testar guards sem HTTP.
4. **Mesmos guards do aprendizado**: `create` chama `normalizeLearnedFact` e `containsSecret` antes de `remember`. Fato normalizado vazio vira `InvalidMemoryError`; segredo vira `SensitiveMemoryError`; o texto persistido é o trimado.
5. **Dedup sem duplicar lógica**: `create` reutiliza `MemoryStore.remember`, incluindo embedding e deduplicação semântica existente. `created: true` responde `201`; `created: false` responde `200` com a memória existente.
6. **Listagem explícita no contrato**: `MemoryStore.list(userId, limit)` retorna `Memory[]` ordenado por `created_at DESC, id ASC`. Constantes `DEFAULT_MEMORY_LIST_LIMIT = 50` e `MAX_MEMORY_LIST_LIMIT = 200` ficam em `memory-store.ts`.
7. **SQL de listagem**: `SELECT id, user_id, fact, created_at FROM memories WHERE user_id = ? ORDER BY created_at DESC, id ASC LIMIT ?` com prepared statement. Nenhum embedding ou score é carregado; a API é textual e determinística.
8. **Remoção sem vazamento de existência**: `remove` chama `forget(userId, memoryId)`; `false` vira `MemoryNotFoundError`. O controller responde `404 MEMORY_NOT_FOUND` tanto para id inexistente quanto para id de outro usuário.
9. **Envelope de erro compartilhado**: novo `error-payloads.ts` com `invalidBodyPayload`, `internalErrorPayload`, `memoryNotFoundPayload` e `sensitiveFactPayload`. O chat passa a importar os payloads genéricos desse módulo, sem mudar códigos ou mensagens públicas.
10. **Mapeamento de status**: falha de zod → `400 INVALID_BODY` com issues; `InvalidMemoryError` → `400`; `SensitiveMemoryError` → `422 SENSITIVE_MEMORY_FACT`; `MemoryNotFoundError` → `404 MEMORY_NOT_FOUND`; qualquer outra falha → `500 INTERNAL_ERROR` genérico.
11. **Privacidade**: nenhuma camada registra o fato, o `userId` ou SQL. A resposta de erro de segredo não ecoa o texto. A listagem devolve o fato apenas para o dono do `userId`, pois é o contrato explícito da API.
12. **Mesmo store do chat**: `createApp` já recebe `memoryStore`; as rotas usam essa instância. `startServer` continua criando um único store e o injeta em chat e memórias, sem conexão ou cache duplicado.
13. **Sem migração**: a tabela `memories` existente é reutilizada. `list` não altera DDL, índices ou linhas; `ORDER BY created_at DESC, id ASC` usa as colunas existentes.
14. **Compatibilidade estrita**: o contrato `200` do chat, o aprendizado automático, `forget_preference`, arena, bench, CLIs e MCP permanecem inalterados. A API manual não agenda aprendizado.
15. **Testes offline**: HTTP real com `FakeMemoryStore`, store SQLite em `":memory:"` com `FakeEmbeddingProvider`, e nenhum download de modelo. O helper `http-memories.ts` centraliza `POST`/`GET`/`DELETE` e o ciclo de servidor.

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
