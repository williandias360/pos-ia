# Research: Conversa Persistente com Histórico

**Feature**: `007-persistent-conversation`
**Date**: 2026-12-08
**Status**: Complete — no `NEEDS CLARIFICATION` remaining

## Context

O `POST /chat` atual executa uma estratégia por requisição e devolve `answer`, `trace` e `metrics`. Não existe memória entre chamadas, então cada mensagem depende de o cliente repetir todo o contexto. O projeto já usa SQLite local via `node:sqlite` (`DatabaseSync`) no `SqliteOpsStore`, com DDL idempotente, prepared statements e testes em `":memory:"`. A feature adiciona conversas persistentes reutilizando essa infraestrutura e mantém o raciocínio existente intacto.

## Decisions

### D-001 — `ConversationStore` separado do `OpsStore`

- **Decision**: criar `src/store/conversation-store.ts` com os tipos `Conversation`, `Message`, `MessageRole`, `AppendMessageInput` e a interface `ConversationStore` com `create`, `append` e `lastMessages`. A implementação fica em `src/store/sqlite-conversation-store.ts`.
- **Rationale**: conversa é um agregado distinto de operação; separar mantém a fronteira de domínio clara e evita inflar `OpsStore` com responsabilidades de chat. A interface pequena também facilita o fake determinístico dos testes HTTP.
- **Alternatives considered**: adicionar métodos ao `OpsStore` (mistura domínios e quebra o contrato existente); um serviço global de conversa (dificulta injeção e testes).

### D-002 — Existência da conversa sinalizada por `lastMessages`/`append`

- **Decision**: `lastMessages` e `append` lançam `ConversationNotFoundError` (`CONVERSATION_NOT_FOUND`) quando o `conversationId` não existe. Uma conversa existente sem mensagens devolve `[]` em `lastMessages`.
- **Rationale**: com apenas três operações, não é necessário um `get`; a distinção entre "conversa vazia" e "conversa inexistente" fica explícita e testável. O chat consulta o histórico antes de executar, então a validação acontece cedo.
- **Alternatives considered**: `getConversation` adicional (quarta operação sem uso direto); tratar desconhecido como conversa vazia (mascararia erro de cliente).

### D-003 — Duas tabelas: `conversations` e `messages`

- **Decision**: `conversations(id, created_at, updated_at)` e `messages(id, conversation_id, role, content, sequence, created_at)`, com FK, `UNIQUE(conversation_id, sequence)` e índices pela conversa/sequência.
- **Rationale**: `create` precisa existir independentemente de mensagens; a tabela de conversas representa esse estado e permite detectar identificadores válidos sem linhas. A sequência monotônica por conversa garante ordenação determinística mesmo com timestamps iguais.
- **Alternatives considered**: apenas `messages` com `conversation_id` (não distingue conversa vazia de inexistente); ordem só por `created_at`/`id` (empates e UUIDs não são cronológicos).

### D-004 — DDL idempotente no mesmo banco

- **Decision**: `SqliteConversationStore` executa `CREATE TABLE IF NOT EXISTS` e `CREATE INDEX IF NOT EXISTS` no construtor, com `PRAGMA foreign_keys = ON`, resolvendo o caminho por `resolveSqlitePath` (`OPSPILOT_DB`, default `./data/opspilot.db`, `":memory:"` literal).
- **Rationale**: o boot pode rodar quantas vezes for necessário sobre um banco já existente sem perder dados operacionais. Reutilizar o resolvedor mantém uma única convenção de banco local.
- **Alternatives considered**: banco separado só para conversas (dois arquivos e duas configurações); migração externa (complexidade desnecessária para o escopo).

### D-005 — Append transacional e sequência atômica

