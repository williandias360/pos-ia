# Feature Specification: Instrumentação de Contexto e Tokens

**Feature Branch**: `011-context-token-metrics`

**Created**: 2026-12-14

**Status**: Draft

**Input**: User description: "Instrumente a medição de contexto: src/context/tokens.ts com estimateTokens (chars/4) e o usage real do LangChain; métricas do /chat com prompttokens real e contextBreakdown estimado por fontes; conversa-longa.sh imprime o promptTokens por turno. Com testes."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Saber o consumo real de prompt em cada turno (Priority: P1)

Um operador ou cliente do OpsPilot envia uma mensagem ao chat e recebe, junto com a resposta, a quantidade real de tokens de prompt consumida pelo provedor naquele turno. O valor serve para acompanhar custo e crescimento de contexto sem depender de estimativas.

**Why this priority**: O consumo real é a fonte de verdade para custo e limite de contexto. Sem ele, qualquer análise de contexto fica baseada apenas em aproximações.

**Independent Test**: Executar um turno de chat com um modelo determinístico que reporte usage real e verificar que `metrics.promptTokens` corresponde à soma dos tokens de entrada reportados em todas as chamadas do turno. Repetir com um modelo que não reporte usage e verificar que o valor é nulo, sem fallback estimado.

**Acceptance Scenarios**:

1. **Given** um turno com uma única chamada ao modelo que reporta 100 tokens de entrada, **When** o chat responde com sucesso, **Then** `metrics.promptTokens` é `100`.
2. **Given** um turno com várias chamadas ao modelo reportando 40 e 60 tokens de entrada, **When** o chat responde, **Then** `metrics.promptTokens` é `100`, somando todas as chamadas do turno.
3. **Given** um turno em que nenhuma chamada reporta usage válido, **When** o chat responde, **Then** `metrics.promptTokens` é `null` e nenhuma estimativa é usada como substituta.
4. **Given** um turno em que apenas parte das chamadas reporta usage, **When** o chat responde, **Then** `metrics.promptTokens` soma somente os valores reportados e não inventa valores para as chamadas sem usage.
5. **Given** dois turnos concorrentes com consumos diferentes, **When** ambos respondem, **Then** cada resposta contém apenas o consumo do próprio turno.

---

### User Story 2 - Entender quais fontes compõem o contexto (Priority: P2)

Um operador quer saber quanto do contexto vem das instruções de sistema, do histórico da conversa, das memórias recuperadas e do pedido atual. Ele recebe uma estimativa por fonte, além do total, para identificar o que está inflando o contexto e orientar ajustes.

**Why this priority**: O consumo real informa o total, mas não mostra a origem. A quebra por fontes permite agir sobre histórico, memórias ou instruções sem tentar adivinhar.

**Independent Test**: Executar um turno com system prompt, histórico, memórias e mensagem de tamanhos conhecidos e verificar que cada campo do breakdown é igual à estimativa por caracteres da fonte correspondente e que o total é a soma exata dos campos.

**Acceptance Scenarios**:

1. **Given** um turno com apenas um pedido atual de 40 caracteres e sem histórico, memórias ou instruções de sistema, **When** o chat responde, **Then** `contextBreakdown.request` é `10`, os demais campos são `0` e `total` é `10`.
2. **Given** um turno com histórico, memórias, instruções de sistema e pedido atual, **When** o chat responde, **Then** cada fonte é estimada separadamente e `total` é a soma dos quatro valores.
3. **Given** um turno sem histórico, sem memórias ou sem instruções de sistema, **When** o chat responde, **Then** os campos ausentes aparecem como `0`, nunca omitidos.
4. **Given** os mesmos textos de entrada, **When** o turno é repetido, **Then** o breakdown é idêntico, pois a estimativa é determinística.
5. **Given** uma fonte com texto vazio, **When** o breakdown é calculado, **Then** a estimativa daquela fonte é `0`.
6. **Given** qualquer resposta de sucesso, **When** o cliente inspeciona `contextBreakdown`, **Then** encontra apenas números inteiros, sem prompt, fatos, mensagens ou conteúdo de ferramentas.

---

### User Story 3 - Acompanhar o crescimento do contexto em uma conversa longa (Priority: P3)

Um operador executa um script de conversa longa contra o chat e vê, turno a turno, o `promptTokens` retornado. Assim ele observa na prática como o contexto cresce e quando a janela de histórico começa a limitar o consumo.

**Why this priority**: É a forma mais direta de validar a instrumentação de ponta a ponta e de investigar incidentes de contexto em uma conversa real, sem montar chamadas manuais.

