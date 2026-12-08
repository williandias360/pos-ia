# Feature Specification: Persistência Real de Operações

**Feature Branch**: `004-sqlite-ops-store`

**Created**: 2026-12-02

**Status**: Draft

**Input**: User description: "Persistência real de operações: SqliteOpsStore (src/store/sqlite-ops-store.ts) implementa a interface OpsStore existente via node:sqlite (DatabaseSync); caminho em OPSPILOT_DB (default ./data/opspilot.db); ':memory:' nos testes; 4 tabelas — services, alerts, incidents, runbooks — espelhando os tipos atuais do domínio (incidents ganha resolved_at e summary, anuláveis); DDL idempotente ao construtor; CHECK em todo campo de domínio fechado (tier, severity, status) incluindo resolved; runbooks de checkout/payments/auth; prepared statements em toda query, sem SQL concatenado; tools novas list_incidents(status open | resolved | all, default open) e consultar_runbook(service) com descrições pelas 6 regras; composição injeta o SqliteOpsStore, mock in memory fica para testes e bench (cenários reproduzíveis); data/ no .gitignore; revisar descrições de src/agents/tools.ts pelas 6 regras (dívida do open_incident: quando usar; .describe() em todo campo; enums); testes ':memory:' de seed, abrir/listar/resolver, filtros e CHECKs, e as tools existentes passam a rodar sobre ':memory:'."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Estado do plantão sobrevive a reinícios (Priority: P1)

Como plantonista, quero que incidentes abertos e resolvidos permaneçam gravados depois que o processo é encerrado, para que o histórico do plantão não se perca e o agente consulte o estado real da operação.

**Why this priority**: É o valor central da entrega: substituir o mock em memória por persistência real sem mudar o contrato de domínio consumido pelas ferramentas.

**Independent Test**: Criar um `SqliteOpsStore` apontando para um arquivo temporário, abrir e resolver um incidente, criar uma segunda instância sobre o mesmo arquivo e verificar que o estado e os timestamps persistiram. Repetir com `":memory:"` para confirmar isolamento total entre testes.

**Acceptance Scenarios**:

1. **Given** que `OPSPILOT_DB` não está definido, **When** o store é construído, **Then** o arquivo padrão `./data/opspilot.db` é criado (com o diretório pai) e usado como banco.
2. **Given** um caminho definido em `OPSPILOT_DB`, **When** o store é construído, **Then** esse caminho é usado, inclusive quando for `":memory:"`.
3. **Given** um banco recém-criado, **When** o store é construído, **Then** o schema é criado de forma idempotente e o seed determinístico é aplicado uma única vez.
4. **Given** um banco já inicializado, **When** uma nova instância é construída, **Then** o schema existente é preservado, o seed não é reaplicado e nenhum dado é apagado.
5. **Given** um incidente aberto e depois resolvido, **When** o processo é reiniciado, **Then** o incidente permanece com `status=resolved`, `resolvedAt` preenchido e `updatedAt` atualizado.
6. **Given** um `SqliteOpsStore` em `":memory:"`, **When** o teste termina, **Then** nenhum arquivo é criado e o estado não vaza entre instâncias.

---

### User Story 2 - Consultar incidentes e runbooks pelas ferramentas (Priority: P2)

Como agente de plantão, quero listar incidentes por estado e consultar o runbook de um serviço, para investigar e agir com o contexto operacional correto.

**Why this priority**: Expõe a persistência real ao raciocínio do agente com as consultas que faltavam para diagnóstico.

**Independent Test**: Usar o store em `":memory:"` e invocar `list_incidents` sem filtro, com `open`, `resolved` e `all`, além de `consultar_runbook` para um serviço com runbook e para um serviço sem runbook; verificar resultados, defaults e erros estruturados.

**Acceptance Scenarios**:

