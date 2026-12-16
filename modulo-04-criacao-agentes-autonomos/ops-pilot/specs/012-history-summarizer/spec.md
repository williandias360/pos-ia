# Feature Specification: Sumarização de Histórico (Pruning)

**Feature Branch**: `012-history-summarizer`

**Created**: 2026-12-14

**Status**: Draft

**Input**: User description: "Sumarização de histórico (pruning): tabela conversation_summaries; o que sai das 8 mensagens recentes vira resumo de ~150 token preservando decisões, fatos e pendências, MESCLADO ao resumo anterior e persistido — refazido só quando 8 novas mensagens saem da janela, nunca a cada request. Resumo entra no contexto; evento 'summarize'; com teste fake"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Conversas longas não sobrecarregam o modelo sem perder memória útil (Priority: P1)

Em uma conversa com mais de 8 trocas (16+ mensagens), as mensagens antigas que saem da janela deslizante são resumidas em vez de descartadas. O resumo (~150 tokens) preserva decisões tomadas, fatos relevantes e pendências, é mesclado ao resumo anterior quando existe, persistido e injetado no contexto do próximo turno. O resumo é calculado apenas quando 8 novas mensagens abandonam a janela, nunca a cada requisição.

**Why this priority**: É o núcleo da feature — resolve o problema de crescimento linear do contexto mantendo o conhecimento acumulado e controlando custos de token. Sem ela, conversas extensas consomem tokens desnecessários ou perdem informações críticas.

**Independent Test**: Pode ser testado isoladamente injetando um seed de 20+ mensagens em um store falso, invocando a rotina de summarization e verificando na resposta do chat que o resumo aparece no contexto, está correto e foi registrado como evento.

**Acceptance Scenarios**:

1. **Given** 16 mensagens na conversa (8 mensagens saíram da janela de 8), **When** o usuário envia uma nova mensagem, **Then** o sistema resume exatamente as 8 mensagens deslocadas (~150 tokens, preservando decisões, fatos e pendências), persiste o resumo e o inclui no contexto junto com as 8 mensagens recentes.
2. **Given** 8 mensagens na conversa (nenhuma saiu ainda), **When** o usuário envia uma nova mensagem, **Then** nenhuma sumarização ocorre; apenas as 8 mensagens mais recentes entram no contexto.
3. **Given** um resumo já persistido, **When** outras 8 mensagens saem da janela desde o último resumo, **Then** o lote é mesclado ao resumo anterior (não o substitui) e o consolidado fica dentro de ~150 tokens.
4. **Given** uma conversa com menos de 8 novas mensagens deslocadas desde o último resumo, **When** novas requisições são feitas, **Then** o resumo não é recalculado nem regenerado.
5. **Given** uma conversa, **When** uma sumarização é realizada, **Then** um evento do tipo `"summarize"` é gravado com timestamp e tamanho do resumo gerado.

---

### User Story 2 - Operador inspecciona o progresso do resumo (Priority: P2)

O operador deseja saber se o resumo está ativo, qual foi a última vez que foi atualizado e qual o tamanho do conteúdo retido. Isso permite diagnosticar se a janela de 8 mensagens está funcionando corretamente ou se há algum bloqueio impedindo rotação.

**Why this priority**: Aumenta a confiança operacional e facilita debugging sem expor todo o histórico bruto.

**Independent Test**: Consultar a tabela `conversation_summaries` por ID de conversa e verificar que os campos `createdAt`, `summaryTokenEstimate` e `text` estão preenchidos e consistentes.

**Acceptance Scenarios**:

1. **Given** uma conversa com resumo pré-existente, **When** o operador consulta o summary da conversa, **Then** recebe JSON com o texto do resumo, data/hora da última geração e número estimado de tokens (~150).
2. **Given** uma conversa sem sumarização, **When** o operador consulta o summary endpoint, **Then** recebe `{ null }` ou 404 sem vazamento de histórico antigo.

---

### User Story 3 - Pruning com eventos para observabilidade e replay (Priority: P3)

Além de preservar o conteúdo em forma condensada, o sistema registra cada evento de "summarize" como um log estruturado contendo número de mensagens condensadas, tamanho médio por mensagem e duração aproximada. Isso viabiliza alertas quando a janela não rotaciona e auditoria do comportamento de retenção.

**Why this priority**: Permite monitoramento externo e troubleshooting automatizado, mas pode ser postergado para depois do MVP funcionar.

**Independent Test**: Injetar manualmente um registro de summarize na tabela de logs/eventos e verificar que um consumer externo consome o payload sem falhar.

**Acceptance Scenarios**:

1. **Given** uma sumarização bem-sucedida, **When** um consumidor externo lê os eventos, **Then** recebe um objeto `{ type: "summarize", conversationId, messageCount, tokenEstimate, createdAt }` sem detalhes de conteúdo bruto.
2. **Given** uma conversa sem rotação de janela (≤ 8 mensagens), **When** o sistema opera normalmente, **Then** nenhum evento de summarize é gerado.

