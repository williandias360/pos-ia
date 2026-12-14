# Research: API HTTP de Memórias

**Feature**: `010-memories-http-api` | **Date**: 2026-12-11

Nenhum `NEEDS CLARIFICATION` permaneceu: a spec fixou métodos, caminhos, códigos de status, limites, ordem e semântica de isolamento. As decisões abaixo registram como implementar dentro dos padrões já existentes no OpsPilot.

---

## Decision 1 — Rotas dedicadas no `createApp`

**Decision**: Registrar `app.post("/memories")`, `app.get("/memories")` e `app.delete("/memories/:memoryId?")` diretamente no `createApp`, antes do middleware global de erro, com handlers de `createMemoryController`. O parâmetro opcional faz `DELETE /memories` e `DELETE /memories/` chegarem ao controller, que responde `400` por `memoryId` ausente.

**Rationale**: O projeto usa `express` com rotas registradas explicitamente em `src/http/server.ts` (hoje só `POST /chat`). Um router separado adicionaria indireção sem ganho; as três rotas compartilham as mesmas dependências (`MemoryStore`) e o mesmo controller.

**Alternatives considered**:
- `express.Router()` em arquivo próprio: rejeitado por ser o único router do projeto e fragmentar a composição.
- Rotas dentro do controller de chat: rejeitado por misturar domínios e arriscar mudança de contrato do chat.

---

## Decision 2 — Validação de fronteira com zod em `memory-schemas.ts`

**Decision**: Criar schemas dedicados:

- `createMemoryRequestSchema`: `{ userId, fact }`, ambos `trim`, `userId` 1..200, `fact` 1..500 e sem `\n`/`\r`.
- `listMemoriesQuerySchema`: `userId` obrigatório e `limit` opcional com `z.coerce.number().int().min(1).max(200).default(50)`.
- `deleteMemoryQuerySchema`: `userId` obrigatório.
- `memoryIdParamSchema`: `memoryId` com `trim`, 1..200.

**Rationale**: A constituição exige validação na fronteira com zod. Reutilizar `MAX_USER_ID_LENGTH` e `MAX_LEARNED_FACT_LENGTH` mantém os limites idênticos aos do chat e do aprendizado. `z.coerce` é necessário porque valores de query chegam como string.

**Alternatives considered**:
- Validar no controller manualmente: rejeitado por duplicar regras e divergir do chat.
- Reutilizar `chatRequestSchema`: rejeitado porque o chat aceita `message`, `strategy`, `reflect` e `conversationId`, que não pertencem à API.

**Detalhe**: `z.coerce.number()` sobre valores ausentes é evitado pelo `optional()` antes do `default`. Valores não numéricos, fracionários, zero, negativos ou acima de 200 falham com `400`.

---

## Decision 3 — Serviço como orquestração

**Decision**: Adicionar `src/services/memory-service.ts` com `createMemoryService({ memoryStore })` expondo `create`, `list` e `remove`.

**Rationale**: Mantém o fluxo `http → controller → service → model`. O controller traduz HTTP; o serviço aplica os guards de fato e chama o store. Isso permite testar normalização, segredo, dedup e 404 sem subir servidor.

**Alternatives considered**:
- Controller chamando o store: rejeitado por violar a separação de camadas.
- Lógica no `MemoryStore`: rejeitado porque o store é IO e não deve conhecer a barreira de segredos nem a política de duplicidade.

---

## Decision 4 — Reutilizar os guards da feature 009

**Decision**: Em `create`, chamar `normalizeLearnedFact(fact)` e depois `containsSecret(fact)`.

**Rationale**: A API manual não pode ser um bypass para gravar segredos. `normalizeLearnedFact` já garante uma linha, limite de 500 e trim; `containsSecret` cobre senha, token, chave, credencial, cookie, JWT, connection string e tokens de alta entropia. O texto persistido é o trimado retornado pela normalização.

**Alternatives considered**:
- Duplicar as regras na API: rejeitado por risco de divergência.
- Confiar apenas no zod: rejeitado porque o zod só vê formato, não conteúdo sensível.

**Ordem**: formato inválido (vazio, multilinha, >500) falha no zod → `400`. Conteúdo sensível em formato válido falha no serviço → `422`.

---

## Decision 5 — Deduplicação delegada ao `MemoryStore.remember`

**Decision**: `create` chama `memoryStore.remember(userId, normalizedFact)` e devolve o `RememberResult` existente (`created`, `memory`).

**Rationale**: O store já deduplica por similaridade estritamente maior que 0,92, gera embedding e preserva o fato original. Reimplementar a dedup na API geraria duas fontes de verdade. `created: true` → `201`; `created: false` → `200` com a memória existente.

**Alternatives considered**:
- Dedup textual exata na API: rejeitado porque o comportamento existente é semântico e já testado.
- Sempre `201`: rejeitado pela spec e por mascarar duplicatas.

---

## Decision 6 — Listagem com contrato explícito no store

**Decision**: Adicionar `list(userId, limit): Promise<Memory[]>` ao `MemoryStore`, com `DEFAULT_MEMORY_LIST_LIMIT = 50` e `MAX_MEMORY_LIST_LIMIT = 200`.

**Rationale**: A listagem é textual, determinística e não usa busca semântica. Um método dedicado evita carregar embeddings ou reutilizar `recall` (que filtra por score e reordena). O fake de teste também implementa `list`, mantendo o contrato.

**Alternatives considered**:
- Usar `recall(userId, "")`: rejeitado porque `recall` exige query não vazia, aplica score mínimo e limite 3.
- Filtrar em memória após `recall`: rejeitado por não garantir ordem nem cobrir memórias abaixo do score.

**SQL**:

