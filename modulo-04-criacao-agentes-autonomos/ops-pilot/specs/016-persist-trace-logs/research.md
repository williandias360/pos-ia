# Pesquisa Técnica — Rastreio Persistido e Logs JSON

**Feature**: `016-persist-trace-logs` (trace persistido + logs JSON)
**Data**: 2026-12-16

## Decisões Técnicas

### 1. Chave de correlação `requestId`
**Decisão**: O `requestId` é aceito no corpo de `POST /chat` e no cabeçalho HTTP `X-Request-Id`. Quando ambos são informados, o cabeçalho `X-Request-Id` é a fonte canônica; o `requestId` do corpo ecoa o cabeçalho. Quando nenhum dos dois é informado, o sistema gera um identificador automaticamente.

**Rationale**: O `requestId` une cliente, logs JSON, métricas em `requests` e eventos em `trace_events`. Definir o cabeçalho como fonte canônica evita divergências quando cliente e intermediários enviam valores diferentes. A geração automática garante rastreabilidade mesmo para clientes que não enviam identificador.

**Alternativas consideradas**:
- Apenas corpo: exige alteração no schema de requisição e não cobre clientes que só usam cabeçalho.
- Apenas cabeçalho: exige que todos os clientes enviem `X-Request-Id`; menos flexível.
- Corpo como canônico: risco de divergência com intermediários/proxies que injetam `X-Request-Id`.

### 2. Armazenamento em SQLite (`requests` e `trace_events`)
**Decisão**: Duas novas tabelas no SQLite operacional existente do projeto (`node:sqlite`, `DatabaseSync`):
- `requests`: uma linha por requisição `/chat`, vinculada ao `requestId`, com métricas do turno.
- `trace_events`: um ou mais eventos por requisição, vinculados ao `requestId`, com `node` (nó de origem) preenchido e payloads (requisição/resposta).

**Rationale**: A constituição (princípio 9) determina persistência local em SQLite via `node:sqlite`, DDL idempotente na inicialização, prepared statements, sem concatenação de SQL. `requests` e `trace_events` seguem esse padrão. Índice por `requestId` em ambas as tabelas para consulta eficiente de `GET /requests/:id`.

**Alternativas consideradas**:
- Arquivo de log único: não permitiria consulta estruturada por `requestId` nem ordenação confiável.
- Banco externo (PostgreSQL etc.): viola o princípio de persistência local em SQLite.

### 3. Logger `src/obs/logger.ts`
**Decisão**: Módulo novo `src/obs/logger.ts` emite exatamente uma linha JSON por evento de rastreio. Cada linha contém apenas metadados (nível, `requestId`, nó, tipo de evento, carimbo de data/hora). Payloads de requisição/resposta são excluídos das linhas de log e armazenados somente em `trace_events`.

**Rationale**: Linhas JSON de uma linha são fáceis de consumir por sistemas de observabilidade. Manter payloads fora do log evita vazar dados sensíveis nos logs de texto, mantendo-os somente no banco de rastreio.

**Alternativas consideradas**:
- Múltiplas linhas por evento: quebraria o contrato "uma linha JSON por evento".
- Incluir payloads no log: exporia dados sensíveis nos logs de texto.

### 4. Endpoint `GET /requests/:id`
**Decisão**: Novo endpoint `GET /requests/:id` (com `:id` = `requestId`) que retorna o registro da requisição (métricas da tabela `requests`) e o trace completo dos eventos (da tabela `trace_events`), ordenado cronologicamente. `requestId` inexistente → indicação de não encontrado (`404`), sem expor dados de outras requisições.

**Rationale**: Consulta por `requestId` é a principal forma de investigar uma requisição específica, unindo métricas e trace em uma única resposta ordenada.

**Alternativas consideradas**:
- Consultar apenas métricas ou apenas trace: não atende o requisito de unir ambos.
- Endpoint genérico de busca: menos direto e mais complexo para o operador.

### 5. Validação na borda com `zod`
**Decisão**: `requestId` (corpo de `POST /chat` e cabeçalho `X-Request-Id`) e `:id` de `GET /requests/:id` validados com `zod` na borda HTTP antes de entrar no domínio.

**Rationale**: Constituição (princípio 2) — toda entrada externa validada com `zod`. `requestId` inválido (vazio, muito longo, caracteres não permitidos) gera erro de validação amigável (`400`).

### 6. Isolamento de requisições concorrentes
**Decisão**: Cada requisição com `requestId` distinto mantém seu próprio registro em `requests`, eventos em `trace_events` e linhas de log, sem mistura de dados.

**Rationale**: Garante rastreabilidade correta sob carga. O `requestId` é a chave de particionamento lógico; operações de gravação e leitura usam prepared statements parametrizados por `requestId`.

## Ações para Fase 1 (design)

- `data-model.md`: definir esquema de `requests` e `trace_events` (campos, tipos, chaves, CHECK constraints, invariantes).
- `contracts/http-chat.md`: atualizar contrato de `POST /chat` com `requestId` no corpo e `X-Request-Id`.
- `contracts/http-requests-id.md`: definir contrato de `GET /requests/:id` (registro + trace ordenado, códigos 200/404).
- `quickstart.md`: cenários de validação end-to-end (criar requisição com `requestId`, consultar `GET /requests/:id`, verificar logger JSON, verificar isolamento concorrente).