**Independent Test**: Com o servidor no ar, executar o script com três turnos e verificar que ele mantém a mesma conversa, imprime exatamente uma linha por turno com o `promptTokens` e termina com sucesso.

**Acceptance Scenarios**:

1. **Given** o servidor de chat disponível, **When** o script é executado com a configuração padrão, **Then** ele realiza a quantidade configurada de turnos na mesma conversa e imprime uma linha por turno contendo o `promptTokens`.
2. **Given** um turno cuja resposta não possui usage real, **When** o script imprime o turno, **Then** exibe `n/a` para aquele turno e continua os turnos seguintes.
3. **Given** servidor inacessível, resposta HTTP diferente de `200`, JSON inválido, `conversationId` ausente ou `metrics.promptTokens` ausente, **When** o script executa, **Then** imprime um erro em stderr e termina com código diferente de zero.
4. **Given** uma quantidade de turnos inválida, **When** o script executa, **Then** termina com erro antes de enviar qualquer requisição.
5. **Given** uma URL base configurada, **When** o script executa, **Then** usa essa URL; sem configuração, usa `http://localhost:3000`.
6. **Given** a execução do script, **When** ele termina, **Then** não leu `.env`, não imprimiu segredos e não exigiu configuração além da URL base e da quantidade de turnos.

---

### Edge Cases

- Texto vazio estima `0` tokens; textos de 1 a 4 caracteres estimam `1`; 5 a 8 caracteres estimam `2`; o arredondamento é sempre para cima.
- Texto com acentos, quebras de linha, espaços internos ou conteúdo muito longo é estimado sem lançar exceção.
- O provedor reporta `0` tokens de prompt: `0` é um valor real válido e não deve virar `null`.
- O provedor reporta valor negativo, fracionário, `NaN` ou tipo não numérico: o valor é ignorado; se nenhum valor válido restar, `promptTokens` é `null`.
- O usage chega pelo metadado da mensagem ou pelo resultado da chamada: a mesma chamada nunca é contada duas vezes.
- Em streaming, o usage final prevalece e não é somado a cada evento intermediário.
- Turnos com iteração de ferramentas, planejamento, execução de passos, reflexão ou regeneração somam o prompt de todas as chamadas do turno.
- Estratégia sem chamadas ao modelo ou sem instruções de sistema: `promptTokens` pode ser `null` e `contextBreakdown.system` é `0`.
- Histórico maior que a janela carregada: somente as mensagens efetivamente enviadas ao turno entram na estimativa de histórico.
- Memórias recuperadas mas descartadas por estarem vazias após trim não entram na estimativa de memórias.
- Mensagem do usuário com espaços nas extremidades: a estimativa usa a mensagem já normalizada.
- Duas requisições simultâneas não misturam usage, breakdown ou estado de conversa.
- O script é interrompido no meio: termina sem declarar sucesso e sem continuar turnos pendentes.
- `jq` não está instalado: o script falha com mensagem clara em stderr.
- A primeira resposta não traz `conversationId`: o script falha e não tenta criar uma conversa paralela.

## Requirements *(mandatory)*

### Functional Requirements

**Estimativa de tokens**

- **FR-001**: O sistema MUST oferecer uma função pura de estimativa de tokens a partir de texto, usando a razão de 4 caracteres por token e arredondamento para cima; texto vazio MUST estimar `0`.
- **FR-002**: A estimativa MUST ser determinística e não depender de rede, modelo, relógio ou estado global.
- **FR-003**: A estimativa MUST aceitar qualquer texto, incluindo acentos, quebras de linha e textos longos, sem lançar exceção.
- **FR-004**: Todas as fontes do breakdown MUST reutilizar a mesma função de estimativa, sem duplicar a fórmula.

**Coleta de usage real**

- **FR-005**: O sistema MUST coletar o usage real reportado pelo runtime de agentes e pelo provedor para cada chamada de modelo do turno, aceitando tanto o metadado de usage da mensagem quanto o token usage do resultado da chamada.
- **FR-006**: O sistema MUST somar os tokens de prompt (entrada) de todas as chamadas do turno, incluindo iterações de ferramentas, planejamento, execução de passos, reflexão e regeneração.
- **FR-007**: O sistema MUST NOT estimar `promptTokens` nem usar o breakdown como fallback; se nenhuma chamada reportar usage válido, `promptTokens` MUST ser `null`.
- **FR-008**: Chamadas sem usage MUST contribuir com `0`; valores inválidos, negativos, fracionários ou não numéricos MUST ser ignorados.
- **FR-009**: Cada chamada MUST contribuir no máximo uma vez, mesmo em streaming ou com múltiplos eventos de finalização.
- **FR-010**: A coleta MUST ser isolada por turno e por requisição, sem vazamento entre execuções concorrentes.

