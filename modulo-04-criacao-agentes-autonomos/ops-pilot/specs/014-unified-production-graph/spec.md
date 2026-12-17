# Feature Specification: Grafo Unificado de Produção

**Feature Branch**: `014-unified-production-graph`

**Created**: 2026-12-15

**Status**: Draft

**Input**: User description: "Grafo unificado: production-graph.ts: nós contexto, roteador, as 3 estratégias como nos e resposta. Roteador: withStructuredOutput (route, reason); tabela no prompt; evento \"route\" e campo node em todo evento de trace. /chat: strategy opcional (se vier, é override no trace)"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Roteamento automático para a estratégia adequada (Priority: P1)

Um cliente do `/chat` envia apenas a mensagem, sem escolher estratégia. O grafo unificado monta o contexto orçado do turno, consulta o roteador para escolher entre ReAct, Plan-and-Execute e Reflexão com base no pedido e no contexto, executa somente a estratégia escolhida e devolve a resposta final com trace e métricas.

**Why this priority**: É o valor central da feature: um único fluxo de produção decide a abordagem de raciocínio sem exigir que o cliente conheça as estratégias internas.

**Independent Test**: Executar um turno de chat com modelos roteirizados e estratégias fake determinísticas, sem rede, verificando a ordem das etapas do grafo, a estratégia escolhida e o resultado final.

**Acceptance Scenarios**:

1. **Given** uma requisição `/chat` sem `strategy`, **When** o roteador escolhe `react`, **Then** apenas o nó ReAct é executado, a resposta final vem do nó de resposta e o trace registra a rota escolhida e sua justificativa.
2. **Given** a mesma entrada sem `strategy`, **When** o roteador escolhe `planExecute` ou `reflect`, **Then** somente o nó correspondente é executado e os eventos do trace ficam associados a esse nó.
3. **Given** um turno concluído, **When** o cliente inspeciona a resposta, **Then** ela contém resposta, trace, métricas e identificador da conversa conforme o contrato atual do `/chat`.
4. **Given** duas requisições com o mesmo pedido e as mesmas respostas roteirizadas, **When** ambas executam, **Then** escolha de rota, trace e resultado são idênticos.

---

### User Story 2 - Roteador estruturado com tabela de estratégias (Priority: P1)

O roteador recebe um prompt contendo uma tabela que descreve quando usar cada uma das três estratégias e devolve uma decisão estruturada com `route` e `reason`. A decisão vira um evento `route` no trace, com justificativa legível, e a chamada do roteador entra nas métricas do turno.

**Why this priority**: A qualidade e a auditabilidade do roteamento dependem de uma decisão explícita, validada e registrada, não de texto livre do modelo.

**Independent Test**: Inspecionar o prompt montado para o roteador e simular respostas estruturadas válidas e inválidas do modelo, verificando validação, evento `route`, métricas e comportamento de fallback.

**Acceptance Scenarios**:

1. **Given** o prompt do roteador, **When** ele é montado, **Then** contém uma tabela com as três estratégias (ReAct, Plan-and-Execute e Reflexão), com descrição de quando usar cada uma e o formato esperado de decisão.
2. **Given** uma resposta estruturada `{ route, reason }` com rota válida e justificativa não vazia, **When** o roteador conclui, **Then** o trace recebe um evento `route` com a rota escolhida, a justificativa e o nó `roteador`.
3. **Given** que a rota devolvida não pertence às três estratégias ou que a saída estruturada é inválida, **When** o roteador falha em decidir, **Then** o grafo usa `react` como fallback e registra um evento `route` indicando o fallback, sem executar estratégia fora da tabela.
4. **Given** um turno com roteador, **When** as métricas são inspecionadas, **Then** a chamada do roteador é contabilizada nas chamadas de LLM, na latência e no uso de tokens do turno.
5. **Given** a mesma decisão simulada duas vezes, **When** o prompt do roteador é gerado novamente, **Then** a tabela e o formato permanecem determinísticos.

---

### User Story 3 - Trace auditável com campo `node` em todo evento (Priority: P2)

Todo evento do trace produzido pelo grafo unificado identifica qual nó o originou, permitindo reconstruir o caminho percorrido entre contexto, roteador, estratégia executada e resposta. O novo evento `route` convive com os tipos existentes (`thought`, `action`, `observation`, `plan`, `critique`, `answer`).

