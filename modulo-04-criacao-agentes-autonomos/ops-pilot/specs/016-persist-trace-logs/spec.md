# Feature Specification: Rastreio Persistido e Logs JSON

**Feature Branch**: `016-persist-trace-logs`

**Created**: 2026-12-16

**Status**: Draft

**Input**: User description: "Trace persistido + logs JSON:
- /chat: requestId no corpo e no header X-Request-Id.
- SQLite: requests (métricas) e trace_events (node, payloads).
- src/obs/logger.ts: 1 linha JSON por evento, só metadados.
- GET /requests/:id registro + trace ordenado."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Identificação de requisição por requestId (Priority: P1)

Um cliente que chama `/chat` envia um identificador de requisição (`requestId`) tanto no corpo da requisição quanto no cabeçalho `X-Request-Id`. O sistema aceita esse identificador, o associa a todos os eventos de rastreio e métricas dessa requisição e o expõe para que o cliente e os operadores possam correlacionar a requisição com seu rastro de execução.

**Why this priority**: O `requestId` é a chave de correlação que conecta a requisição do cliente, os logs JSON, as métricas persistidas e o trace ordenado. Sem ele, não há rastreabilidade de ponta a ponta.

**Independent Test**: Chamar `/chat` com um `requestId` conhecido no corpo e no cabeçalho, e verificar que o mesmo identificador aparece associado ao registro de métricas, aos eventos de trace e à linha de log JSON da requisição.

**Acceptance Scenarios**:

1. **Given** uma requisição `POST /chat` com `requestId` no corpo e o mesmo valor no cabeçalho `X-Request-Id`, **When** a requisição é processada com sucesso, **Then** o `requestId` é aceito e associado ao registro de métricas e aos eventos de trace dessa requisição.

---

### User Story 2 - Rastreio persistido de métricas e eventos (Priority: P1)

Cada requisição ao `/chat` gera um registro de métricas na tabela `requests` e um ou mais eventos de rastreio na tabela `trace_events`, cada evento com o nó de origem (`node`) e os payloads envolvidos, todos vinculados ao `requestId` da requisição.

**Why this priority**: A persistência do rastreio permite inspecionar depois o que aconteceu em cada requisição, quais nós da execução participaram e quais payloads circularam, sem depender de logs voláteis.

**Independent Test**: Executar um turno de `/chat` e consultar o SQLite para confirmar que existe um registro em `requests` com as métricas do turno e eventos em `trace_events` com `node` preenchido e payloads vinculados ao `requestId`.

**Acceptance Scenarios**:

1. **Given** uma requisição `POST /chat` concluída com sucesso, **When** o banco é inspecionado, **Then** existe exatamente um registro em `requests` com o `requestId` da requisição e as métricas do turno.
2. **Given** o mesmo turno, **When** a tabela `trace_events` é inspecionada, **Then** existem eventos ordenados, cada um com `requestId`, `node` preenchido e payloads da requisição/resposta.
3. **Given** dois turnos diferentes, **When** os registros são consultados, **Then** os eventos de cada turno estão vinculados ao respectivo `requestId` e não se misturam.

---

### User Story 3 - Logs JSON estruturados (Priority: P2)

O módulo `src/obs/logger.ts` emite exatamente uma linha JSON por evento de rastreio, contendo apenas metadados (nível, `requestId`, nó, tipo de evento, carimbo de data/hora), sem incluir payloads de requisição ou resposta.

**Why this priority**: Os logs JSON em uma linha são fáceis de consumir por sistemas de observabilidade e mantêm os payloads sensíveis fora do log de texto, armazenando-os somente no banco de rastreio.

**Independent Test**: Capturar a saída do logger durante um turno de `/chat` e verificar que cada evento produz exatamente uma linha JSON válida, com metadados e sem campos de payload.

**Acceptance Scenarios**:

1. **Given** um turno de `/chat` em execução, **When** o logger emite eventos, **Then** cada evento resulta em exatamente uma linha JSON por evento.
2. **Given** a mesma saída, **When** cada linha é interpretada como JSON, **Then** cada linha contém apenas campos de metadados (nível, `requestId`, nó, tipo, carimbo) e nenhum campo de payload de requisição ou resposta.

---

### User Story 4 - Consulta de registro e trace ordenado (Priority: P1)

Um operador consulta `GET /requests/:id` passando um `requestId` e recebe o registro da requisição (métricas) junto com o trace completo dos eventos, ordenado cronologicamente.

**Why this priority**: A consulta por `requestId` é a principal forma de investigar uma requisição específica, unindo métricas e trace em uma única resposta ordenada.

**Independent Test**: Chamar `GET /requests/:id` com um `requestId` conhecido de um turno já executado e verificar que o retorno inclui o registro de métricas e todos os eventos de trace em ordem cronológica.

**Acceptance Scenarios**:

1. **Given** um `requestId` de um turno já executado, **When** `GET /requests/:id` é chamado, **Then** a resposta inclui o registro da requisição com métricas e o trace completo ordenado.
2. **Given** um `requestId` inexistente, **When** `GET /requests/:id` é chamado, **Then** a resposta indica que não há registro para esse identificador.
3. **Given** um turno com múltiplos eventos de trace, **When** o trace é retornado, **Then** os eventos aparecem em ordem cronológica de ocorrência.

## Edge Cases