**Métricas do chat**

- **FR-011**: A resposta `200` do chat MUST manter `answer`, `trace`, `conversationId` e os campos já existentes de `metrics`: `llmCalls`, `latencyMs` e `historyMessages`.
- **FR-012**: `metrics` MUST incluir `promptTokens` como inteiro maior ou igual a `0`, ou `null` quando não houver usage real.
- **FR-013**: `metrics` MUST incluir `contextBreakdown` com os campos `system`, `history`, `memories`, `request` e `total`, todos inteiros maiores ou iguais a `0`.
- **FR-014**: `contextBreakdown.total` MUST ser a soma exata dos campos `system`, `history`, `memories` e `request`.
- **FR-015**: O breakdown MUST ser calculado a partir do contexto efetivamente montado para o turno, antes da execução da estratégia.
- **FR-016**: A resposta MUST NOT incluir texto do prompt, fatos de memória, mensagem do usuário, saída de ferramentas, segredos ou qualquer conteúdo bruto; somente contagens.
- **FR-017**: Respostas de erro MUST manter os contratos existentes e MUST NOT ganhar as novas métricas.

**Breakdown por fontes**

- **FR-018**: `system` MUST estimar as instruções de sistema da etapa principal da estratégia selecionada; quando não houver instruções, MUST ser `0`.
- **FR-019**: `history` MUST estimar somente o conteúdo bruto das mensagens de histórico carregadas para o turno, respeitando a janela de histórico existente.
- **FR-020**: `memories` MUST estimar somente os fatos efetivamente recuperados e injetados no prompt, após trim e descarte de fatos vazios.
- **FR-021**: `request` MUST estimar somente a mensagem atual já normalizada.
- **FR-022**: O breakdown MUST excluir rótulos, separadores, schemas de ferramentas e instruções auxiliares de etapas não representadas; essas diferenças ficam cobertas pelo `promptTokens` real.
- **FR-023**: Em estratégias com múltiplas etapas ou reflexão, instruções auxiliares de crítico, planejador, replanejador ou executor MAY ser omitidas do breakdown; a diferença para o consumo real MUST ser aceita como limitação documentada.
- **FR-024**: O breakdown MUST ser estável para os mesmos textos de entrada e independente de ordem de execução ou concorrência.

**Script de conversa longa**

- **FR-025**: O repositório MUST incluir o script `scripts/conversa-longa.sh`, executável, que conduz uma conversa de múltiplos turnos no chat reutilizando o mesmo `conversationId`.
- **FR-026**: O script MUST imprimir em stdout uma linha por turno no formato `turno <n>: promptTokens=<valor>`; quando `promptTokens` for `null`, MUST imprimir `n/a` no lugar do valor.
- **FR-027**: O script MUST usar `BASE_URL` com padrão `http://localhost:3000` e `TURNS` com padrão `8`, aceitando apenas inteiro maior ou igual a `1`.
- **FR-028**: O script MUST falhar com mensagem em stderr e código de saída diferente de zero para servidor inacessível, resposta diferente de `200`, JSON inválido, `conversationId` ausente ou `metrics.promptTokens` ausente.
- **FR-029**: O script MUST NOT ler `.env`, imprimir segredos ou exigir configuração além de `BASE_URL` e `TURNS`.
- **FR-030**: O script MUST enviar um `userId` consistente entre os turnos e mensagens distintas que façam o histórico crescer.
- **FR-031**: O script MUST ser compatível com bash, usar `set -euo pipefail` e verificar a dependência de `jq` com erro claro.
- **FR-032**: Informações auxiliares, como o `conversationId`, MAY ser impressas em stderr, mas stdout MUST conter exatamente uma linha por turno.

**Testes, compatibilidade e segurança**

- **FR-033**: A estimativa MUST ter testes unitários cobrindo texto vazio, limites de arredondamento, acentos, quebras de linha e textos longos.
- **FR-034**: O breakdown MUST ter testes cobrindo ausência de fontes, cada fonte isolada, combinação de fontes e igualdade do total.
- **FR-035**: As métricas do chat MUST ter testes de integração com modelo fake que reporte usage real, múltiplas chamadas, usage ausente, usage parcial e requisições concorrentes.
- **FR-036**: O script MUST ter teste automatizado que o execute contra um servidor local de teste e verifique uma linha por turno, o caso `n/a` e as falhas de contrato.
- **FR-037**: A implementação MUST NOT alterar arena, bench, CLIs, MCP, persistência de conversas ou comportamento de recall.
- **FR-038**: `npm run typecheck` e `npm test` MUST permanecer verdes.
- **FR-039**: Nenhum segredo MUST ser commitado; `.env` MUST NOT ser lido por código de produção além do carregamento já existente nos scripts npm.
- **FR-040**: A mudança de contrato MUST ser aditiva: clientes que ignoram os novos campos MUST continuar funcionando.

