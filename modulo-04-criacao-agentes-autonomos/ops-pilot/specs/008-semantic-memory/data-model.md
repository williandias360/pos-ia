# Data Model: Memória Semântica por Usuário

**Feature**: `008-semantic-memory` | **Date**: 2026-12-09

Todas as entidades abaixo são derivadas da [spec](./spec.md). Campos marcados como restritos têm `CHECK` ou validação de fronteira correspondente.

## Memory

Fato lembrado sobre um usuário.

```ts
export interface Memory {
  id: string;
  userId: string;
  fact: string;
  createdAt: string;
}
```

| Campo | Tipo | Regra |
|-------|------|-------|
| `id` | `string` | único, gerado pelo store; nunca vazio |
| `userId` | `string` | não vazio após trim; máximo 200 na fronteira HTTP; isola todas as operações |
| `fact` | `string` | não vazio após trim; texto original preservado depois do trim |
| `createdAt` | `string` | ISO-8601 gerado no momento da inserção |
| `embedding` | `Float32Array(384)` | interno ao store; não exposto no domínio público; persistido como BLOB |

O embedding existe na linha persistida, mas não é incluído no objeto `Memory` devolvido ao chamador, para não acoplar a API ao formato do vetor.

## RememberResult

Resultado de `remember`, distinguindo criação de deduplicação.

```ts
export interface RememberResult {
  memory: Memory;
  created: boolean;
}
```

- `created: true` quando uma nova linha foi inserida.
- `created: false` quando um fato semelhante (similaridade estritamente maior que 0,92) já existia para o mesmo usuário; `memory` é o fato existente mais similar.

## RecalledMemory

Par retornado por `recall`.

```ts
export interface RecalledMemory {
  memory: Memory;
  score: number;
}
```

- `score` é o produto escalar entre o embedding da consulta e o embedding do fato.
- Só entram resultados com `score >= 0.3`.
- Ordenação: `score` decrescente; empate por `createdAt` crescente e depois `id` crescente.
- No máximo 3 resultados.

## ConversationMetrics / ChatMetrics (inalterado)

`ChatMetrics` continua `RunMetrics & { historyMessages: number }`; nenhuma métrica nova é adicionada. A presença de memórias é observável pelo prompt e pelos testes.

## MemoryStore

```ts
export interface MemoryStore {
  remember(userId: string, fact: string): Promise<RememberResult>;
  recall(userId: string, query: string): Promise<RecalledMemory[]>;
  forget(userId: string, memoryId: string): Promise<boolean>;
}
```

### Regras de validação

| Operação | Regra | Falha |
|----------|-------|-------|
| `remember` | `userId` não vazio após trim | `InvalidMemoryError` |
| `remember` | `fact` não vazio após trim | `InvalidMemoryError` |
| `remember` | embedding com 384 valores finitos | `EmbeddingError` / `MemoryIntegrityError` |
| `recall` | `userId` não vazio após trim | `InvalidMemoryError` |
| `recall` | `query` não vazia após trim | `InvalidMemoryError` |
| `recall` | janela fixa de 3 e mínimo 0,3 | constantes exportadas |
| `forget` | `userId` e `memoryId` não vazios | `InvalidMemoryError` |
| `forget` | linha existente do mesmo usuário | retorna `false`, sem erro |

## EmbeddingProvider

```ts
export interface EmbeddingProvider {
  readonly dimensions: number; // 384
  embed(text: string): Promise<Float32Array>;
}
```

- `dimensions` é sempre 384 nesta iteração.
- O provider local usa `all-MiniLM-L6-v2` com pooling por média e normalização.
- O provider fake dos testes é determinístico e não acessa rede.
- `embed` devolve vetor normalizado; o store valida dimensão e finitude.

## Constantes

```ts
export const EMBEDDING_DIMENSIONS = 384;
export const EMBEDDING_BYTES = EMBEDDING_DIMENSIONS * 4; // 1536
export const DEDUP_THRESHOLD = 0.92;   // dedup se score > 0.92
export const RECALL_LIMIT = 3;
export const RECALL_MIN_SCORE = 0.3;   // inclusive
```

## SQLite Schema

```sql
CREATE TABLE IF NOT EXISTS memories (
  id         TEXT PRIMARY KEY NOT NULL,
  user_id    TEXT NOT NULL CHECK (length(trim(user_id)) > 0),
  fact       TEXT NOT NULL CHECK (length(trim(fact)) > 0),
  embedding  BLOB NOT NULL CHECK (length(embedding) = 1536),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_memories_user_created
  ON memories(user_id, created_at);
```

