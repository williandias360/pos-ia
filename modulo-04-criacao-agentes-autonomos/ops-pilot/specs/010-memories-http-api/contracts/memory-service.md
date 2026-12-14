# Contract: `MemoryService`

**Feature**: `010-memories-http-api` | **Date**: 2026-12-11

Camada de orquestração entre o controller HTTP e o `MemoryStore`. Não conhece HTTP, status code nem `Request`/`Response`.

```ts
export interface MemoryServiceDependencies {
  memoryStore: MemoryStore;
}

export interface MemoryService {
  create(input: CreateMemoryInput): Promise<RememberResult>;
  list(query: ListMemoriesQuery): Promise<Memory[]>;
  remove(query: DeleteMemoryQuery): Promise<void>;
}

export function createMemoryService(
  dependencies: MemoryServiceDependencies,
): MemoryService;
```

## `create(input)`

```ts
async create(input: CreateMemoryInput): Promise<RememberResult>
```

Passos, nesta ordem:

1. `normalizeLearnedFact(input.fact)`; se `undefined`, lançar `InvalidMemoryError` com mensagem genérica.
2. `containsSecret(fact)`; se `true`, lançar `SensitiveMemoryError`.
3. `memoryStore.remember(input.userId, fact)`.
4. Devolver `RememberResult` sem alteração.

| Entrada | Resultado |
|---------|-----------|
| `"  Prefiro alertas por serviço  "` | persiste `"Prefiro alertas por serviço"` |
| `"   "`, `""` | `InvalidMemoryError` |
| `"linha 1\nlinha 2"` | `InvalidMemoryError` |
| 501 caracteres | `InvalidMemoryError` |
| `"Minha senha é hunter2"` | `SensitiveMemoryError` |
| fato já existente | `{ memory, created: false }` |
| falha do store | propaga o erro original para o controller traduzir em `500` |

- O serviço **não** valida `userId`; isso é responsabilidade do schema de fronteira.
- O serviço **não** gera `id`/`createdAt`; isso é do store.
- O serviço não faz log do fato, do `userId` ou do segredo.

## `list(query)`

```ts
async list(query: ListMemoriesQuery): Promise<Memory[]>
```

- Chama `memoryStore.list(query.userId, query.limit ?? DEFAULT_MEMORY_LIST_LIMIT)`.
- Repassa a lista sem reordenar, mapear ou filtrar.
- `userId` e `limit` já chegam validados pelo schema.

## `remove(query)`

```ts
async remove(query: DeleteMemoryQuery): Promise<void>
```

- Chama `memoryStore.forget(query.userId, query.memoryId)`.
- `true` → resolve `void`.
- `false` → lança `MemoryNotFoundError`.
- Não consulta a memória antes; o `DELETE ... WHERE id = ? AND user_id = ?` do store garante isolamento.

## Erros de domínio

```ts
InvalidMemoryError      // INVALID_MEMORY_INPUT  → 400
SensitiveMemoryError    // SENSITIVE_MEMORY_FACT  → 422
MemoryNotFoundError     // MEMORY_NOT_FOUND       → 404
PersistenceError        // propagado              → 500
```

- `SensitiveMemoryError` usa mensagem fixa `"O fato informado não pode ser armazenado."`.
- `MemoryNotFoundError` usa mensagem fixa `"Memória não encontrada."`.
- Nenhuma mensagem inclui o valor recebido.

## Garantias

- Não agenda aprendizado, não chama avaliador e não toca no chat.
- Não expõe embedding, score, similaridade ou origem.
- Reutiliza a barreira de segredos e a deduplicação existentes.
- Funções puras concentram normalização/detecção; IO fica no store.