1. **Given** incidentes abertos e resolvidos no store, **When** `list_incidents` é chamada sem `status`, **Then** somente os incidentes `open` são retornados.
2. **Given** o mesmo conjunto, **When** `list_incidents` recebe `status=open`, `status=resolved` ou `status=all`, **Then** retorna exatamente os incidentes do filtro, com `all` retornando ambos.
3. **Given** um status fora de `open | resolved | all`, **When** `list_incidents` é chamada, **Then** a validação de fronteira rejeita a entrada e nenhuma consulta é executada.
4. **Given** um serviço com runbook (checkout, payments ou auth), **When** `consultar_runbook` recebe o ID ou o nome exato do serviço, **Then** retorna o runbook correspondente com título e conteúdo.
5. **Given** um serviço existente sem runbook (por exemplo, search ou notifications), **When** `consultar_runbook` é chamado, **Then** retorna erro estruturado `RUNBOOK_NOT_FOUND`.
6. **Given** um serviço inexistente, **When** `consultar_runbook` é chamado, **Then** retorna erro estruturado `SERVICE_NOT_FOUND`.
7. **Given** que o store é injetado, **When** as ferramentas são criadas, **Then** todas operam sobre a mesma instância, sem singleton global de banco.

---

### User Story 3 - Descrições de ferramentas que o modelo entende (Priority: P3)

Como desenvolvedor do agente, quero que toda ferramenta tenha nome claro, descrição com finalidade/gatilhos/limites e todos os campos descritos, para reduzir chamadas erradas e argumentos inválidos.

**Why this priority**: As ferramentas atuais têm descrições incompletas (especialmente `open_incident`) e campos sem `.describe()`; a qualidade da descrição é parte do contrato com o modelo.

**Independent Test**: Inspecionar o registry de ferramentas e verificar, para cada tool, que a descrição cumpre as seis regras e que todo campo de entrada tem `.describe()` e enums explícitos.

**Acceptance Scenarios**:

1. **Given** o conjunto de ferramentas, **When** cada descrição é lida, **Then** ela declara o que a ferramenta faz, quando usar e quando não usar.
2. **Given** uma ferramenta com campos de entrada, **When** o schema é inspecionado, **Then** todo campo tem `.describe()` com formato, limites e significado.
3. **Given** um campo de domínio fechado, **When** o schema é inspecionado, **Then** os valores aceitos estão explícitos no enum e na descrição.
4. **Given** uma ferramenta que pode falhar, **When** sua descrição é lida, **Then** ela informa o formato `{ok, ...}` e os erros esperados.
5. **Given** `open_incident`, **When** a descrição é lida, **Then** fica claro quando abrir um incidente, quando resolver um existente e quando apenas listar alertas.
6. **Given** uma tool nova ou existente, **When** o teste de descrições roda, **Then** ele falha se qualquer uma das seis regras for violada.

---

### Edge Cases

