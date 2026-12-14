# Contract: ConversationStore

**Feature**: `007-persistent-conversation` | **Type**: TypeScript persistence interface

## Purpose

Definir o contrato mínimo de persistência de conversas usado pelo `chat-service`, mantendo o domínio de chat isolado de `node:sqlite` e permitindo uma implementação fake determinística em testes.

## Types

```ts
export type MessageRole = "user" | "assistant";

export interface Conversation {
  id: string;
  createdAt: string;
  updatedAt: string;
}

export interface Message {
  id: string;
  conversationId: string;
  role: MessageRole;
  content: string;
  sequence: number;
  createdAt: string;
}

export interface AppendMessageInput {
  role: MessageRole;
  content: string;
}

export interface ConversationStore {
  create(): Promise<Conversation>;
  append(conversationId: string, messages: AppendMessageInput[]): Promise<Message[]>;
  lastMessages(conversationId: string, limit?: number): Promise<Message[]>;
}
```

## `create()`

- Cria uma nova conversa com `id` único, `createdAt` e `updatedAt` iguais ao instante da criação.
- Nunca reutiliza um identificador existente.
- Em falha de persistência, lança `PersistenceError`.
- Não recebe mensagens; a conversa nasce vazia.

## `append(conversationId, messages)`

- Exige que a conversa exista; caso contrário, lança `ConversationNotFoundError` (`CONVERSATION_NOT_FOUND`).
- Grava **todas** as mensagens em uma única transação; se qualquer inserção falhar, nenhuma é gravada.
- Atribui `id`, `sequence` e `createdAt` a cada mensagem.
- A primeira mensagem de uma conversa tem `sequence = 1`; as seguintes são monotônicas e sem reutilização.
- Atualiza `conversation.updatedAt`.
- Devolve as mensagens na ordem de entrada.
- `messages` vazio é uma operação válida e não altera a conversa.
- Papel fora de `user | assistant` ou conteúdo vazio/só espaços resulta em `PersistenceError` (violação de `CHECK`), sem gravação parcial.

## `lastMessages(conversationId, limit = 12)`

- Exige que a conversa exista; caso contrário, lança `ConversationNotFoundError`.
- Retorna `[]` quando a conversa existe e não tem mensagens.
- Retorna no máximo `limit` mensagens, das **mais recentes** para trás, mas em ordem cronológica crescente (mais antiga → mais recente) no array de saída.
- `limit` deve ser inteiro positivo; caso contrário, lança `InvalidHistoryLimitError` (`INVALID_HISTORY_LIMIT`).
- Nunca retorna mensagens de outra conversa.
- O default do contrato é `HISTORY_WINDOW = 12`; o chat não passa limite explícito.

## Invariants

1. A ordem de leitura é `sequence`, não `createdAt`.
2. Um `conversationId` desconhecido nunca é tratado como conversa vazia.
3. Nenhuma operação devolve referências mutáveis internas do store.
4. Toda query usa prepared statements; nenhum valor de entrada entra em SQL concatenado.
5. `create`, `append` e `lastMessages` são `async`, permitindo fake e implementação SQLite sem alterar o consumidor.

## Fake Contract (tests)

`FakeConversationStore` em `src/tests/helpers/conversation-store.ts` deve:

- Manter conversas e mensagens em memória, com `idGenerator` e `now` injetáveis.
- Expor as mensagens gravadas para asserção (`appended` ou equivalente).
- Reproduzir os mesmos erros e a mesma ordenação da implementação SQLite.
- Registrar chamadas de `create`, `append` e `lastMessages` para verificar que falhas não gravam turnos.

## Errors

| Erro | Código | Quando |
|------|--------|--------|
| `ConversationNotFoundError` | `CONVERSATION_NOT_FOUND` | `conversationId` inexistente em `append`/`lastMessages` |
| `InvalidHistoryLimitError` | `INVALID_HISTORY_LIMIT` | `limit` não inteiro positivo |
| `PersistenceError` | `PERSISTENCE_ERROR` | Falha inesperada do SQLite ou violação de constraint |