**Why this priority**: Sem identificar a origem de cada evento, não é possível auditar o roteamento nem distinguir eventos do roteador, da estratégia e da resposta final.

**Independent Test**: Executar o grafo com roteador e estratégia fake e verificar que todos os eventos retornados têm `node` preenchido, que o evento `route` tem os campos esperados e que a formatação é determinística.

**Acceptance Scenarios**:

1. **Given** um turno com rota `react`, **When** o trace é inspecionado, **Then** o evento `route` tem `node: "roteador"`, os eventos da estratégia têm `node: "react"` e o evento final de resposta tem `node: "resposta"`.
2. **Given** um turno com rota `planExecute` ou `reflect`, **When** o trace é inspecionado, **Then** todos os eventos da estratégia carregam o nome do nó executado (`planExecute` ou `reflect`).
3. **Given** qualquer turno concluído, **When** o trace é validado, **Then** nenhum evento tem `node` ausente ou vazio e existe exatamente um evento `answer` final.
4. **Given** os mesmos eventos, **When** o trace é formatado duas vezes, **Then** a saída é idêntica caractere a caractere e exibe o nó e a rota/justificativa do evento `route`.
5. **Given** uma estratégia que internamente produz um evento `answer`, **When** o grafo consolida o trace, **Then** há apenas um evento `answer`, originado pelo nó de resposta.

---

### User Story 4 - Override explícito de estratégia pelo `/chat` (Priority: P2)

Um operador pode informar `strategy` no corpo do `/chat` para forçar uma estratégia específica. Quando o campo vem preenchido, o roteador não decide a rota; a execução usa a estratégia informada e o trace registra que houve override. Quando o campo é omitido, o roteador decide normalmente.

**Why this priority**: Preserva o controle manual para depuração e operação, sem quebrar o fluxo automático padrão.

**Independent Test**: Enviar requisições com e sem `strategy`, com estratégia válida, desconhecida e vazia, verificando quem escolhe a rota, qual nó executa, o evento `route` e os status HTTP.

**Acceptance Scenarios**:

1. **Given** uma requisição sem `strategy`, **When** o `/chat` executa, **Then** o campo não assume `react` por padrão e o roteador escolhe a rota.
2. **Given** uma requisição com `strategy` válida (por exemplo, `plan-and-execute`), **When** o `/chat` executa, **Then** o roteador não é chamado para decidir, somente a estratégia informada roda e o trace registra um evento `route` de override com a rota e o nó `roteador`.
3. **Given** uma requisição com `strategy` desconhecida, **When** o `/chat` valida a entrada, **Then** responde `422` com a lista de estratégias válidas e nenhuma estratégia é executada.
4. **Given** uma requisição com `strategy` vazia ou apenas espaços, **When** o `/chat` valida a entrada, **Then** responde `400` com problema de validação no campo `strategy`.
5. **Given** uma requisição com override e com `reflect: true`, **When** a estratégia é resolvida, **Then** a reflexão é aplicada no máximo uma vez, sem duplicar a camada.

---

### User Story 5 - Contexto único e orçado para roteador e estratégia (Priority: P2)

O nó de contexto monta o contexto do turno uma única vez, respeitando os tetos por seção já existentes (resumo, janela de histórico, memórias e pedido atual), e o resultado alimenta o roteamento e a estratégia escolhida, sem recortes divergentes entre etapas.

**Why this priority**: O grafo unificado não pode reintroduzir crescimento descontrolado de contexto nem divergência entre o que o roteador vê e o que a estratégia vê.

**Independent Test**: Executar o grafo com resumo, histórico e memórias grandes e tetos baixos, verificando que o contexto montado no nó `contexto` respeita os tetos e é o mesmo insumo para roteador e estratégia.

**Acceptance Scenarios**:

1. **Given** um turno com as mesmas entradas e configuração de orçamento, **When** o grafo executa, **Then** o nó de contexto monta o prompt uma vez e o roteador e a estratégia escolhida recebem o mesmo contexto orçado.
2. **Given** tetos baixos, **When** o contexto é montado, **Then** as regras de corte existentes são aplicadas (resumo truncado no final, janela descarta as mensagens mais antigas, memórias descartam menor score) e system/pedido atual permanecem intocados.
3. **Given** um turno concluído, **When** as métricas de contexto são inspecionadas, **Then** o breakdown reflete as seções efetivamente usadas e permanece coerente com a estratégia escolhida.

---

### Edge Cases