### Key Entities *(include if feature involves data)*

- **TokenEstimate**: estimativa inteira de tokens de um texto, calculada por caracteres divididos por quatro e arredondada para cima; texto vazio resulta em zero.
- **TokenUsage**: consumo real de tokens de prompt de um turno, somado a partir das chamadas ao modelo; pode ser nulo quando o provedor não reporta usage.
- **ContextBreakdown**: quebra estimada do contexto por fonte (`system`, `history`, `memories`, `request`) e o `total` como soma das fontes.
- **ChatMetrics**: métricas públicas do chat; mantém `llmCalls`, `latencyMs` e `historyMessages` e adiciona `promptTokens` e `contextBreakdown`.
- **LongConversationRun**: execução do script de conversa longa; contém URL base, quantidade de turnos, `conversationId` reutilizado e o `promptTokens` observado em cada turno.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% das respostas `200` do chat incluem `promptTokens` e `contextBreakdown` com tipos válidos, mantendo os campos de métricas já existentes.
- **SC-002**: Em um turno controlado com chamadas reportando 40 e 60 tokens de entrada, `promptTokens` é `100` em 100% das execuções.
- **SC-003**: Em um turno sem usage reportado, `promptTokens` é `null` em 100% das execuções, sem substituição por estimativa.
- **SC-004**: Para textos de tamanho conhecido, cada campo do breakdown é igual ao teto da divisão do número de caracteres por quatro e `total` é a soma exata dos campos em 100% dos casos.
- **SC-005**: 100% dos breakdowns contêm apenas inteiros, sem texto de prompt, fatos, mensagens ou saídas de ferramentas.
- **SC-006**: Com `TURNS=N`, o script imprime exatamente `N` linhas de turno em stdout e termina com sucesso; com `TURNS` inválido, termina com erro sem enviar requisições.
- **SC-007**: Com servidor inacessível ou resposta fora do contrato, o script termina com código diferente de zero e mensagem clara em stderr.
- **SC-008**: Dez turnos concorrentes não produzem contaminação cruzada; cada `promptTokens` corresponde somente ao usage do próprio turno.
- **SC-009**: A estimativa retorna `0` para texto vazio, `1` para 1 a 4 caracteres, `2` para 5 a 8 caracteres e `3` para 9 a 12 caracteres.
- **SC-010**: `npm run typecheck` e `npm test` permanecem verdes, sem novos arquivos em `data/` durante a suíte.

## Assumptions

- `estimateTokens` usa o comprimento textual em caracteres, arredondado para cima após dividir por quatro; espaços, acentos e quebras de linha contam como caracteres.
- `promptTokens` significa tokens de entrada/prompt, não tokens de saída nem total de tokens.
- O usage real pode não estar disponível dependendo do provedor ou do modelo; `null` é um resultado esperado e não um erro.
- As fontes do breakdown são instruções de sistema, histórico, memórias e pedido atual. Rótulos, separadores e schemas de ferramentas ficam fora da estimativa e aparecem apenas no `promptTokens` real.
- O histórico continua limitado à janela existente de 12 mensagens; somente as mensagens carregadas para o turno entram na estimativa.
- Somente fatos efetivamente recuperados e injetados entram em `memories`; fatos vazios ou descartados não contam.
- `system` representa as instruções da etapa principal da estratégia selecionada; instruções auxiliares de reflexão, planejamento e execução podem não ser somadas no breakdown.
- O breakdown é uma aproximação para orientação operacional; o `promptTokens` real é a referência para custo e limite de contexto.
- As métricas são retornadas apenas na resposta do chat; não são persistidas, não ganham endpoint próprio e não são adicionadas a arena, bench ou MCP.
- O script fica em `scripts/conversa-longa.sh`, usa bash e `jq`, e assume que o servidor de chat já está em execução.
- O script usa um `userId` fixo de demonstração e obtém o `conversationId` da primeira resposta para reutilizá-lo nos turnos seguintes.
- Não há autenticação nova; o `userId` continua confiado ao chamador, como nas features anteriores.
- A mudança no contrato do chat é aditiva; clientes que já consomem `answer`, `trace`, `conversationId` e as métricas antigas continuam funcionando.
- Os testes usam modelos e servidores determinísticos locais, sem acesso de rede a provedores externos.
- Nenhuma migração de schema ou alteração na persistência de conversas é necessária.
