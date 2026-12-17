# Feature Specification: Resiliência de Modelo com Fallback

**Feature Branch**: `015-model-fallback-resilience`

**Created**: 2026-12-15

**Status**: Draft

**Input**: User description: "Resilência de modelo: - .env: OPENROUTER_MODEL_FALLBACK - fábrica model.ts: withRetry no primário; withFallbacks([reserva]) - Trace: evento \"fallback\"; metrics.modelUsed. - Caso nada funcione, 503"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Fallback automático para modelo reserva (Priority: P1)

Um turno de `/chat` usa o modelo primário configurado e, quando esse modelo falha mesmo após novas tentativas, passa automaticamente a usar o modelo reserva configurado. O cliente recebe a mesma resposta de sucesso, sem precisar saber que houve troca de modelo.

**Why this priority**: É o núcleo da feature: manter o atendimento funcionando quando o provedor ou o modelo primário apresenta falha transitória ou indisponibilidade.

**Independent Test**: Executar um turno com modelos roteirizados offline, simulando falhas do primário e sucesso do reserva, e verificar resposta, trace e métricas sem depender de rede.

**Acceptance Scenarios**:

1. **Given** um modelo reserva configurado, **When** o primário falha e é bem-sucedido em uma nova tentativa, **Then** o turno termina com `200`, nenhum evento `fallback` é registrado e `metrics.modelUsed` informa o modelo primário.
2. **Given** um modelo reserva configurado, **When** o primário falha em todas as tentativas e o reserva responde com sucesso, **Then** o turno termina com `200`, a resposta vem do reserva, o trace registra um evento `fallback` e `metrics.modelUsed` informa o modelo reserva.
3. **Given** a mesma entrada, os mesmos modelos roteirizados e a mesma configuração, **When** o turno é executado duas vezes, **Then** rota, trace, resposta e `metrics.modelUsed` são idênticos.
4. **Given** um turno atendido pelo reserva no roteador ou em qualquer estratégia escolhida, **When** o resultado é inspecionado, **Then** o grafo continua executando uma única estratégia e devolve exatamente um evento `answer` final, sem alterar o contrato de sucesso do `/chat`.

---

### User Story 2 - Falha total de modelos retorna 503 (Priority: P1)

Quando o modelo primário esgota as tentativas e não há reserva disponível ou o reserva também falha, o `/chat` informa indisponibilidade de modelo com `503`, sem expor detalhes internos do provedor e sem persistir um turno incompleto.

**Why this priority**: Sem esse tratamento, uma indisponibilidade total acabaria como erro genérico `500` ou com mensagens internas do provedor vazando para o cliente.

**Independent Test**: Simular modelos primário e reserva sempre falhando (ou ausência de reserva) e verificar status `503`, corpo de erro e ausência de persistência do turno.

**Acceptance Scenarios**:

1. **Given** primário e reserva configurados, **When** ambos falham em todas as tentativas, **Then** o `/chat` responde `503` com código `MODEL_UNAVAILABLE` e mensagem genérica, sem detalhes internos.
2. **Given** nenhum modelo reserva configurado, **When** o primário falha em todas as tentativas, **Then** o `/chat` responde `503` com o mesmo contrato de erro.
3. **Given** uma falha total de modelos, **When** o turno termina em `503`, **Then** nenhuma mensagem de usuário ou assistente é acrescentada à conversa.
4. **Given** uma requisição inválida, conversa inexistente, estratégia desconhecida ou timeout, **When** ocorre um desses cenários, **Then** o status existente (`400`, `404`, `422` ou `504`) é preservado e não é substituído por `503`.

---

### User Story 3 - Observabilidade do fallback e do modelo usado (Priority: P2)

Operadores conseguem ver no trace quando houve troca para o modelo reserva e em qual nó ela ocorreu, além de saber qual modelo atendeu o turno pelas métricas.

**Why this priority**: A resiliência precisa ser auditável para distinguir uma resposta normal de uma resposta degradada e diagnosticar falhas recorrentes do modelo primário.