- Resposta do roteador sem `reason`, com `reason` vazio ou com rota fora da tabela: usar fallback `react` e registrar evento `route` com motivo de fallback.
- Falha do modelo no roteador (erro de rede, timeout interno ou saída não estruturada): usar fallback `react` e registrar o evento de rota correspondente, mantendo o turno controlado.
- `strategy` informado com nome de estratégia refletida já prefixada: não aplicar reflexão duas vezes.
- `strategy` desconhecida: responder `422` antes de montar contexto ou chamar o roteador/estratégia.
- `strategy` ausente, `null` ou tipo inválido: ausente segue o roteador; tipo inválido ou texto vazio gera `400`.
- Estratégia escolhida produz eventos sem `node` (ex.: contrato legado): o grafo atribui o nó da estratégia a todos os eventos antes de devolver o trace.
- Estratégia escolhida lança erro de domínio ou excede o timeout do `/chat`: preservar o tratamento de erros existente (`422`, `504`, `500`), sem expor detalhes internos.
- Histórico vazio, ausência de memórias ou ausência de resumo: contexto válido para o roteador e para qualquer estratégia, sem blocos vazios.
- Roteador escolhe a mesma estratégia que seria fallback: ainda assim o evento `route` registra a decisão real do roteador, não um fallback.
- Evento `route` com justificativa multilinha: formatação do trace continua determinística e legível.
- Duas requisições concorrentes: cada turno mantém seu próprio contexto, rota, trace e métricas, sem estado compartilhado.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST disponibilizar um grafo unificado de produção (módulo `production-graph.ts`) composto pelos nós de contexto, roteador, três estratégias (ReAct, Plan-and-Execute e Reflexão) e resposta, executados em sequência até a resposta final.
- **FR-002**: O nó de contexto MUST montar o contexto do turno uma única vez usando o orçamento por seção existente, antes do roteamento, e disponibilizá-lo ao roteador e à estratégia escolhida.
- **FR-003**: O roteador MUST usar saída estruturada com os campos `route` e `reason`, validando que a rota pertence ao conjunto das três estratégias e que a justificativa não é vazia.
- **FR-004**: O prompt do roteador MUST conter uma tabela com as três estratégias e critérios de quando usar cada uma, além do formato esperado da decisão, de forma determinística.
- **FR-005**: Em caso de saída inválida, rota desconhecida, justificativa vazia ou falha na chamada do roteador, o sistema MUST usar `react` como estratégia de fallback e registrar no trace que houve fallback.
- **FR-006**: O sistema MUST registrar no trace um evento do tipo `route` contendo a rota escolhida, a justificativa (`reason`) e o nó de origem, tanto para decisão do roteador quanto para override manual ou fallback.
- **FR-007**: Todo evento de trace produzido pelo grafo unificado MUST conter o campo `node` preenchido com o identificador do nó que o originou (`contexto`, `roteador`, `react`, `planExecute`, `reflect` ou `resposta`), sem eventos com `node` ausente ou vazio.
- **FR-008**: O sistema MUST consolidar o trace com exatamente um evento `answer` final, originado pelo nó `resposta`, retendo os demais eventos da estratégia com o nó correspondente.
- **FR-009**: A formatação do trace MUST continuar determinística e passar a exibir o nó de cada evento e, para eventos `route`, a rota e a justificativa.
- **FR-010**: As chamadas do roteador MUST ser contabilizadas nas métricas do turno (chamadas de LLM, latência e tokens quando reportados), somadas às chamadas da estratégia executada.
- **FR-011**: O endpoint `/chat` MUST tratar `strategy` como campo opcional, sem valor padrão, de modo que sua ausência faça o roteador escolher a estratégia.
- **FR-012**: Quando `strategy` for informado no `/chat`, o sistema MUST usá-lo como override da decisão do roteador, sem chamada do roteador para decidir a rota, registrando no trace um evento `route` de override com o nó `roteador`.
- **FR-013**: Quando `strategy` for desconhecido, o `/chat` MUST responder `422` com a lista de estratégias válidas, sem executar contexto, roteador ou estratégia; valores vazios, só com espaços ou de tipo inválido MUST responder `400`.
- **FR-014**: O sistema MUST preservar a aplicação de reflexão sem duplicação quando o override e `reflect: true` apontarem para uma estratégia já refletida.
- **FR-015**: O sistema MUST preservar o contrato de sucesso do `/chat` (`200` com `answer`, `trace`, `metrics` e `conversationId`) e os tratamentos existentes de conversa inexistente, timeout e erro interno.
- **FR-016**: O sistema MUST preservar o comportamento existente de persistência de conversa, resumo, recuperação de memórias, aprendizado e métricas de contexto, agora executado a partir do grafo unificado.
- **FR-017**: O sistema MUST garantir determinismo: as mesmas entradas, respostas roteirizadas e configuração produzem a mesma rota, o mesmo trace formatado e as mesmas métricas de contagem.
- **FR-018**: O sistema MUST incluir testes determinísticos, sem rede e sem banco, cobrindo roteamento válido, tabela no prompt, fallback, evento `route`, campo `node`, consolidação do `answer`, override, erros de validação e contexto orçado.

