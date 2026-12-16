# Feature Specification: Orçamento de Contexto por Seção (ContextBuilder)

**Feature Branch**: `013-context-section-budget`

**Created**: 2026-12-15

**Status**: Draft

**Input**: User description: "ContextBuilder com orçamento por seção: src/context/context-builder.ts monta o prompt de TODAS as estratégias com teto por seção via env CONTEXT_BUDGET_*: system e mensagens intocáveis, resumo 200, janela 1200 (corta as mais antigas), memórias 300 (corta menor score). Teste: tetos baixos cortam na ordem certa."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Montar o contexto dentro de tetos por seção, em todas as estratégias (Priority: P1)

Um operador ou cliente do chat conversa com o OpsPilot em qualquer estratégia de raciocínio (React, plano e execução e variantes com reflexão). O prompt entregue à estratégia é montado com um orçamento máximo por seção: instruções de sistema e a mensagem atual do usuário são intocáveis; o resumo da conversa tem teto próprio; o histórico recente tem teto próprio; e as memórias relevantes têm teto próprio. Nenhuma seção ultrapassa seu teto, independentemente de quantas mensagens ou memórias existam.

**Why this priority**: É o núcleo da feature. Sem tetos por seção, conversas longas e memórias numerosas inflam o contexto de forma descontrolada, elevando custo e risco de estouro de janela do modelo em todas as estratégias.

**Independent Test**: Executar um turno de chat com uma estratégia qualquer usando resumo, histórico e memórias artificialmente grandes e verificar que o prompt recebido pela estratégia respeita os tetos configurados, mantendo instruções de sistema e pedido atual intactos.

**Acceptance Scenarios**:

1. **Given** um turno com instruções de sistema, resumo, histórico, memórias e pedido atual, **When** o prompt é montado, **Then** cada seção respeita seu teto e o prompt contém todas as seções na ordem canônica (resumo, histórico, memórias, pedido atual) precedidas pelas instruções de sistema da estratégia.
2. **Given** as mesmas entradas e configuração, **When** o prompt é montado para React, plano e execução, React com reflexão ou plano e execução com reflexão, **Then** as regras de orçamento são idênticas para todas as estratégias.
3. **Given** instruções de sistema ou pedido atual maiores que qualquer teto, **When** o prompt é montado, **Then** ambos permanecem completos e intocados.
4. **Given** o mesmo turno repetido com as mesmas entradas, **When** o prompt é montado novamente, **Then** o resultado é idêntico e as entradas originais não são modificadas.

---

### User Story 2 - Cortar excesso na ordem correta, com tetos baixos (Priority: P1)

Para validar o comportamento, o operador configura tetos muito baixos e observa que cada seção cede espaço segundo sua própria regra: o resumo é limitado ao teto; a janela descarta as mensagens mais antigas primeiro, preservando as mais recentes em ordem cronológica; as memórias descartam primeiro as de menor relevância (menor score), preservando as de maior score. Nada é cortado no meio de uma mensagem ou de uma memória.

**Why this priority**: Define a semântica exata dos cortes e evita perda de informação recente ou relevante. É o comportamento verificável que garante previsibilidade ao operador.

**Independent Test**: Montar o prompt com tetos baixos, histórico com mensagens identificáveis por idade e memórias com scores distintos, e verificar exatamente quais itens foram mantidos, descartados ou truncados e em que ordem.

**Acceptance Scenarios**:

1. **Given** um histórico com mais mensagens do que cabe no teto da janela, **When** o prompt é montado, **Then** as mensagens mais antigas são descartadas uma a uma até caber e as remanescentes permanecem na ordem cronológica original.
2. **Given** uma mensagem individual mais antiga que ainda excede o espaço restante, **When** a janela é ajustada, **Then** ela é descartada por inteiro, nunca dividida.
3. **Given** memórias com scores diferentes excedendo o teto, **When** o prompt é montado, **Then** as memórias de menor score são descartadas primeiro até caber, e as de maior score são preservadas na ordenação recebida.
4. **Given** memórias com score empatado, **When** é necessário descartar uma delas, **Then** o descarte é determinístico (a que aparece depois na ordem recebida é removida primeiro).
5. **Given** um resumo maior que o teto do resumo, **When** o prompt é montado, **Then** o resumo é limitado ao teto preservando seu início e sem exceder o limite.
6. **Given** tetos baixos em que uma única memória de maior score não cabe no orçamento, **When** o prompt é montado, **Then** ela é removida e as demais são reavaliadas, podendo a seção de memórias ficar vazia.
7. **Given** uma seção vazia após os cortes, **When** o prompt é montado, **Then** o bloco correspondente é omitido, sem cabeçalhos vazios.