**Independent Test**: Executar turnos com sucesso apenas no primário, com retry bem-sucedido e com fallback no roteador e em estratégias, comparando eventos e métricas.

**Acceptance Scenarios**:

1. **Given** um turno em que o reserva foi usado, **When** o trace é inspecionado, **Then** existe um evento `fallback` com o modelo de origem, o modelo reserva e o nó de origem (`roteador` ou o nó da estratégia executada).
2. **Given** um turno em que apenas o primário foi usado, **When** o trace é inspecionado, **Then** não existe evento `fallback` e `metrics.modelUsed` informa o modelo primário.
3. **Given** um turno com fallback, **When** as métricas são inspecionadas, **Then** `metrics.modelUsed` informa o modelo reserva e os demais campos de métricas continuam presentes.
4. **Given** os mesmos eventos de trace com fallback, **When** o trace é formatado duas vezes, **Then** a saída é idêntica e exibe o evento `fallback` de forma legível, preservando `node` em todos os eventos.

---

### User Story 4 - Configuração opcional do modelo reserva (Priority: P2)

O ambiente informa o modelo reserva por variável própria. Quando a variável não é informada ou está vazia, o sistema continua funcionando com o primário e mantém as tentativas de retry, apenas sem reserva.

**Why this priority**: A variável nova não pode quebrar instalações existentes que só configuram o modelo primário.

**Independent Test**: Construir o modelo a partir de diferentes combinações de ambiente e verificar configuração, tentativas no primário, uso opcional do reserva e erros de configuração obrigatória.

**Acceptance Scenarios**:

1. **Given** ambiente com chave, modelo primário e `OPENROUTER_MODEL_FALLBACK` preenchido, **When** o modelo é criado pela fábrica, **Then** o primário recebe política de retry e o modelo reserva fica configurado como fallback.
2. **Given** ambiente sem `OPENROUTER_MODEL_FALLBACK` ou com valor em branco, **When** o modelo é criado, **Then** a criação continua válida e o primário opera com retry, sem reserva configurado.
3. **Given** ambiente sem chave ou sem `OPENROUTER_MODEL`, **When** o modelo é criado, **Then** o erro de configuração obrigatória existente é preservado.
4. **Given** os consumidores atuais do runtime (`/chat`, arena e bench), **When** eles obtêm o modelo pela fábrica, **Then** todos usam a versão resiliente com retry e fallback quando configurado, sem alterar seus contratos existentes.

---

### Edge Cases

