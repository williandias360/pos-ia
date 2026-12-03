# Data Model: Endpoint HTTP de Chat

**Feature**: `003-chat-http-endpoint` | **Date**: 2026-12-01

Entidades em memória; nenhuma tabela, migração ou arquivo novo. O modelo reutiliza `TraceEvent` e `RunMetrics` de `src/agents/strategy.ts`.

---

## ChatRequest

Corpo aceito em `POST /chat`, após validação e `trim`.

| Campo | Tipo | Obrigatório | Padrão | Regra |
|-------|------|-------------|--------|-------|
| `message` | `string` | sim | — | Após `trim`, 1..4000 caracteres |
| `strategy` | `string` | não | `"react"` | Após `trim`, ≥ 1 caractere; deve existir no registry |
| `reflect` | `boolean` | não | `false` | Somente booleano |

**Campos desconhecidos**: descartados pelo schema (objeto não estrito).

**Normalização**: `message` e `strategy` são trimados antes da validação de tamanho e antes da execução.

---

## ChatResponse

Corpo de `200`, sem campos adicionais.

| Campo | Tipo | Notas |
|-------|------|-------|
| `answer` | `string` | Resposta final da estratégia (aprovada ou última) |
| `trace` | `TraceEvent[]` | Ordem preservada; inclui `critique` quando `reflect: true` |
| `metrics` | `RunMetrics` | `{ llmCalls: number; latencyMs: number }` |

`StrategyResult.reflection` **não** é serializado, por decisão de contrato (FR-008).

---

## ValidationIssue

Item da lista `issues` em `400`.

| Campo | Tipo | Notas |
|-------|------|-------|
| `path` | `string` | Caminho do campo; `"body"` para o corpo inteiro/JSON inválido |
| `message` | `string` | Mensagem legível em português |
| `code` | `string` | Código zod (`too_small`, `invalid_type`, etc.) ou `invalid_json` |

**Invariantes**:

- Lista nunca vazia em `400`.
- Cada campo inválido gera ao menos um item com seu `path`.
- Erros de múltiplos campos aparecem juntos (zod coleta todos).

---

## ErrorResponse

| Campo | Tipo | Presente em | Notas |
|-------|------|-------------|-------|
| `code` | `"INVALID_BODY" \| "UNKNOWN_STRATEGY" \| "CHAT_TIMEOUT" \| "INTERNAL_ERROR"` | todos | Código estável |
| `message` | `string` | todos | Legível; `500` usa mensagem genérica |
| `issues` | `ValidationIssue[]` | `400` | Detalhes por campo |
| `validStrategies` | `string[]` | `422` | Nomes disponíveis no registry |

Sem `stack`, `cause`, segredos ou caminhos internos.

---

## StrategyRegistry

Associação entre nomes e estratégias, com capacidade de aplicar reflexão.

| Membro | Tipo | Notas |
|--------|------|-------|
| `names` | `readonly string[]` | Nomes válidos, na ordem de exibição do erro `422` |
| `get(name)` | `(name: string) => ReasoningStrategy \| undefined` | Busca exata |
| `reflect(strategy)` | `(strategy: ReasoningStrategy) => ReasoningStrategy` | Aplica `withReflection` com o modelo do registry |

### Registry real

| Nome | Origem |
|------|--------|
| `react` | `createReactStrategy({ llm, tools })` |
| `plan-and-execute` | `createPlanAndExecuteStrategy({ llm, tools })` |
| `reflect:react` | `withReflection(react, { llm })` |
| `reflect:plan-and-execute` | `withReflection(planAndExecute, { llm })` |

`names` contém os quatro nomes. O registry não executa nada na construção; `get` é O(1).

---

## StrategySelection (função pura)

Entrada e saída de `selectStrategy`.

| Entrada | Tipo | Notas |
|---------|------|-------|
| `registry` | `StrategyRegistry` | — |
| `name` | `string` | Nome já validado como string não vazia |
| `reflect` | `boolean` | `false` por padrão |

| Situação | Resultado |
|----------|-----------|
| `name` ausente no registry | `UnknownStrategyError(name, registry.names)` |
| `reflect === true` e `name` não começa com `reflect:` | `registry.reflect(registry.get(name)!)` |
| `reflect === true` e `name` começa com `reflect:` | `registry.get(name)!` (sem dupla decoração) |
| `reflect === false` | `registry.get(name)!` (base ou refletida explícita) |

**Invariante**: nenhuma estratégia é executada quando o nome é inválido.

---

## ChatExecution

Estado interno de uma requisição, do recebimento até a resposta.

```text
[recebido]
   │ parse JSON (erro → 400 INVALID_BODY)
   ▼
[validado] ──falha──► 400 INVALID_BODY + issues
   │
   ▼
[estratégia resolvida] ──nome inválido──► 422 UNKNOWN_STRATEGY
   │
   ▼
[executando com timeout 180s]
   │                         │
   │ conclui                 │ excede
   ▼                         ▼
200 {answer,trace,metrics}  504 CHAT_TIMEOUT
   │
   └─ erro inesperado → 500 INTERNAL_ERROR
```

**Invariantes**:

- `reflect` é aplicado no máximo uma vez por requisição.
- O timer do timeout é limpo quando a execução conclui ou falha.
- Requisições concorrentes não compartilham `ChatExecution`.
- Uma resposta é enviada exatamente uma vez; rejeições tardias após o timeout são consumidas.

---

## Relacionamentos

```text
ChatRequest ──seleciona──► StrategyRegistry ──contém──► ReasoningStrategy
     │                                                        │
     │ reflect=true                                           │ run()
     └──────────────► withReflection(strategy) ───────────────┘
                                                              │
                                                              ▼
                                                    StrategyResult
                                                              │
                                      ┌───────────────────────┼──────────────────────┐
                                      ▼                       ▼                      ▼
                                   answer                   trace                 metrics
                                      └───────────────────────┴──────────────────────┘
                                                              │
                                                              ▼
                                                        ChatResponse
```
