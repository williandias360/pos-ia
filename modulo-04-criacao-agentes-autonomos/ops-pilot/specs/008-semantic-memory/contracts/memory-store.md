# Contract: MemoryStore

**Feature**: `008-semantic-memory` | **Date**: 2026-12-09

## Interface

```ts
export interface Memory {
  id: string;
  userId: string;
  fact: string;
  createdAt: string;
}

export interface RememberResult {
  memory: Memory;
  created: boolean;
}

export interface RecalledMemory {
  memory: Memory;
  score: number;
}

export interface MemoryStore {
  remember(userId: string, fact: string): Promise<RememberResult>;
  recall(userId: string, query: string): Promise<RecalledMemory[]>;
  forget(userId: string, memoryId: string): Promise<boolean>;
}

export const DEDUP_THRESHOLD = 0.92;
export const RECALL_LIMIT = 3;
export const RECALL_MIN_SCORE = 0.3;
export const EMBEDDING_DIMENSIONS = 384;
```

## `remember(userId, fact)`

### Input

- `userId`: texto não vazio após trim; máximo de 200 caracteres na fronteira HTTP.
- `fact`: texto não vazio após trim; espaços nas extremidades removidos.

### Behavior

1. Gera o embedding do fato com o provider injetado.
2. Compara com todos os fatos do mesmo `userId` por produto escalar.
3. Se a maior similaridade for **estritamente maior que 0,92**, não insere nada e devolve o fato existente mais similar com `created: false`.
4. Caso contrário, insere uma nova linha e devolve `created: true`.
5. A comparação e a inserção são atômicas (`BEGIN IMMEDIATE`); concorrência não gera duplicata.

### Output

```json
{
  "memory": {
    "id": "uuid",
    "userId": "willian",
    "fact": "Prefere alertas críticos agrupados por serviço.",
    "createdAt": "2026-12-09T12:00:00.000Z"
  },
  "created": true
}
```

### Errors

| Condição | Erro | Código |
|----------|------|--------|
| `userId` vazio/whitespace | `InvalidMemoryError` | `INVALID_MEMORY_INPUT` |
| `fact` vazio/whitespace | `InvalidMemoryError` | `INVALID_MEMORY_INPUT` |
| provider falha | `EmbeddingError` | `EMBEDDING_FAILED` |
| vetor com dimensão/valor inválido | `MemoryIntegrityError` | `MEMORY_INTEGRITY_ERROR` |
| falha SQLite | `PersistenceError` | `PERSISTENCE_ERROR` |

## `recall(userId, query)`

### Input

- `userId`: texto não vazio após trim.
- `query`: texto não vazio após trim (no chat, a mensagem atual).

### Behavior

1. Se o usuário não tem nenhuma memória, devolve `[]` sem gerar embedding.
2. Gera o embedding da consulta.
3. Calcula produto escalar com cada fato do usuário.
4. Filtra `score >= 0.3`.
5. Ordena por `score` decrescente; empate por `createdAt` crescente e depois `id` crescente.
6. Limita a 3.

### Output

```json
[
  {
    "memory": {
      "id": "uuid",
      "userId": "willian",
      "fact": "Trabalha no time de checkout.",
      "createdAt": "2026-12-09T12:00:00.000Z"
    },
    "score": 0.71
  }
]
```

Lista vazia quando não há memórias, nada acima do mínimo ou o usuário não existe (não há erro para usuário desconhecido).

## `forget(userId, memoryId)`

### Behavior

- Remove somente a linha cujo `id = memoryId` **e** `user_id = userId`.
- Retorna `true` se removeu, `false` se o id não existe ou pertence a outro usuário.
- Não lança erro para id inexistente.

### Errors

| Condição | Erro |
|----------|------|
| `userId` ou `memoryId` vazio | `InvalidMemoryError` |
| falha SQLite | `PersistenceError` |

## Isolation Guarantee

Toda operação filtra por `user_id`. Nenhuma comparação, leitura ou remoção cruza usuários. Dois usuários podem ter o mesmo fato; a deduplicação é sempre dentro de um único `userId`.

## Determinism

- Mesmo conjunto de memórias e mesmo embedding de consulta produzem a mesma ordem.
- Empates são resolvidos por `createdAt` e `id`, nunca pela ordem de retorno do SQLite.
- Vetores são normalizados pelo provider; o store valida dimensão e finitude antes de persistir e ao ler.

## Test Contract

- `":memory:"` com `EmbeddingProvider` fake determinístico.
- Caso obrigatório: fato e consulta sem nenhuma palavra em comum, mas com vetores de alta similaridade, retorna o fato.
- Casos de borda: lista vazia, usuário sem memórias, score exatamente 0,3, dedup exatamente 0,92, dedup acima de 0,92, isolamento e `forget` cruzado.
- Testes nunca baixam modelo nem acessam rede.