- Primário falha na primeira tentativa e responde na segunda: nenhum evento `fallback`, nenhuma chamada ao reserva, `metrics.modelUsed` é o primário.
- Primário falha em todas as tentativas e reserva responde: exatamente uma troca efetiva para o reserva por chamada atendida, com evento `fallback` correspondente.
- `OPENROUTER_MODEL_FALLBACK` ausente, vazio ou apenas espaços: tratado como não configurado; falha do primário resulta em `503`.
- `OPENROUTER_MODEL_FALLBACK` igual ao modelo primário após remoção de espaços: não há reserva distinta; o primário é tentado novamente e uma falha total resulta em `503`.
- Reserva falha depois do primário: nenhuma nova tentativa infinita; o turno termina em `503` com erro genérico e sem persistir o turno.
- Fallback durante o roteador: evento `fallback` tem nó `roteador`; a decisão de rota posterior continua sujeita às regras existentes do roteador.
- Fallback durante estratégia: evento `fallback` tem o nó da estratégia executada (`react`, `planExecute` ou `reflect`).
- Saída inválida do roteador com primário saudável: mantém o fallback de rota para `react` já existente; não é tratada como falha de modelo nem gera evento `fallback`.
- Falha de modelo em operação best-effort de resumo: mantém o comportamento existente de degradar apenas o resumo, sem transformar o turno em `503`.
- Timeout do `/chat` durante retries/fallback: preserva `504`; falha total concluída antes do timeout retorna `503`.
- Requisições concorrentes: cada turno mantém seu próprio trace, métricas e modelo efetivamente usado, sem estado compartilhado.
- Trace de fallback com múltiplas chamadas no mesmo turno: cada acionamento do reserva gera seu evento com o nó correspondente, sem quebrar os invariantes de exatamente um evento `route` e um evento `answer` final.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST continuar exigindo `OPENROUTER_API_KEY` e `OPENROUTER_MODEL` como configurações obrigatórias do modelo, preservando o erro de configuração existente quando ausentes ou inválidas.
- **FR-002**: O sistema MUST aceitar `OPENROUTER_MODEL_FALLBACK` como configuração opcional do modelo reserva; valor ausente, vazio ou apenas espaços equivale a não configurar reserva.
- **FR-003**: A fábrica de modelo MUST aplicar retry ao modelo primário antes de acionar o modelo reserva, e MUST configurar o reserva como fallback do primário quando houver um reserva distinto configurado.
- **FR-004**: Quando o primário falhar e uma nova tentativa do primário responder com sucesso, o sistema MUST concluir sem acionar o reserva e sem registrar evento `fallback`.
- **FR-005**: Quando o primário falhar após esgotar as tentativas e o reserva responder com sucesso, o sistema MUST concluir o turno normalmente com `200`, usando a resposta do reserva e mantendo o contrato de resposta do `/chat`.
- **FR-006**: Sempre que o modelo reserva atender uma chamada durante um turno, o trace MUST conter um evento `fallback` com `type: "fallback"`, o modelo de origem, o modelo reserva e o campo `node` identificando o nó onde a troca ocorreu, preservando o formato determinístico do trace.
- **FR-007**: Todo evento do trace MUST continuar tendo `node` obrigatório; o evento `fallback` MUST conviver com os eventos existentes sem alterar a regra de exatamente um evento `route` e um evento `answer` final no grafo unificado.
- **FR-008**: As métricas de todo `/chat` bem-sucedido MUST incluir `modelUsed`, indicando o modelo reserva quando o fallback foi acionado ao menos uma vez no turno, o modelo primário quando apenas ele foi usado e `null` somente quando nenhuma chamada de modelo ocorrer no turno.
- **FR-009**: Quando o primário esgotar as tentativas e não houver reserva configurado ou o reserva também falhar, o sistema MUST responder `503` com código `MODEL_UNAVAILABLE` e mensagem genérica, sem expor detalhes internos do provedor.
- **FR-010**: Em um `503` por indisponibilidade de modelo, o sistema MUST NOT persistir o turno como concluído nem retornar resposta parcial ou trace de sucesso.
- **FR-011**: O sistema MUST preservar os códigos de status existentes para validação (`400`), conversa inexistente (`404`), estratégia desconhecida (`422`) e timeout (`504`), inclusive a precedência desses erros sobre a indisponibilidade de modelo quando aplicável.
- **FR-012**: A fábrica resiliente MUST ser utilizada pelos consumidores de runtime que criam o modelo para `/chat`, arena e bench, sem alterar os contratos de saída existentes desses fluxos.
- **FR-013**: O fallback de modelo MUST funcionar tanto para chamadas do roteador quanto para chamadas das três estratégias executadas pelo grafo unificado, sem duplicar execução de estratégia ou reflexão.
- **FR-014**: O sistema MUST preservar o fallback de rota para `react` quando a saída do roteador for inválida ou indisponível logicamente, distinguindo-o do evento `fallback` de modelo.
- **FR-015**: O sistema MUST preservar o comportamento de operações best-effort, de modo que falha de modelo na sumarização continue degradando apenas o resumo e não o turno.
- **FR-016**: O sistema MUST preservar persistência da conversa, recuperação de memórias, agendamento de aprendizado, breakdown de contexto e todos os campos de métricas existentes no `/chat`.
- **FR-017**: O sistema MUST incluir testes determinísticos, sem rede e sem banco, cobrindo retry com sucesso, fallback para reserva, configuração ausente/vazia, reserva igual ao primário, evento `fallback` no roteador e em estratégia, `metrics.modelUsed`, falha total com `503` e preservação dos erros existentes.