- DDL idempotente; não remove nem altera tabelas existentes.
- `embedding` guarda `Float32Array(384)` little-endian, 1536 bytes.
- Toda query usa prepared statement com parâmetros posicionais.
- `user_id` não tem FK porque não existe tabela de usuários nesta iteração.
- Não há `UNIQUE(fact)`; a deduplicação é semântica e feita em JS dentro de transação.

## Serialização do embedding

```ts
serializeEmbedding(vector: Float32Array): Uint8Array; // 1536 bytes, little-endian
deserializeEmbedding(blob: Uint8Array): Float32Array; // valida 1536 bytes e finitude
```

- A serialização copia para um buffer próprio, evitando problemas de alinhamento/byteOffset.
- `deserializeEmbedding` rejeita tamanho diferente de 1536 e valores `NaN`/`Infinity` com `MemoryIntegrityError`.

## Persistência e transações

### `remember`

1. Normaliza `userId` e `fact` (trim).
2. Gera o embedding via provider (fora da transação).
3. `BEGIN IMMEDIATE`.
4. Carrega `id, fact, embedding, created_at` de todas as memórias do usuário.
5. Calcula a maior similaridade com o novo embedding.
6. Se `> 0.92`, `COMMIT` e devolve o existente com `created: false`.
7. Caso contrário, insere a nova linha e `COMMIT`, devolvendo `created: true`.
8. Em erro, `ROLLBACK` e propaga erro tipado.

### `recall`

1. Normaliza `userId` e `query`.
2. Verifica se existe ao menos uma memória do usuário; se não, devolve `[]` sem gerar embedding.
3. Gera o embedding da consulta.
4. Lê as memórias do usuário e calcula os scores.
5. Filtra `>= 0.3`, ordena e limita a 3.

### `forget`

1. Normaliza `userId` e `memoryId`.
2. `DELETE FROM memories WHERE id = ? AND user_id = ?`.
3. Retorna `changes > 0`.

## ChatRequest

```ts
export interface ChatRequest {
  message: string;
  conversationId?: string;
  strategy: string;
  reflect: boolean;
  userId?: string; // NOVO
}
```

- `userId`: opcional, textual, trim, mínimo 1 e máximo 200.
- Ausente: nenhum acesso à memória.
- Vazio/whitespace: `400 INVALID_BODY` com issue `path: "userId"`.

## ChatResponse (inalterado)

```ts
export interface ChatResponseBody {
  answer: string;
  trace: TraceEvent[];
  metrics: ChatMetrics;
  conversationId: string;
}
```

A resposta `200` não ganha `userId`, `memories` nem métrica de memória nesta iteração.

## MemoryComposition

```ts
export interface PromptCompositionInput {
  history: ReadonlyArray<{ role: "user" | "assistant"; content: string }>;
  memories: ReadonlyArray<string>; // fatos já ordenados pelo recall
  objective: string;
}

export function composePrompt(input: PromptCompositionInput): string;
```

Formato produzido:

```text
[Histórico recente da conversa]
Usuário: ...
Assistente: ...

[Memórias relevantes do usuário]
- fato 1
- fato 2

[Pedido atual]
<mensagem>
```

- Blocos vazios são omitidos.
- Sem histórico e sem memórias, devolve `objective` inalterado.
- Não muta `history`, `memories` nem `objective`.
- A ordem das memórias é a ordem recebida do `recall`.

## Relacionamentos

- `Memory` pertence a um `userId` lógico; não há entidade `User` persistida.
- `Memory` não pertence a `Conversation`: o mesmo usuário recupera fatos em qualquer conversa.
- `ChatRequest.userId` conecta a requisição ao conjunto de memórias do usuário.
- `MemoryComposition` combina o histórico da conversa (feature 007) com as memórias recuperadas e o pedido atual.
- Nenhum relacionamento novo é criado entre `memories` e as tabelas operacionais ou de conversa.

## Invariantes

- Nenhum fato de um usuário é retornado, comparado ou removido em operação de outro usuário.
- Um fato persistido sempre tem embedding de exatamente 384 floats finitos.
- Uma linha de `memories` nunca tem `user_id` ou `fact` vazio.
- `remember` concorrente do mesmo fato resulta em uma única linha.
- `recall` nunca retorna mais de 3 itens nem score abaixo de 0,3.
- `forget` nunca afeta mais de uma linha e nunca cruza usuários.
- Falha de recall não grava turno nem executa estratégia.