---

### Edge Cases

- Se todas as 8 mensagens que saem forem de um único autor (apenas pergunta ou apenas resposta), o resumo reflete esse padrão (`"usuário fez 3 perguntas seguidas sobre checkout"`).
- Se houver informações acumuladas em um resumo prévio, elas são incorporadas ao novo resumo, que fica ≤~150 tokens e prioriza decisões, fatos, incidentes e pendências.
- Se a sumarização falhar (model unavailable, timeout), a conversa continua com as 8 mensagens atuais — o erro não corrompe estado anterior nem apaga dados. Resumo não é obrigatório para funcionamento básico.
- Se `userId` for `null`, a sumarização ainda ocorre internamente e a lógica de pruning segue normal (o resumo não precisa estar vinculado a um user).
- O limite de lote de 8 mensagens é rígido: nunca se resume antes de 8 mensagens novas terem saído da janela. Cada lote contém exatamente 8 mensagens deslocadas; mensagens excedentes permanecem aguardando o próximo lote.
- Em conversas onde todas as mensagens são curtas (< 10 chars), o resumo mínimo retém pelo menos os temas abordados (ex.: `"foram discutidos: login, proxy, firewall"`).
- Eventos de summarize são imutáveis após escrita; regeneração cria um novo registro com carimbo mais recente, sem reescrita.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST maintain a sliding window of 8 most recent messages per conversation.
- **FR-002**: System MUST detect when 8 or more messages exit the window (i.e., the 9th exchange pushes at least one earlier exchange out).
- **FR-003**: System MUST generate a summary of approximately 150 tokens for every batch of messages that leaves the window, preserving key decisions made, relevant facts stated, and pending items or open questions.
- **FR-004**: System MUST merge new summaries with any pre-existing summary from previous rounds into a single consolidated summary not exceeding approximately 150 tokens total, giving priority order: facts > pending items > decisions > interaction patterns.
- **FR-005**: System MUST persist each summary in a table named `conversation_summaries` keyed by conversation ID, containing fields for the summary text, creation timestamp, and token estimate.
- **FR-006**: System MUST regenerate the summary only when a new batch of 8 messages enters the window, never on subsequent requests to the same conversation without new exchanges.
- **FR-007**: System MUST include the consolidated summary text in the prompt context sent to the model alongside the active window messages.
- **FR-008**: System MUST emit an event with type `"summarize"` recording conversation ID, number of condensed messages, estimated token count, and creation time whenever a summary is generated.
- **FR-009**: Users MUST be able to query the latest summary for a conversation via a dedicated read endpoint.
- **FR-010**: System MUST handle summarization failure gracefully: on error, retain the current window without degradation and never discard existing data.
- **FR-011**: Events emitted must never contain raw message content, secrets, personal data beyond what is already stored in conversations, or implementation-level details such as model names, token counts used for generation, or internal function call paths.

### Key Entities

- **ConversationSummary**: Represents a persisted condensation of historical messages for a specific conversation. Attributes: conversation ID (unique per row), summary text (up to ~150 tokens, plain language, preserves decisions/facts/pending items, never raw content verbatim), created at timestamp, estimated token count (integer ≥ 0). One row per conversation at any time; replaced only by merge-on-new-batch.
- **SummarizeEvent**: Immutable audit record emitted whenever summarization occurs. Attributes: type `"summarize"`, conversation ID, number of messages condensed, estimated token count, creation timestamp. No raw message content.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: After 10 exchanges, the context presented to the model contains exactly the 8 most recent messages plus one summary object, reducing average prompt size versus keeping all 10 messages by at least 40% measured in character count compared to raw concatenation.
- **SC-002**: A summary generated after 8 messages leave the window has a length between 100 and 200 tokens in approximately 90% of cases.
- **SC-003**: The system emits exactly zero summarize events when fewer than 8 messages have been displaced since the last summarization point.
- **SC-004**: A caller querying a conversation with an active summary receives the latest summary text within 50 ms in 95% of calls under normal load.
- **SC-005**: On summarization failure, at least 99% of chat requests complete successfully using only the active window (no cascading failures caused by bad state).

## Assumptions

- The sliding-window limit of 8 messages matches the value defined by other features; changing it later would require coordination across features.
- The ~150-token target is approximate and controlled by the summarization step; the system does not guarantee exact token counts but targets the range 100–200.
- Persistent storage uses the same database backing conversations; a new entity stores summaries keyed per conversation. Event emission writes to a lightweight logging path already available or introduced by this feature.
- The existing conversation persistence contract is respected; adding summarization adds rows to the summary table but never modifies existing conversation rows.
- The AI model used for summarization is called internally by the service; callers see only the final summary text and the summarize event, never internal prompts.
- Security and privacy rules inherited from other features apply: summaries must not echo raw tool outputs containing credentials or PII; they must remain factual and operational.
