# Contrato HTTP — GET /requests/:id

**Feature**: `016-persist-trace-logs`
**Data**: 2026-12-16

## Resumo

O endpoint `GET /requests/:id` retorna o registro de métricas de uma requisição (tabela `requests`) e o trace completo dos eventos de rastreio (tabela `trace_events`) para o `requestId` informado, ordenado cronologicamente. É a principal forma de investigar uma requisição específica.

## Requisição

### Parâmetro de caminho

| Parâmetro | Tipo | Obrigatório? | Descrição |
|-----------|------|--------------|-----------|
| `:id` | string | Sim | `requestId` da requisição a ser consultada |

**Validação**: `:id` deve ser um identificador alfanumérico válido (não vazio, máximo 128 caracteres, `[A-Za-z0-9_-]`).

## Respostas

### 200 — Registro encontrado

Retorna o registro da requisição com métricas e o trace completo ordenado.

Corpo (JSON):

```json
{
  "requestId": "string",
  "createdAt": "ISO-8601",
  "status": "completed | failed | in_progress",
  "metrics": { ... },
  "trace": [
    {
      "id": 1,
      "node": "string",
      "type": "route | answer | thought | action | observation | plan | critique | fallback",
      "payload": { ... } | null,
      "createdAt": "ISO-8601",
      "sequence": 1
    }
  ]
}
```

- `trace` é um array ordenado pelo campo `sequence` (ordem cronológica de ocorrência).
- Um turno sem eventos de rastreio retorna `trace: []` (array vazio).

### 400 — Parâmetro inválido

| Código | Causa |
|--------|-------|
| `INVALID_REQUEST_ID` | `:id` com formato inválido |

### 404 — Registro não encontrado

Não existe registro em `requests` para o `requestId` informado. Não expor dados de outras requisições.

## Observabilidade

- O trace inclui todos os eventos da requisição, cada um com `node` preenchido.
- Payloads dos eventos estão presentes na resposta de `GET /requests/:id` (armazenados em `trace_events`), mas não aparecem nas linhas de log JSON do `src/obs/logger.ts`.

## Isolamento

- Requisições concorrentes com `requestId`s distintos mantêm registros, traces e linhas de log isolados entre si; `GET /requests/:id` nunca retorna dados de outra requisição.