- `requestId` presente no corpo e no cabeçalho `X-Request-Id` com valores diferentes: o cabeçalho é a fonte canônica (ver Assunções).
- `requestId` ausente tanto no corpo quanto no cabeçalho: o sistema gera um identificador automaticamente para a requisição.
- `requestId` com formato inválido (vazio, muito longo, caracteres não permitidos): rejeitado com erro de validação amigável.
- Turno que falha (erro de modelo, timeout, conversa inexistente): o registro de métricas e os eventos de trace até o ponto da falha ainda são persistidos.
- `GET /requests/:id` consultado enquanto o turno ainda está em execução: retorna o registro parcial disponível.
- Requisições concorrentes com `requestId`s distintos: cada requisição mantém seu próprio registro, trace e linha de log, sem mistura de dados.
- Trace sem eventos (turno concluído sem produzir eventos de rastreio): `GET /requests/:id` retorna registro com trace vazio.
- Payloads grandes nos eventos de trace: armazenados no banco, excluídos das linhas de log JSON.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST aceitar o identificador de requisição `requestId` no corpo da requisição `POST /chat` e no cabeçalho HTTP `X-Request-Id`, e MUST retornar no corpo da resposta de sucesso o `requestId` efetivo utilizado (o do cabeçalho quando presente, senão o do corpo, senão o gerado automaticamente).
- **FR-002**: O sistema MUST associar o `requestId` a todos os registros de métricas, eventos de trace e linhas de log gerados durante aquela requisição, servindo como chave de correlação.
- **FR-003**: O sistema MUST persistir um registro de métricas de cada requisição `POST /chat` na tabela SQLite `requests`, vinculado ao `requestId`.
- **FR-004**: O sistema MUST persistir cada evento de rastreio de uma requisição na tabela SQLite `trace_events`, vinculado ao `requestId`, com o campo `node` (nó de origem) preenchido e os payloads envolvidos.
- **FR-005**: O módulo `src/obs/logger.ts` MUST emitir exatamente uma linha JSON por evento de rastreio, contendo apenas metadados (nível, `requestId`, nó, tipo de evento, carimbo de data/hora), sem payloads de requisição ou resposta.
- **FR-006**: O endpoint `GET /requests/:id` MUST retornar o registro da requisição (métricas da tabela `requests`) e o trace completo dos eventos (da tabela `trace_events`) para o `requestId` informado.
- **FR-007**: O trace retornado por `GET /requests/:id` MUST estar ordenado cronologicamente por ocorrência dos eventos.
- **FR-008**: O sistema MUST garantir que registros de métricas e eventos de trace de requisições concorrentes com `requestId`s distintos não se misturem.
- **FR-009**: Quando um `requestId` for fornecido tanto no corpo quanto no cabeçalho `X-Request-Id`, o sistema MUST tratar o cabeçalho `X-Request-Id` como a fonte canônica do identificador.

### Key Entities *(include if feature involves data)*

- **Requisição de Chat**: requisição `POST /chat` identificada por `requestId`, com corpo e cabeçalho `X-Request-Id`.
- **Registro de Métricas (`requests`)**: linha no SQLite que armazena as métricas de uma requisição, vinculada ao `requestId`.
- **Evento de Trace (`trace_events`)**: linha no SQLite que armazena um evento de rastreio, vinculada ao `requestId`, com `node` e payloads.
- **Linha de Log JSON**: uma linha JSON emitida por `src/obs/logger.ts` por evento, contendo apenas metadados.
- **Identificador de Correlação (`requestId`)**: identificador que une corpo, cabeçalho, métricas, trace e logs de uma mesma requisição.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% das requisições `POST /chat` com `requestId` no corpo e no cabeçalho `X-Request-Id` produzem um registro em `requests` e ao menos um evento em `trace_events` vinculados a esse `requestId`.
- **SC-002**: 100% das linhas de log JSON emitidas por `src/obs/logger.ts` contêm exatamente um objeto JSON por evento, apenas campos de metadados e nenhum campo de payload.
- **SC-003**: 100% das consultas `GET /requests/:id` para um `requestId` existente retornam o registro de métricas e o trace completo ordenado cronologicamente.
- **SC-004**: 100% dos eventos em `trace_events` têm o campo `node` preenchido e estão vinculados a um `requestId` válido.
- **SC-005**: 100% das requisições concorrentes com `requestId`s distintos mantêm registros, traces e linhas de log isolados entre si.
- **SC-006**: 100% das consultas `GET /requests/:id` para um `requestId` inexistente retornam indicação de não encontrado, sem expor dados de outras requisições.

## Assumptions

- O cabeçalho HTTP `X-Request-Id` é a fonte canônica do identificador de correlação quando ambos (corpo e cabeçalho) são informados; o `requestId` do corpo ecoa o cabeçalho.
- Quando `requestId` não é informado nem no corpo nem no cabeçalho, o sistema gera um identificador automaticamente para a requisição (comportamento padrão de rastreio) e o devolve no corpo da resposta de sucesso, permitindo ao cliente consultar `GET /requests/:id`.
- Os payloads armazenados em `trace_events` incluem os payloads de requisição e resposta relevantes ao evento, enquanto as linhas de log JSON contêm somente metadados.
- O parâmetro `:id` de `GET /requests/:id` é o `requestId` da requisição.
- A ordenação cronológica do trace é feita pelo carimbo de data/hora ou sequência de ocorrência dos eventos.
- A política de retenção de registros em `requests` e `trace_events` segue práticas padrão do domínio (ex.: retenção de trinta dias), sem variáveis de comportamento definidas nesta entrega.
- O formato do `requestId` aceita identificadores alfanuméricos comuns, com validação de formato na borda.
- A persistência em SQLite usa o mesmo banco operacional existente do projeto, com DDL idempotente na inicialização, prepared statements e sem concatenação de SQL, consistente com a constituição do projeto.
