# Data Model: Conversa Persistente com Histórico

**Feature**: `007-persistent-conversation` | **Date**: 2026-12-08

O modelo adiciona `Conversation` e `Message` ao domínio operacional existente. `ConversationStore` é a fronteira de persistência; `chat-service` apenas orquestra store, composição de histórico e estratégia.

---

## Domain Types

### Conversation

| Campo | Tipo | Nulo | Regra |
|-------|------|------|-------|
| `id` | `string` | não | PK; gerado por `randomUUID` no runtime e injetável em testes |
| `createdAt` | ISO 8601 `string` | não | instante de criação |
| `updatedAt` | ISO 8601 `string` | não | atualizado no append de mensagens |

### Message

| Campo | Tipo | Nulo | Regra |
|-------|------|------|-------|
| `id` | `string` | não | PK; gerado por `randomUUID` no runtime e injetável em testes |
| `conversationId` | `string` | não | FK → `conversations.id` |
| `role` | `"user" \| "assistant"` | não | domínio fechado |
| `content` | `string` | não | após `trim`, não vazio |
| `sequence` | `number` (inteiro) | não | monotônica por conversa, começa em 1 |
| `createdAt` | ISO 8601 `string` | não | instante de gravação |

### AppendMessageInput

Entrada de `append`; o store gera `id`, `sequence` e `createdAt`.

```ts
export interface AppendMessageInput {
  role: MessageRole;
  content: string;
}
```

### ConversationStore

```ts
export interface ConversationStore {
  create(): Promise<Conversation>;
  append(conversationId: string, messages: AppendMessageInput[]): Promise<Message[]>;
  lastMessages(conversationId: string, limit?: number): Promise<Message[]>;
}
```

Semântica:

| Operação | Sucesso | Erros |
|----------|---------|-------|
| `create()` | devolve `Conversation` recém-criada | `PersistenceError` |
| `append(id, msgs)` | grava todas as mensagens atomicamente e devolve-as em ordem | `ConversationNotFoundError`; `PersistenceError` |
| `lastMessages(id, limit = 12)` | mensagens em ordem cronológica; `[]` se a conversa existe sem mensagens | `ConversationNotFoundError`; `InvalidHistoryLimitError` se `limit` não for inteiro positivo; `PersistenceError` |

Invariantes:

- Um `conversationId` desconhecido nunca vira conversa vazia: é erro de domínio.
- `append` nunca grava parte de um turno.
- A ordem de `lastMessages` é crescente por `sequence`, mesmo quando os `createdAt` são iguais.
- `lastMessages` nunca retorna mensagens de outra conversa.

### ChatRequest

Evolução do contrato HTTP existente.

| Campo | Tipo | Obrigatório | Padrão | Regra |
|-------|------|-------------|--------|-------|
| `message` | `string` | sim | — | após `trim`, 1..4000 caracteres |
| `strategy` | `string` | não | `"react"` | nome válido no registry |
| `reflect` | `boolean` | não | `false` | aplica reflexão no máximo uma vez |
| `conversationId` | `string` | não | — | após `trim`, não vazio; deve existir quando informado |

### ChatResponse

| Campo | Tipo | Regra |
|-------|------|-------|
| `answer` | `string` | resposta final da estratégia |
| `trace` | `TraceEvent[]` | ordem preservada; inclui `critique` com reflexão |
| `metrics` | `ChatMetrics` | métricas do turno |
| `conversationId` | `string` | conversa criada ou continuada |

### ChatMetrics

```ts
export interface ChatMetrics extends RunMetrics {
  historyMessages: number; // 0..12
}
```

`ChatMetrics` estende `RunMetrics` apenas na borda de chat; as estratégias continuam devolvendo `llmCalls` e `latencyMs`. `historyMessages` conta somente mensagens anteriores da conversa injetadas no prompt deste turno. A mensagem atual e a resposta gerada não entram na contagem. O valor é definido uma única vez por `chat-service`, fora da estratégia, e não é duplicado por reflexão.

### HistoryComposition

