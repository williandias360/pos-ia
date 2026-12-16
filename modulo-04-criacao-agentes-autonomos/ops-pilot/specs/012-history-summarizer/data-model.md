# Data Model: Sumarização de Histórico (Pruning)

**Feature**: `012-history-summarizer` | **Date**: 2026-12-14

Entidades derivadas da [spec](./spec.md). A feature adiciona uma nova tabela SQLite (`conversation_summaries`) e um novo evento; não modifica a tabela `conversations`.

## ConversationSummary

Condensação persistida das mensagens que saíram da janela deslizante.

```sql
CREATE TABLE IF NOT EXISTS conversation_summaries (
  conversation_id TEXT PRIMARY KEY NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  summary_text TEXT NOT NULL CHECK(length(summary_text) <= 2000),
  created_at TEXT NOT NULL,
  token_estimate INTEGER NOT NULL CHECK(token_estimate >= 0),
  through_sequence INTEGER NOT NULL CHECK(through_sequence >= 0)
);
```

| Campo | Tipo | Obrigatório | Regra | Origem |
|-------|------|-------------|-------|--------|
| `conversationId` | TEXT | sim | Chave primária; única por conversa | FR-005 + Key Entity |
| `text` | TEXT | sim | ≤ 2000 caracteres; idioma operacional português; preservando decisões/fatos/pendências; NUNCA raw content verbatim, nomes, segredos ou dados PII | FR-003, FR-004, FR-011 |
| `createdAt` | TEXT | sim | ISO 8601 timestamp UTC gerado no momento da escrita | FR-005, US1-5 |
| `tokenEstimate` | INTEGER | sim | ≥ 0; calculado via `ceil(chars / 4)` do campo `text` | FR-003, SC-002 |
| `throughSequence` | INTEGER | sim | ≥ 0; maior sequência incluída no resumo; usado para detectar novas mensagens deslocadas | FR-006 |

Invariantes:

- Uma única linha por `conversationId` a qualquer instante.
- O resumo é atualizado após incluir todas as mensagens deslocadas desde o watermark anterior; uma única chamada incorpora o resumo anterior e o lote novo.
- Nunca se modificam linhas da tabela `conversations` (constituição, Assumption da spec).
- Falhas não escrevem resumo vazio nem avançam o watermark; o valor anterior é preservado.

## SummarizeEvent

Evento de metadados emitido depois de cada sumarização persistida.

```ts
export interface SummarizeEvent {
  type: "summarize";
  conversationId: string;
  messageCount: number;
  tokenEstimate: number;
  createdAt: string;
}
```

| Campo | Tipo | Obrigatório | Regra | Origem |
|-------|------|-------------|-------|--------|
| `type` | string | sim | Sempre o literal `"summarize"` | FR-008 |
| `conversationId` | string | sim | ID da conversa resumida | FR-008 |
| `messageCount` | integer | sim | ≥ 8; número de mensagens deslocadas e condensadas nesta atualização | FR-002, US3 |
| `tokenEstimate` | integer | sim | ≥ 0; tamanho estimado do resumo resultante | FR-008 |
| `createdAt` | string | sim | ISO 8601 UTC gerado no momento da emissão | FR-008 |

Invariantes:

- O objeto emitido é imutável; cada atualização gera um evento novo.
- Nunca contém conteúdo bruto de mensagens, segredos ou detalhes internos.
- Zero eventos quando `messageCount < 8` (SC-003).

## Relacionamento com entidades existentes

### Confluence com `Message`

Cada `ConversationSummary` referencia sua conversa e registra `throughSequence`, a maior sequência incluída. O store consegue obter os itens entre o watermark anterior e a nova sequência limite.

### Confluence com `composePrompt`

O serviço injeta `ConversationSummary.text` como prefixo do prompt antes do bloco `[Histórico recente da conversa]`. O resumo nunca se sobrepone às mensagens ativas.

### Confluence com histórico existente

A janela ativa contém 8 mensagens (`HISTORY_WINDOW`). O limite deslocado é `totalMessages - 8`; um resumo novo só é gerado quando há ao menos 8 mensagens entre esse limite e `throughSequence`. Nenhuma mensagem é excluída fisicamente.

## Fluxo de vida do resumo

```text
Mensagens 1–8:   janela se preenche, sem sumarização
Mensagens 1–16:  8 deslocadas → gera resumo ≤ ~150 tokens → persiste watermark 8 → emite summarize
Mais 8 deslocadas: incorpora o resumo anterior e as novas mensagens → atualiza watermark → emite summarize
Falha:           mantém resumo/watermark anterior e conversa prossegue; evita retry até outras 8 mensagens saírem
```

## Validações e erros

| Situação | Comportamento |
|----------|---------------|
| Falha do modelo de sumarização | Resposta prossegue com resumo anterior, se existir; não atualiza watermark |
| Texto > 150 tokens aproximados | Texto é limitado a 600 code points antes de estimar; campo fica ≤ 2000 caracteres |
| Menos de 8 mensagens novas deslocadas | Nenhum resumo/evento é gerado |
| Mesma conversa consultada simultaneamente | `INSERT OR REPLACE` garante atomicidade; nenhum read lock necessário graças à natureza atômica de SQLite `DatabaseSync` |
| Tabela inexistente | DDL idempotente cria tabela na inicialização do store; falha de persistência é tratada como falha de sumarização sem interromper o chat |