### Key Entities *(include if feature involves data)*

- **Configuração de Modelo**: combinação de chave, modelo primário obrigatório e modelo reserva opcional proveniente do ambiente.
- **Modelo Resiliente**: comportamento de execução que tenta o primário com retry e recorre ao reserva quando disponível.
- **Evento de Trace `fallback`**: evento de trace que registra a troca do modelo primário pelo reserva, com modelo de origem, modelo reserva e nó de origem.
- **Métricas do Turno**: conjunto de métricas do `/chat` incluindo `modelUsed`, que identifica o modelo efetivo do turno.
- **Erro de Modelo Indisponível**: erro de domínio traduzido na borda HTTP para `503` com código `MODEL_UNAVAILABLE` e mensagem genérica.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% dos turnos em que o primário falha após as tentativas e o reserva responde retornam `200` com a resposta do reserva, evento `fallback` no trace e `modelUsed` igual ao reserva.
- **SC-002**: 100% dos turnos em que o primário responde após uma nova tentativa retornam `200`, sem evento `fallback`, com zero chamadas ao reserva e `modelUsed` igual ao primário.
- **SC-003**: 100% dos turnos em que nenhum modelo consegue responder retornam `503` com código `MODEL_UNAVAILABLE`, sem persistir o turno e sem detalhes internos do provedor.
- **SC-004**: 100% das respostas `200` do `/chat` incluem `metrics.modelUsed`; 100% dos turnos com fallback incluem ao menos um evento `fallback` com `from`, `to` e `node` preenchidos.
- **SC-005**: 100% dos cenários existentes de `400`, `404`, `422` e `504` mantêm seus status e códigos de erro.
- **SC-006**: 100% dos traces produzidos preservam `node` em todos os eventos, exatamente um evento `route` e exatamente um evento `answer` final, com formatação idêntica para os mesmos eventos.
- **SC-007**: Ambientes sem `OPENROUTER_MODEL_FALLBACK` continuam operando normalmente com o primário, e ambientes sem as variáveis obrigatórias continuam rejeitados na criação do modelo.

## Assumptions

- O modelo reserva usa a mesma chave, URL base e configuração de provedor do primário; apenas o identificador do modelo muda.
- Um valor de `OPENROUTER_MODEL_FALLBACK` igual ao `OPENROUTER_MODEL` (após remover espaços) não configura um reserva distinto e, portanto, não gera segunda tentativa com o mesmo modelo.
- A política de retry do primário segue o comportamento padrão da fábrica/cliente de modelo com pelo menos uma nova tentativa antes de acionar o reserva; quantidade exata de tentativas e intervalos são detalhes de implementação desde que não alterem o contrato observável.
- `metrics.modelUsed` funciona como indicador de degradação do turno: se o reserva foi acionado ao menos uma vez, o turno é identificado pelo modelo reserva, mesmo que outra chamada posterior tenha usado o primário.
- O evento `fallback` e `metrics.modelUsed` são garantidos no contrato do fluxo `/chat` (grafo unificado); arena e bench usam a mesma fábrica resiliente, mas mantêm seus formatos atuais de saída nesta entrega.
- O código de erro `MODEL_UNAVAILABLE` e o envelope `{ code, message }` seguem o padrão de erros já usado pelos endpoints HTTP do projeto; nenhum detalhe de rede, stack trace ou resposta bruta do provedor é exposto.
- A resiliência cobre falhas de chamada do modelo (transporte, HTTP e erro do provedor). Saídas estruturadas inválidas do roteador continuam sendo tratadas pelo fallback de rota para `react` já existente.
- O modelo resiliente criado pela fábrica é compartilhado pelos fluxos existentes que a utilizam, incluindo roteador, estratégias, agente de aprendizado e sumarização, sem novas variáveis de ambiente além de `OPENROUTER_MODEL_FALLBACK`.