```ts
// Em src/store/conversation-store.ts
export const HISTORY_WINDOW = 12;

// Em src/agents/history.ts
export function composeHistory(
  messages: ReadonlyArray<Pick<Message, "role" | "content">>,
  objective: string,
): string;
```

- Sem mensagens: devolve exatamente `objective` (identidade).
- Com mensagens: devolve bloco textual + `objective`, na ordem recebida.
- Não muta `messages` nem `objective`.

Formato:

```text
[Histórico recente da conversa]
Usuário: ...
Assistente: ...
Usuário: ...

[Pedido atual]
<objective>
```

---

## SQLite Schema

Arquivo de referência: `contracts/sqlite-conversations-schema.md`.

### `conversations`

| Coluna | Tipo SQLite | Constraints |
|--------|-------------|-------------|
| `id` | `TEXT` | `PRIMARY KEY NOT NULL` |
| `created_at` | `TEXT` | `NOT NULL` |
| `updated_at` | `TEXT` | `NOT NULL` |

### `messages`

| Coluna | Tipo SQLite | Constraints |
|--------|-------------|-------------|
| `id` | `TEXT` | `PRIMARY KEY NOT NULL` |
| `conversation_id` | `TEXT` | `NOT NULL REFERENCES conversations(id) ON DELETE CASCADE` |
| `role` | `TEXT` | `NOT NULL CHECK (role IN ('user','assistant'))` |
| `content` | `TEXT` | `NOT NULL CHECK (length(trim(content)) > 0)` |
| `sequence` | `INTEGER` | `NOT NULL CHECK (sequence > 0)` |
| `created_at` | `TEXT` | `NOT NULL` |
| — | — | `UNIQUE (conversation_id, sequence)` |

Índices: `messages(conversation_id, sequence)`.

---

## State Transitions

```text
(sem conversa) --create--> conversation(vazia)
conversation(vazia) --append([user, assistant])--> conversation(com turno)
conversation(com turno) --append([user, assistant])--> conversation(com N+1 turnos)
conversation --lastMessages(limit=12)--> janela das 12 mais recentes
conversation(vazia) --lastMessages--> []
conversa inexistente --lastMessages/append--> ConversationNotFoundError
execução falha/timeout --nenhuma transição--> conversa inalterada
```

---

## Validation Rules

| Regra | Camada | Resultado |
|-------|--------|-----------|
| `conversationId` vazio ou só espaços | zod do HTTP | `400 INVALID_BODY` com `path: "conversationId"` |
| `conversationId` inexistente | store → controller | `404 CONVERSATION_NOT_FOUND`, sem executar estratégia |
| `message` ausente/vazia/>4000 | zod do HTTP | `400 INVALID_BODY` |
| `role` fora de `user/assistant` | SQLite `CHECK` | `PersistenceError` |
| `content` vazio/só espaços em `append` | SQLite `CHECK` | `PersistenceError` |
| `sequence` não positiva | SQLite `CHECK` | `PersistenceError` |
| `conversationId` de mensagem sem conversa | SQLite `FK` | `PersistenceError` |
| `limit` não inteiro positivo | `lastMessages` | `InvalidHistoryLimitError` |
| Falha no meio de `append` | transação SQLite | `ROLLBACK`; nenhuma mensagem gravada |
| Falha da estratégia/timeout | `chat-service` | nenhuma mensagem gravada; conversa inalterada |

---

## Persistence Mapping

| Domínio | Tabela | Observações |
|---------|--------|-------------|
| `Conversation` | `conversations` | `createdAt`/`updatedAt` ↔ `created_at`/`updated_at` |
| `Message` | `messages` | `conversationId` ↔ `conversation_id`; `sequence` define a ordem; `role` e `content` protegidos por `CHECK` |

Mapeadores puros: `rowToConversation`, `rowToMessage`. Timestamps permanecem strings ISO; `sequence` é convertido para `number`.

---

## Relationships

```text
Conversation 1 ─── N Message
Message.role ∈ { user, assistant }
Conversation.messages são lidas em janelas de até 12 por vez
```

---

## Seed

Não há seed de conversas. O banco novo começa sem conversas; o seed operacional de serviços/alertas/incidentes/runbooks do `SqliteOpsStore` permanece inalterado.
