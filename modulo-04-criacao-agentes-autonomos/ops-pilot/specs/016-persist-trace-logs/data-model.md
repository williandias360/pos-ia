# Data Model — Rastreio Persistido e Logs JSON

**Feature**: `016-persist-trace-logs`
**Data**: 2026-12-16

## Entidades

### 1. Requisição (`requests`)

Tabela que armazena o registro de métricas de cada requisição `POST /chat`, vinculada ao `requestId`.

| Campo | Tipo | Nulo? | Descrição |
|-------|------|-------|-----------|
| `id` | TEXT | NÃO (PK) | `requestId` da requisição (identificador de correlação) |
| `created_at` | TEXT (ISO-8601) | NÃO | Carimbo de criação do registro |
| `status` | TEXT | NÃO | Status do turno (`completed`, `failed`, `in_progress`) — protegido por `CHECK` |
| `metrics` | TEXT (JSON) | NÃO | Métricas do turno serializadas em JSON |
| `request_id_header` | TEXT | SIM | Valor do cabeçalho `X-Request-Id` recebido (fonte canônica) |
| `request_id_body` | TEXT | SIM | Valor do `requestId` recebido no corpo da requisição |

**Chave primária**: `id` (`requestId`).

**Invariantes**:
- Existe exatamente um registro por `requestId` de `POST /chat`.
- `request_id_header` é a fonte canônica quando ambos (cabeçalho e corpo) são informados.
- Quando `requestId` não é informado em nenhum dos dois, um identificador é gerado e preenche ambos os campos com o mesmo valor.

### 2. Evento de Trace (`trace_events`)

Tabela que armazena os eventos de rastreio de uma requisição, vinculados ao `requestId`.

| Campo | Tipo | Nulo? | Descrição |
|-------|------|-------|-----------|
| `id` | INTEGER | NÃO (PK, autoincrement) | Identificador sequencial do evento |
| `request_id` | TEXT | NÃO (FK → `requests.id`) | `requestId` da requisição de origem |
| `node` | TEXT | NÃO | Nó de origem do evento (ex.: roteador, estratégia, modelo) |
| `type` | TEXT | NÃO | Tipo do evento (`route`, `answer`, `thought`, `action`, `observation`, `plan`, `critique`, `fallback`) — protegido por `CHECK` |
| `payload` | TEXT (JSON) | SIM | Payloads da requisição/resposta envolvidos no evento |
| `created_at` | TEXT (ISO-8601) | NÃO | Carimbo de ocorrência do evento |
| `sequence` | INTEGER | NÃO | Sequência de ocorrência dentro da requisição (ordenação cronológica) |

**Chave primária**: `id` (autoincrement).

**Chave estrangeira**: `trace_events.request_id` → `requests.id`.

**Índices**:
- `trace_events(request_id)` — consulta eficiente de `GET /requests/:id`.
- `trace_events(request_id, sequence)` — leitura ordenada do trace.

**Invariantes**:
- Todo evento tem `request_id` válido vinculado a um registro em `requests`.
- Todo evento tem `node` preenchido.
- `sequence` define a ordem cronológica dentro de uma mesma requisição.
- Payloads ficam armazenados apenas aqui; nunca nas linhas de log JSON.

## Validação (bordas com `zod`)

- `requestId` (corpo e `X-Request-Id`): identificador alfanumérico, não vazio, tamanho limitado (ex.: máximo 128 caracteres), caracteres permitidos `[A-Za-z0-9_-]`.
- `:id` de `GET /requests/:id`: mesmo formato de `requestId`.
- `status` (`requests`): `completed`, `failed`, `in_progress` (CHECK).
- `type` (`trace_events`): conjunto fechado de tipos de evento (CHECK).

## Relacionamentos

- Um registro em `requests` pode ter zero ou mais eventos em `trace_events` (um-para-muitos via `request_id`).
- Cada evento de trace pertence a exatamente uma requisição.
- A linha de log JSON (emitida por `src/obs/logger.ts`) não é uma entidade persistida; é um subproduto em memória de cada evento, contendo apenas metadados.

## Persistência (constituição)

- SQLite via `node:sqlite` (`DatabaseSync`), banco operacional existente do projeto.
- DDL idempotente na inicialização (`CREATE TABLE IF NOT EXISTS`).
- Todas as queries usam prepared statements; nenhum SQL montado por concatenação.
- Campos de domínio fechado (`status`, `type`) protegidos por `CHECK`.
- Testes usam `:memory:`; mock em memória restrito a testes e bench.