---

### User Story 3 - Ajustar orçamentos sem alterar o código (Priority: P2)

O operador define os tetos de cada seção por configuração de ambiente (`CONTEXT_BUDGET_*`), usando os padrões definidos (resumo 200, janela 1200, memórias 300) quando nada é informado. Valores inválidos não quebram o chat e não desligam os tetos.

**Why this priority**: Permite calibrar custo e retenção por ambiente sem nova entrega, mantendo um comportamento seguro por padrão.

**Independent Test**: Alterar as variáveis de orçamento, montar o prompt e verificar os novos tetos; remover as variáveis e confirmar os padrões; informar valores inválidos e confirmar que os padrões são usados e o turno continua.

**Acceptance Scenarios**:

1. **Given** nenhuma variável de orçamento definida, **When** o prompt é montado, **Then** valem os padrões: resumo 200, janela 1200 e memórias 300 tokens.
2. **Given** variáveis de orçamento definidas com inteiros não negativos, **When** o prompt é montado, **Then** os tetos configurados são aplicados a cada seção.
3. **Given** uma variável com valor negativo, não numérico ou ausente, **When** o prompt é montado, **Then** o padrão daquela seção é usado e o turno não falha.
4. **Given** teto zero para uma seção opcional, **When** o prompt é montado, **Then** a seção correspondente é omitida por completo.

---

### Edge Cases

- Se a mensagem mais recente da janela sozinha exceder o teto da janela, a janela fica vazia; mensagens nunca são fatiadas.
- Se todas as memórias excederem o teto, a seção de memórias é omitida, mas resumo e janela continuam sendo avaliados com seus próprios tetos.
- Se o resumo estiver vazio ou contiver apenas espaços, ele não ocupa orçamento nem gera bloco.
- Se o pedido atual vier vazio, ele permanece intocado e o prompt continua válido para a estratégia.
- Se houver mais seções do que o teto total do prompt, os tetos são independentes por seção; system e pedido atual continuam intocados mesmo que o total ultrapasse a soma dos tetos.
- Memórias duplicadas ou vazias após normalização não consomem orçamento.
- Cortes são sempre feitos por unidade inteira (mensagem, memória), exceto o resumo, que pode ser truncado no final para caber no teto.
- O cálculo de orçamento usa a mesma estimativa de tokens das métricas de contexto atuais, de forma consistente entre prompt montado e breakdown.
- Reflexão e múltiplas chamadas internas de uma estratégia recebem o mesmo prompt orçado; o orçamento não é recalculado nem reduzido a cada chamada.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST assemble the context prompt for every available reasoning strategy through a single shared context-building component, applied identically to React, plan-and-execute, and their reflection variants.
- **FR-002**: System MUST enforce independent token ceilings per section: summary, recent message window, and relevant memories.
- **FR-003**: System MUST apply default ceilings of 200 tokens for summary, 1200 tokens for the message window, and 300 tokens for memories when not configured.
- **FR-004**: System MUST read section ceilings from configurable environment parameters under the `CONTEXT_BUDGET_*` namespace, accepting non-negative integers.
- **FR-005**: System MUST fall back to the default ceiling for any configuration value that is missing, negative, non-integer, or otherwise invalid, without failing the turn.
- **FR-006**: System MUST treat system instructions and the current user request as immutable: they are never truncated, summarized, reordered, or dropped by budgeting.
- **FR-007**: System MUST preserve the canonical prompt order: system instructions, summary, recent history window, relevant memories, current request.
- **FR-008**: System MUST trim the summary to at most its ceiling, preserving the beginning of the text when truncation is required.
- **FR-009**: System MUST fit the history window by discarding oldest messages first, one whole message at a time, until the remaining messages fit the ceiling, preserving the chronological order of the retained messages.
- **FR-010**: System MUST fit memories by discarding lowest-score memories first, one whole memory at a time, until the remaining memories fit the ceiling, preserving higher-score memories preferentially and maintaining received order among retained items.
- **FR-011**: System MUST resolve equal-score memory ties deterministically by discarding the item that appears later in the received order first.
- **FR-012**: System MUST omit any optional section (summary, window, memories) that ends up empty after budgeting, including when its ceiling is zero, without leaving empty headers or separators.
- **FR-013**: System MUST treat budgeting as pure: repeated builds with the same inputs and configuration produce the same prompt and never mutate the input collections.
- **FR-014**: System MUST include automated tests with deterministically low ceilings that verify the exact cut order for summary, history window, and memories, as well as immutability of system and current request.
- **FR-015**: System MUST ensure the context size breakdown reported in chat metrics corresponds to the sections actually included in the budgeted prompt.