- **Decision**: `append` valida que a conversa existe, abre `BEGIN IMMEDIATE`, calcula `MAX(sequence)+1`, insere as mensagens em ordem com prepared statement, atualiza `updated_at` e faz `COMMIT`. Em qualquer erro, `ROLLBACK` e `PersistenceError` (ou erro de domínio já conhecido).
- **Rationale**: o par usuário/assistente precisa ser indivisível; uma falha no meio não pode deixar metade do turno. `BEGIN IMMEDIATE` serializa escritores concorrentes no SQLite.
- **Alternatives considered**: dois `INSERT` independentes (turno parcial); `AUTOINCREMENT` global (sequência por conversa ficaria com buracos e não refletiria a ordem lógica).

### D-006 — Janela fixa de 12 e leitura das mais recentes

- **Decision**: `HISTORY_WINDOW = 12`; `lastMessages(conversationId, limit = HISTORY_WINDOW)` aceita limite inteiro positivo, consulta `ORDER BY sequence DESC LIMIT ?` e devolve em ordem crescente. O chat sempre usa o default.
- **Rationale**: atende ao requisito de custo/contexto, mantém a janela determinística e evita enviar a conversa inteira ao modelo. A inversão no mapeador puro preserva a leitura cronológica no prompt.
- **Alternatives considered**: janela configurável por requisição (amplia escopo); enviar tudo (custo crescente e sem limite).

### D-007 — Composição pura do histórico

- **Decision**: `composeHistory(messages, objective)` em `src/agents/history.ts`. Sem histórico, devolve exatamente o objetivo. Com histórico, monta um bloco `[Histórico recente da conversa]` com linhas `Usuário:`/`Assistente:` e depois `[Pedido atual]` + objetivo. Não muta entradas.
- **Rationale**: funções puras são exigência da constituição; separar a formatação do IO permite testar ordem, papéis e identidade sem banco. O bloco antes do objetivo deixa claro para o modelo o que é contexto e o que é pedido corrente.
- **Alternatives considered**: concatenar mensagens como objetos JSON (mais tokens e menos legível); passar histórico em `context` sem entrar no prompt (não atende à spec).

### D-008 — `historyMessages` em `ChatMetrics`

- **Decision**: manter `RunMetrics` como `{llmCalls, latencyMs}` e declarar `ChatMetrics extends RunMetrics { historyMessages: number }` em `src/services/chat-service.ts`. O serviço devolve `metrics: { ...result.metrics, historyMessages: history.length }` após a execução.
- **Rationale**: a contagem é do turno de chat, não de cada chamada ao modelo. A extensão local evita duplicação pela reflexão, mantém estratégias ignorantes de persistência e não quebra os testes/fakes que já constroem `RunMetrics`.
- **Alternatives considered**: adicionar o campo a `RunMetrics` (exigiria atualizar estratégias, `buildMetrics`, `sumMetrics` e dezenas de fixtures sem ganho); cada estratégia receber e devolver a contagem (acopla raciocínio a conversa e duplica na reflexão).

### D-009 — Criação da conversa antes da execução

- **Decision**: sem `conversationId`, o serviço chama `create()` antes de executar a estratégia. A mensagem do usuário e a resposta só são gravadas após sucesso. Em falha, a conversa pode existir vazia, mas não é devolvida ao cliente.
- **Rationale**: o identificador precisa existir para a resposta de sucesso e para a gravação; criar cedo simplifica o fluxo. A garantia relevante é não deixar turno parcial, não a ausência de conversa vazia.
- **Alternatives considered**: gerar id localmente e só persistir no fim (mais estados e validação); criar depois do sucesso (não há id para montar a resposta sem duplicar geração).

### D-010 — `conversationId` desconhecido é `404`

- **Decision**: `ConversationNotFoundError` é traduzido no controller para `404` com `{code: "CONVERSATION_NOT_FOUND", message}`. O schema zod remove espaços e rejeita string vazia com `400`.
- **Rationale**: recurso inexistente é erro de cliente; criar silenciosamente esconderia bugs de integração e misturaria históricos. A validação de formato continua na fronteira.
- **Alternatives considered**: `422` (usado para estratégia, mas aqui é recurso ausente); criar automaticamente (perde isolamento e diagnostico).