- `OPSPILOT_DB` vazio ou apenas com espaços: tratado como ausente e usa o caminho padrão.
- Diretório pai do banco inexistente: criado automaticamente antes de abrir o arquivo.
- Banco corrompido ou sem permissão de escrita: falha de inicialização vira erro de domínio claro, sem expor stack trace ou SQL bruto ao agente.
- Construção concorrente sobre o mesmo arquivo: DDL idempotente não falha por tabela já existente.
- Banco existente com schema antigo incompatível: inicialização falha de forma explícita em vez de silenciosamente apagar dados.
- Tentativa de inserir `tier`, `severity` ou `status` fora do domínio diretamente via SQL: o `CHECK` rejeita a operação.
- Incidente `open` com `resolved_at` preenchido ou `resolved` sem `resolved_at`: o `CHECK` de consistência rejeita.
- `list_incidents` em store vazio: retorna lista vazia com `ok: true`.
- `consultar_runbook` com serviço existente sem runbook: erro distinto de serviço inexistente.
- `resolve_incident` de incidente já resolvido: mantém `INCIDENT_ALREADY_RESOLVED`, sem sobrescrever `resolvedAt`.
- Dois stores `":memory:"` no mesmo processo: cada um tem seu próprio banco, sem compartilhar dados.
- Banco de produção com seed já aplicado: reiniciar não duplica serviços, alertas, incidentes ou runbooks.
- Migração de dados legados de `data/ops-store.json`: fora do escopo; o seed SQLite é gerado a partir das fixtures atuais.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST expor `SqliteOpsStore` em `src/store/sqlite-ops-store.ts` implementando integralmente a interface `OpsStore` existente.
- **FR-002**: O sistema MUST usar `node:sqlite` com `DatabaseSync` como mecanismo de persistência, sem ORM ou banco tradicional.
- **FR-003**: O sistema MUST resolver o caminho do banco por `OPSPILOT_DB`; quando ausente ou vazio, MUST usar `./data/opspilot.db`.
- **FR-004**: O sistema MUST aceitar `":memory:"` como caminho, criando banco efêmero e isolado, sem tocar o disco.
- **FR-005**: O sistema MUST criar o diretório pai do arquivo de banco quando ele não existir.
- **FR-006**: O sistema MUST criar exatamente quatro tabelas: `services`, `alerts`, `incidents` e `runbooks`, espelhando os tipos de domínio atuais.
- **FR-007**: A tabela `incidents` MUST incluir `resolved_at` e `summary` anuláveis, além dos campos atuais do domínio.
- **FR-008**: O DDL MUST ser idempotente na construção do store, podendo ser executado repetidamente sobre o mesmo banco sem erro nem perda de dados.
- **FR-009**: O sistema MUST aplicar seed determinístico apenas quando o banco estiver vazio, preservando dados existentes em reinícios.
- **FR-010**: O seed do SQLite MUST conter os mesmos 5 serviços, 6 alertas e 1 incidente aberto das fixtures atuais.
- **FR-011**: O seed do SQLite MUST conter runbooks para os serviços checkout (`svc-checkout`), payments (`svc-payments`) e auth (`svc-auth`).
- **FR-012**: O sistema MUST impor `CHECK` em todo campo de domínio fechado: tier/criticidade do serviço (`low|medium|high|critical`), severidade (`low|medium|high|critical`) e status de alerta (`firing|resolved`), status de incidente (`open|resolved`).
- **FR-013**: O sistema MUST impor consistência entre `status` e `resolved_at` em alertas e incidentes: `resolved` exige data e `firing`/`open` exige `NULL`.
- **FR-014**: O sistema MUST impor integridade referencial de `service_id` em alertas, incidentes e runbooks.
- **FR-015**: Toda query MUST usar prepared statements; o sistema MUST NOT montar SQL por concatenação de valores.
- **FR-016**: O `SqliteOpsStore` MUST implementar `listAlerts`, `getService`, `openIncident`, `resolveIncident` e `listIncidents`, incluindo o filtro de status de incidentes.
- **FR-017**: A interface `OpsStore` MUST evoluir para aceitar filtro `open | resolved | all` em `listIncidents`; a tool `list_incidents` usa default `open`, enquanto chamadas diretas ao store sem filtro mantêm `all` para preservar bench e verificações existentes.
- **FR-018**: O sistema MUST adicionar a ferramenta `list_incidents` com filtro `status: open | resolved | all`, default `open`, validado por zod na fronteira.
- **FR-019**: O sistema MUST adicionar a ferramenta `consultar_runbook`, aceitando ID ou nome exato do serviço e retornando o runbook correspondente.
- **FR-020**: `consultar_runbook` MUST retornar `RUNBOOK_NOT_FOUND` para serviço existente sem runbook e `SERVICE_NOT_FOUND` para serviço inexistente.
- **FR-021**: A composição de runtime MUST injetar `SqliteOpsStore`; `InMemoryOpsStore` MUST ficar restrito a testes e bench.
- **FR-022**: O bench MUST continuar usando store em memória determinístico, com IDs e relógio injetados, para que os cenários sejam reproduzíveis.
- **FR-023**: O diretório `data/` MUST estar no `.gitignore`, incluindo o banco padrão e artefatos locais.
- **FR-024**: As descrições de `src/agents/tools.ts` MUST seguir as seis regras: (1) declarar a finalidade; (2) dizer quando usar; (3) dizer quando não usar ou qual alternativa preferir; (4) descrever cada campo com `.describe()`; (5) explicitar enums e limites; (6) declarar formato de retorno e erros esperados.
- **FR-025**: Todo campo de entrada das ferramentas MUST ter `.describe()` e os campos de domínio fechado MUST usar enum explícito.
- **FR-026**: A dívida de `open_incident` MUST ser corrigida: a descrição deve distinguir abrir incidente de resolver incidente e de apenas listar alertas.
- **FR-027**: O sistema MUST incluir testes de `":memory:"` cobrindo seed, abertura, listagem, resolução, filtros e violações de `CHECK`.
- **FR-028**: Os testes existentes das ferramentas MUST passar a rodar sobre `SqliteOpsStore` em `":memory:"`, mantendo os mesmos contratos de entrada e saída.
- **FR-029**: O sistema MUST manter `npm run typecheck` e `npm test` verdes.
- **FR-030**: O sistema MUST NOT armazenar segredos no banco nem imprimir o caminho de `.env`.