### Key Entities *(include if feature involves data)*

- **Grafo de Produção**: fluxo unificado de um turno com os nós `contexto`, `roteador`, três nós de estratégia (`react`, `planExecute`, `reflect`) e `resposta`.
- **Decisão de Rota**: resultado do roteamento com `route` (uma das três estratégias), `reason` (justificativa não vazia) e origem (decisão do roteador, override manual ou fallback).
- **Evento de Trace**: evento de raciocínio existente (`thought`, `action`, `observation`, `plan`, `critique`, `answer`) ou novo tipo `route`; todos carregam `node` obrigatório; eventos `route` carregam também `route` e `reason`.
- **Requisição de Chat**: corpo do `/chat` com `message` obrigatória, `strategy` opcional sem padrão, `reflect`, `userId` e `conversationId` opcionais.
- **Resultado do Turno**: resposta final, trace consolidado com nós, métricas (incluindo roteador e uso de tokens), breakdown de contexto e identificador da conversa.
- **Contexto Orçado**: insumo único do turno produzido pelo nó de contexto com resumo, janela recente, memórias e pedido atual dentro dos tetos configurados.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% dos turnos sem `strategy` executam exatamente um nó de estratégia, escolhido pelo roteador, e retornam resposta, trace e métricas.
- **SC-002**: 100% dos traces retornados pelo grafo unificado têm `node` preenchido em todos os eventos, exatamente um evento `route` por turno e exatamente um evento `answer` final.
- **SC-003**: 100% das requisições com `strategy` válido registram override no trace e realizam zero chamadas de decisão ao roteador.
- **SC-004**: 100% das saídas inválidas do roteador resultam em fallback `react` registrado no trace, sem executar estratégia fora da tabela.
- **SC-005**: O prompt do roteador contém as três estratégias em tabela em 100% dos turnos, e a formatação do trace é idêntica caractere a caractere para os mesmos eventos.
- **SC-006**: 100% dos turnos mantêm o contexto dentro dos tetos por seção configurados, com system e pedido atual intactos e breakdown coerente.
- **SC-007**: Requisições inválidas continuam retornando `400` para validação e `422` para estratégia desconhecida, sem executar estratégia alguma.

## Assumptions

- As três estratégias roteáveis são ReAct, Plan-and-Execute e Reflexão; a rota de Reflexão usa a camada existente `withReflection` sobre ReAct como variante padrão, e `reflect:plan-and-execute` permanece aceito como override explícito quando informado.
- As métricas e o breakdown de contexto preservam os campos e cálculos atuais; a chamada do roteador é somada às métricas do turno, e o breakdown de `system` continua referente à instrução principal da estratégia escolhida.
- O fallback do roteador é sempre a estratégia `react`, por ser a estratégia base mais simples e já existente.
- Os nomes de nó usados no campo `node` são estáveis: `contexto`, `roteador`, `react`, `planExecute`, `reflect` e `resposta`.
- O campo `reflect` do `/chat` continua aceito para compatibilidade e aplica reflexão à estratégia selecionada quando verdadeiro, sem decorar duas vezes uma estratégia já refletida.
- A persistência de conversa, o resumo, o recall de memórias, o agendamento de aprendizado e o timeout de 180 segundos permanecem inalterados no comportamento, apenas orquestrados pelo grafo unificado.
- Arena, bench, MCP e demais consumidores diretos das estratégias fora do `/chat` não passam a usar o roteador nesta entrega; o campo `node` é garantido no fluxo do grafo unificado e nos contratos compartilhados de trace.
- O prompt do roteador e a tabela de estratégias são determinísticos e não dependem de chamadas externas além do modelo configurado.
