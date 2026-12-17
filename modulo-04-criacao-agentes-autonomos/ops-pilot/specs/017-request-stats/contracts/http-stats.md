# Contrato HTTP — GET /stats

**Feature**: `017-request-stats`
**Data**: 2026-12-17

## Resumo

O endpoint `GET /stats` agrega as requisições persistidas em `requests` dentro de uma janela de tempo e retorna volume, erros, tokens, custo, percentis de latência e as mesmas métricas por rota e por modelo.

## Requisição

### Query string

| Parâmetro | Tipo | Obrigatório? | Padrão | Descrição |
|-----------|------|--------------|--------|-----------|
| `since` | inteiro | Não | `24` | Janela de tempo em horas, contada a partir de agora |

**Validação**:
- `since` deve ser inteiro positivo.
- `since` máximo: `8760` horas (1 ano).
- Valor ausente usa `24`.
- Valor inválido retorna `400 INVALID_QUERY`.

## Respostas

### 200 — Sucesso

```json
{
  "since": "2026-12-16T12:00:00.000Z",
  "windowHours": 24,
  "total": 3,
  "errors": 1,
  "tokens": 3500,
  "cost": 0.0025,
  "latencyMs": { "p50": 200, "p95": 300 },
  "byRoute": [
    {
      "route": "react",
      "total": 1,
      "errors": 0,
      "tokens": 1000,
      "cost": 0,
      "latencyMs": { "p50": 100, "p95": 100 }
    }
  ],
  "byModel": [
    {
      "model": "paid/model",
      "total": 2,
      "errors": 1,
      "tokens": 2500,
      "cost": 0.0025,
      "latencyMs": { "p50": 200, "p95": 300 }
    }
  ]
}
```

- `since` é o início da janela em ISO-8601.
- `windowHours` ecoa a janela aplicada.
- `errors` conta requisições com `status = 'failed'`.
- `tokens` soma `metrics.promptTokens` (ausente/inválido conta `0`).
- `cost` é a soma do custo estimado em USD; modelos terminados em `:free` custam `0`.
- `latencyMs.p50`/`p95` usam nearest-rank sobre `metrics.latencyMs`.
- `byRoute` agrupa pela rota do primeiro evento `route` da requisição; sem evento, usa `unknown`.
- `byModel` agrupa por `metrics.modelUsed`; sem modelo, usa `unknown`.
- `byRoute` e `byModel` são ordenados por `total` decrescente e, em empate, pelo nome do grupo em ordem crescente.

### 400 — Parâmetro inválido

```json
{
  "code": "INVALID_QUERY",
  "message": "Parâmetros de consulta inválidos.",
  "issues": [
    { "path": "since", "message": "since deve ser maior que zero.", "code": "too_small" }
  ]
}
```

### 503 / 500

Conforme tratamento global de erros existente.