### Key Entities *(include if feature involves data)*

- **Orçamento de Contexto**: conjunto de tetos em tokens estimados para resumo, janela de mensagens e memórias, com padrões e sobreposição por configuração de ambiente.
- **Seção de Contexto**: cada bloco do prompt (instruções de sistema, resumo, janela recente, memórias, pedido atual), com sua regra de imutabilidade ou corte.
- **Mensagem da Janela**: mensagem de usuário ou assistente com posição cronológica; unidade indivisível de descarte (mais antiga primeiro).
- **Memória Relevante**: fato recuperado com score de relevância; unidade indivisível de descarte (menor score primeiro, empate pelo fim da ordem recebida).
- **Resumo da Conversa**: texto único que precede a janela e pode ser truncado ao final para respeitar seu teto.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% dos prompts montados em testes com tetos variados respeitam cada teto de seção (resumo ≤ teto, janela ≤ teto, memórias ≤ teto), sem exceção.
- **SC-002**: 100% dos casos com tetos baixos preservam as mensagens mais recentes e as memórias de maior score na ordem esperada, descartando exatamente os itens excedentes.
- **SC-003**: 100% dos turnos com qualquer estratégia registrada (incluindo variantes com reflexão) usam o mesmo prompt orçado, sem divergência entre estratégias.
- **SC-004**: Instruções de sistema e pedido atual permanecem byte a byte idênticos em 100% dos cenários, mesmo quando excedem os tetos.
- **SC-005**: O breakdown de contexto reportado coincide com o tamanho estimado das seções efetivamente incluídas no prompt em 100% dos turnos.
- **SC-006**: Valores inválidos ou ausentes de configuração resultam nos padrões em 100% dos casos, com zero falhas de turno atribuídas à configuração.

## Assumptions

- A estimativa de tokens é a mesma já usada nas métricas de contexto (aprox. 1 token a cada 4 caracteres, arredondado para cima por item), garantindo consistência entre orçamento e breakdown.
- O teto de resumo define o máximo de tokens estimados do texto do resumo; quando excedido, o excedente é removido do final do texto, preservando o início.
- O teto da janela se refere à soma estimada dos conteúdos das mensagens; os rótulos de papel e cabeçalhos de bloco não são contados no orçamento, coerente com o breakdown atual.
- O teto de memórias se aplica aos fatos normalizados (trim e descarte de vazios) e usa o score de relevância já produzido pela recuperação de memórias.
- As variáveis de ambiente seguem o prefixo `CONTEXT_BUDGET_` por seção (resumo, janela e memórias), com nomes padronizados definidos no planejamento; valores inválidos caem no padrão sem erro.
- Estratégias e ferramentas internas não alteram o prompt orçado; reflexão reutiliza o mesmo objetivo já montado.
- O comportamento existente de persistência de conversa, sumarização e métricas é preservado, apenas passando a consumir o prompt orçado.
- Textos vazios ou compostos apenas por espaços em seções opcionais não são considerados conteúdo e não geram bloco.