```sql
SELECT id, user_id, fact, created_at
FROM memories
WHERE user_id = ?
ORDER BY created_at DESC, id ASC
LIMIT ?;
```

Prepared statement, sem BLOB de embedding e sem DDL nova.

---

## Decision 7 — Remoção por identificador com 404 indistinguível

**Decision**: `remove(userId, memoryId)` chama `memoryStore.forget(userId, memoryId)`. `false` vira `MemoryNotFoundError`, respondido com `404 MEMORY_NOT_FOUND` tanto para id inexistente quanto para id de outro usuário.

**Rationale**: `forget` já faz `DELETE ... WHERE id = ? AND user_id = ?`, garantindo isolamento atômico. Não revelar a existência de memória alheia é requisito de privacidade (FR-031).

**Alternatives considered**:
- Consultar a memória antes para diferenciar 404/403: rejeitado por vazar existência e adicionar corrida.
- Remover por fato nesta API: rejeitado; esquecimento por texto continua exclusivo do chat.

---

## Decision 8 — Envelope de erro compartilhado em `error-payloads.ts`

**Decision**: Extrair `invalidBodyPayload`, `internalErrorPayload` e os tipos de payload para `src/http/error-payloads.ts`. `chat-controller.ts` passa a importar e **re-exportar** essas funções para preservar imports existentes. O controller de memória adiciona `memoryNotFoundPayload` e `sensitiveFactPayload`.

**Rationale**: Evita que a API de memória dependa do controller de chat e mantém um único envelope `{ code, message, issues? }`. Re-exportar evita quebra de contrato interno e de testes.

**Alternatives considered**:
- Importar de `chat-controller`: rejeitado por acoplamento reverso entre features.
- Criar um envelope diferente: rejeitado pela spec (FR-002).

---

## Decision 9 — Mapeamento de status e precedência

**Decision**:

| Situação | Status | Código |
|----------|--------|--------|
| Corpo/query/param inválido | `400` | `INVALID_BODY` com `issues` |
| `fact` normalizado vazio | `400` | `INVALID_MEMORY_INPUT` |
| `fact` com segredo | `422` | `SENSITIVE_MEMORY_FACT` |
| `memoryId` inexistente ou de outro usuário | `404` | `MEMORY_NOT_FOUND` |
| Falha do store ou inesperada | `500` | `INTERNAL_ERROR` |

**Rationale**: Repete a precedência do chat (validação antes de IO) e garante que nenhuma falha previsível vire rejeição não tratada.

**Alternatives considered**:
- `400` para segredo: rejeitado; `422` comunica conteúdo recusado sem confundir com formato.
- `403` para memória de outro usuário: rejeitado por revelar existência.

---

## Decision 10 — Privacidade e logs

**Decision**: Nenhuma camada nova registra `fact`, `userId`, `memoryId`, SQL ou segredo. As mensagens de erro são genéricas e não ecoam o conteúdo enviado.

**Rationale**: Constituição princípio 5 e FR-041. O único dado que a resposta de sucesso devolve é a própria memória, pois o cliente já conhece o `userId`.

**Alternatives considered**:
- Logar `userId` para auditoria: rejeitado nesta iteração; não há requisito de auditoria e o dado é identificador de usuário.

---

## Decision 11 — Sem migração e sem alterações colaterais

**Decision**: Reutilizar a tabela `memories` e o store existentes. Nenhuma DDL, índice ou coluna nova. Não alterar `src/arena.ts`, `src/bench.ts`, CLIs, `src/mcp/` nem o contrato `200` do chat.

**Rationale**: `ORDER BY created_at DESC, id ASC` e `WHERE user_id = ?` usam colunas já existentes e o índice `idx_memories_user_created`. A feature é aditiva e reversível.

**Alternatives considered**:
- Adicionar coluna `source` (manual/aprendido): rejeitado; a spec trata as duas origens como iguais e não há requisito de distinção.
- Paginação por `offset`: rejeitada nesta iteração.

---

## Decision 12 — Composição de runtime única

**Decision**: `startServer` continua criando um único `memoryStore` e o injeta no chat, no aprendizado e nas novas rotas. `createApp` recebe o `MemoryStore` já existente; nenhuma conexão ou cache duplicado.

**Rationale**: Consistência entre o que a API grava e o que o recall do chat lê, sem conexões extras. Testes usam `FakeMemoryStore` ou `SqliteMemoryStore(":memory:")`.

**Alternatives considered**:
- Criar um store separado para a API: rejeitado por duplicar conexão e quebrar consistência.

---

## Decision 13 — Estratégia de testes offline

**Decision**:

- `src/tests/memory-schemas.test.ts`: limites, trim, multilinha, `limit` e query.
- `src/tests/memory-service.test.ts`: normalização, segredo, dedup e 404.
- `src/tests/memory-list.test.ts`: `list` no SQLite `":memory:"` e no fake, ordem e limite.
- `src/tests/memory-api-create.test.ts` (US1), `memory-api-list.test.ts` (US2), `memory-api-delete.test.ts` (US3): servidor HTTP real em porta efêmera.
- `src/tests/memory-api-errors.test.ts`: JSON inválido, payload grande, falhas do store e envelope.
- `src/tests/helpers/http-memories.ts`: cliente `POST`/`GET`/`DELETE` e ciclo de servidor.

**Rationale**: Cobre cada user story de forma independente, mantém a suíte determinística e não baixa modelo nem acessa rede. `FakeEmbeddingProvider` e `":memory:"` são o padrão das features 008/009.

**Alternatives considered**:
- Testar apenas via HTTP: rejeitado por dificultar isolar guards do serviço.
- Usar o modelo real de embeddings: rejeitado por exigir rede/cache e tornar a suíte lenta e não determinística.