### D-011 — Injeção na composição, fake nos testes

- **Decision**: `ChatControllerDependencies` e `AppDependencies` recebem `conversationStore`; `createApp` não constrói store. `startServer` usa `createSqliteConversationStore` e o `SqliteOpsStore` existente. Testes HTTP usam `FakeConversationStore` determinístico; testes de persistência usam `SqliteConversationStore(":memory:")` ou arquivo temporário.
- **Rationale**: cumpre a constituição de camadas/injeção e mantém testes rápidos e sem rede. O fake permite inspecionar exatamente o que foi gravado no turno.
- **Alternatives considered**: singleton global (dificulta isolamento); usar SQLite em todos os testes HTTP (mais lento, mas viável).

### D-012 — Erros e tradução na borda

- **Decision**: adicionar `ConversationNotFoundError` (`CONVERSATION_NOT_FOUND`) e `InvalidHistoryLimitError` (`INVALID_HISTORY_LIMIT`) em `src/agents/errors.ts`. Falhas inesperadas do SQLite são encapsuladas em `PersistenceError`; o controller mantém `500 INTERNAL_ERROR` sem detalhes.
- **Rationale**: erros previsíveis têm código estável; o cliente distingue corpo inválido, conversa inexistente, estratégia desconhecida, timeout e falha interna. Nenhum SQL bruto ou caminho interno vaza.
- **Alternatives considered**: deixar `ERR_SQLITE_ERROR` cru (instável e vaza detalhes); engolir falhas (perda de diagnóstico).

### D-013 — Estratégia de testes

- **Decision**: `src/tests/conversation-store.test.ts` cobre `:memory:`, criação, append, leitura, janela de 12, isolamento, conversa inexistente, `CHECK` de papel/conteúdo, FK, idempotência e persistência em arquivo temporário. `src/tests/history.test.ts` cobre a composição pura. `src/tests/chat-conversation.test.ts` cobre criação/retomada e isolamento (US1). `src/tests/chat-history.test.ts` cobre limite, ordem, `historyMessages` e reflexão (US2). `src/tests/chat-errors.test.ts` cobre 404, 400 e ausência de append em falha/timeout (US3). `src/tests/http-chat.test.ts` é ajustado ao novo contrato.
- **Rationale**: separa persistência, composição e integração; cada camada falha de forma isolada e os testes não dependem de rede/modelo real.
- **Alternatives considered**: um único arquivo (difícil localizar falhas); testar só via HTTP (não cobre schema/constraints).

## Resolved Unknowns

| Unknown | Resolution |
|---------|------------|
| Onde persistir conversas? | SQLite local no mesmo banco/caminho do `SqliteOpsStore` (D-004). |
| Quais tabelas? | `conversations` e `messages`, com FK e sequência por conversa (D-003). |
| Como detectar conversa inexistente sem `get`? | `lastMessages`/`append` lançam `CONVERSATION_NOT_FOUND` (D-002). |
| Como garantir turno atômico? | `append` transacional com `BEGIN IMMEDIATE` (D-005). |
| Como limitar o prompt? | Janela de 12, leitura das mais recentes e ordem cronológica (D-006). |
| Onde entra o histórico no prompt? | Bloco puro antes do objetivo atual (D-007). |
| Como evitar duplicação na reflexão? | `historyMessages` definido uma vez pelo serviço (D-008). |
| O que fazer com `conversationId` desconhecido? | `404 CONVERSATION_NOT_FOUND`, sem executar estratégia (D-010). |
| Como injetar o store? | Dependência explícita em controller/app; fake nos testes (D-011). |
| Como testar sem rede? | Store `":memory:"`, fake determinístico e estratégia fake (D-013). |