### Key Entities *(include if feature involves data)*

- **Service**: serviço monitorado; campos atuais `id`, `name`, `criticality` (tier), `createdAt`, `updatedAt`.
- **Alert**: sinal de monitoramento; campos atuais `id`, `serviceId`, `title`, `severity`, `status`, `createdAt`, `resolvedAt`.
- **Incident**: ocorrência operacional; campos atuais mais `summary` anulável; `resolvedAt` persistido como `resolved_at` anulável. Transição `open → resolved`; `resolved` exige `resolvedAt`.
- **Runbook**: procedimento operacional de um serviço; `id`, `serviceId` único, `title`, `content`, `createdAt`, `updatedAt`. Um runbook por serviço nesta iteração.
- **IncidentFilter**: `open | resolved | all`; default `open` na ferramenta `list_incidents`.
- **SqliteOpsStore**: implementação persistente de `OpsStore` sobre `node:sqlite`.
- **ToolDescription**: texto e schema de cada ferramenta, avaliados pelas seis regras.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% das operações de abrir, listar e resolver incidentes continuam funcionando após reiniciar o processo, com os mesmos IDs e timestamps persistidos.
- **SC-002**: 100% dos testes de persistência executam em `":memory:"` sem criar arquivos e sem vazar estado entre casos.
- **SC-003**: 100% dos campos de domínio fechado rejeitam valores inválidos via `CHECK`, comprovado por testes que tentam inserir valores fora do enum.
- **SC-004**: `list_incidents` sem argumento retorna somente incidentes `open` em 100% das chamadas; `all` retorna o conjunto completo.
- **SC-005**: `consultar_runbook` encontra runbooks de checkout, payments e auth por ID e por nome, e retorna erro estruturado para os demais casos.
- **SC-006**: 100% das ferramentas têm todos os campos com `.describe()` e descrições que cobrem as seis regras, verificado por teste automatizado.
- **SC-007**: O banco padrão e o diretório `data/` não aparecem em `git status` depois de rodar a aplicação.
- **SC-008**: `npm run typecheck` e `npm test` passam integralmente, incluindo os testes antigos de ferramentas agora sobre `":memory:"`.

## Assumptions

- O caminho padrão é relativo ao diretório de trabalho do processo (`process.cwd()`), como já ocorre com o seed JSON atual.
- O seed determinístico é aplicado somente quando as tabelas estão vazias; não há migração automática de `data/ops-store.json` nesta iteração.
- `tier` na descrição do usuário corresponde ao campo `criticality` do domínio atual; a coluna pode manter o nome `criticality` para espelhar o tipo existente.
- `summary` é um campo novo do incidente, anulável, sem ferramenta para preenchê-lo nesta iteração; o seed e os registros existentes usam `NULL`.
- Runbooks são um registro por serviço, com conteúdo textual; não há versionamento nem múltiplos runbooks por serviço nesta iteração.
- O filtro default da ferramenta `list_incidents` é `open`; chamadas diretas ao `OpsStore` sem filtro mantêm `all` para não quebrar o bench e as verificações existentes.
- As seis regras de descrição são as listadas em FR-024; elas são o critério objetivo para revisar `src/agents/tools.ts`.
- `:memory:` é o modo obrigatório da suíte de testes; testes de persistência em arquivo usam diretório temporário e o removem ao final.
- O bench continua fora do banco real para garantir cenários reproduzíveis, conforme FR-022.
- SQLite é a única persistência suportada nesta iteração; Postgres, Sequelize e `DATABASE_URL` deixam de ser necessários para a operação padrão.
- O schema é criado pela própria aplicação na inicialização; não há ferramenta de migração separada nesta iteração.
