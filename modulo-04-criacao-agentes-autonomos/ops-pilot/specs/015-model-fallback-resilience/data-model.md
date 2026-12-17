# Data Model: Resiliência de Modelo com Fallback

**Feature**: `015-model-fallback-resilience` | **Date**: 2026-12-16

Entidades derivadas da [spec](./spec.md). A feature não cria tabelas, colunas ou migrações: resiliência, tracker e observabilidade são em memória; a persistência do turno continua nos stores existentes e ocorre apenas após sucesso.

## ModelConfig

Configuração do modelo resolvida a partir do ambiente pela fábrica `src/agents/model.ts`.

```ts
export interface ModelConfig {
  apiKey: string;
  primaryModel: string;
  fallbackModel?: string;
}
```

| Campo | Origem | Regra |
|-------|--------|-------|
| `apiKey` | `OPENROUTER_API_KEY` | Obrigatória, `trim`, mínimo 1 |
| `primaryModel` | `OPENROUTER_MODEL` | Obrigatória, `trim`, mínimo 1 |
| `fallbackModel` | `OPENROUTER_MODEL_FALLBACK` | Opcional; `trim`; ausente, vazio ou apenas espaços → `undefined`; igual ao primário após normalização → `undefined` |

Invariantes:

- `apiKey` e `primaryModel` ausentes/inválidos lançam `ModelConfigError` como hoje.
- `fallbackModel`, quando presente, é sempre diferente de `primaryModel`.
- O reserva usa a mesma `apiKey`, mesma URL base (`https://openrouter.ai/api/v1`) e `temperature: 0` do primário.
- Nenhum valor de configuração é impresso em log ou incluído em resposta HTTP.

Origem: FR-001, FR-002; Assumptions.

## ResilientModelOptions e ResilientChatModel

Wrapper que preserva a interface `BaseChatModel` e aplica retry/fallback internamente.

```ts
export interface ResilientModelOptions {
  primary: BaseChatModel;
  fallback?: BaseChatModel;
  primaryModelName: string;
  fallbackModelName?: string;
  /** Padrão: 2 tentativas totais (uma repetição) no primário. */
  maxAttempts?: number;
  /** Seam para testes determinísticos; padrão usa Runnable.withRetry. */
  applyRetry?: (runnable: Runnable) => Runnable;
}

export class ResilientChatModel extends BaseChatModel {
  readonly primaryModelName: string;
  readonly fallbackModelName?: string;
  // _generate, bindTools, _llmType e demais membros abstratos/delegação
}
```

Comportamento:

- `applyRetry` padrão recebe cada runnable e chama `withRetry({ stopAfterAttempt: 2 })` (respeitando `maxAttempts`); o reserva é acionado apenas uma vez como ramo de fallback.
- Havendo reserva, aplica `withFallbacks([reserva])` sobre o runnable do primário com retry.
- `_generate` invoca o runnable resiliente com as mensagens e converte a `AIMessage` em `ChatResult` preservando `usage_metadata`/`tokenUsage` para extração de tokens.
- `bindTools` cria runnables equivalentes com ferramentas vinculadas nos modelos internos, preservando `invoke` e `stream`, e aplica a mesma política de retry/fallback.
- `withStructuredOutput` herdado continua funcionando porque `bindTools` é implementado.
- Falha final do primário sem reserva ou do reserva traduz-se em `ModelUnavailableError`; erros de abort/timeout do sinal externo não são convertidos.

Origem: FR-003, FR-004, FR-005, FR-009, FR-013; Decision 1, 2 e 4 do research.

## ModelFallbackEvent (evento de trace)

Registro de que uma chamada ao modelo foi atendida pelo reserva.

```ts
export interface ModelFallbackEvent {
  from: string;
  to: string;
  node: GraphNode;
}
```

`TraceEvent` ganha a variante:

```ts
| { type: "fallback"; from: string; to: string; node: GraphNode }
```

Regras:

- `from` é o nome do modelo primário; `to` é o nome do modelo reserva.
- `node` é o nó do grafo que originou a chamada (`roteador`, `react`, `planExecute` ou `reflect`).
- Emitido uma vez por acionamento efetivo do reserva (por chamada atendida pelo reserva).
- Não é emitido quando o primário responde após um retry bem-sucedido.
- Não é emitido quando a falha é apenas de saída estruturada inválida do roteador (isso gera fallback de rota).
- `formatTrace` renderiza deterministicamente `[node] fallback: <from> → <to>`.
- No trace consolidado do grafo, fallbacks do roteador aparecem após o evento `route`; fallbacks de estratégia aparecem após os eventos da estratégia, antes do `answer` final.

Origem: FR-006, FR-007; Decision 5 do research.

## ModelResilienceTracker e contexto por turno

Coletor efêmero do turno criado pelo grafo e propagado via `AsyncLocalStorage`.

```ts
export interface ModelResilienceSnapshot {
  fallbackEvents: ModelFallbackEvent[];
  modelUsed: string | null;
}

export interface ModelResilienceTracker {
  fallbackEvents: ModelFallbackEvent[];
  modelUsed: string | null;
}
```

Funções do módulo `src/agents/model-resilience.ts`:

- `createModelResilienceTracker(): ModelResilienceTracker` — cria tracker vazio.
- `runWithModelResilience(tracker, operation)` — abre o escopo assíncrono do turno.
- `withModelNode(node, operation)` — define o nó atual para os eventos registrados no escopo.
- `recordModelFallback(from, to)` — registra evento `{ from, to, node }` no tracker ativo e marca `modelUsed = to`.
- `recordModelUsed(model)` — atualiza `modelUsed` somente se ainda não houve fallback no turno.
- `readModelResilienceSnapshot(tracker)` — snapshot puro/ordenado para o resultado do grafo.

Invariantes:

- Um tracker pertence a um único turno; turnos concorrentes não compartilham estado.
- Fora de um escopo (ex.: sumarização/learning best-effort), os registros são no-op e não geram erro.
- Fallback em um nó é registrado com o `node` vigente no momento da chamada.
- Se houve fallback no turno, `modelUsed` é o modelo reserva; caso contrário é o último modelo que atendeu com sucesso; sem chamada de modelo, `null`.

Origem: FR-006, FR-008; Decision 3 e 5 do research.

## ProductionGraphResult e ChatMetrics

Saída do grafo e métricas públicas do `/chat` passam a identificar o modelo usado.

```ts
export interface ProductionGraphResult {
  answer: string;
  trace: TraceEvent[];
  metrics: RunMetrics;
  usage?: TokenUsage;
  contextBreakdown: ContextBreakdown;
  modelUsed: string | null;
}

export interface ChatMetrics extends RunMetrics {
  modelUsed: string | null;
  historyMessages: number;
  promptTokens: number | null;
  contextBreakdown: ContextBreakdown;
}
```

| Campo | Tipo | Regra |
|-------|------|-------|
| `modelUsed` | `string \| null` | Reserva se houve ao menos um fallback no turno; senão último modelo bem-sucedido; senão `null` |
| `metrics.llmCalls` | number | Inclui tentativas/chamadas observadas do roteador e da estratégia, como hoje no callback |
| `metrics.latencyMs` | number | Soma das latências medidas no turno |
| `metrics.historyMessages` / `promptTokens` / `contextBreakdown` | inalterados | Preservados do contrato atual |

Fallback de identidade para dublês de teste: se o tracker não registrou modelo, mas `llmCalls > 0`, o grafo usa `OPENROUTER_MODEL` do ambiente como primário quando disponível; sem essa configuração, `modelUsed` permanece `null`.

Origem: FR-008, FR-016; Decision 5 do research.

## ModelUnavailableError e payload HTTP

Erro de domínio para indisponibilidade total de modelos.

```ts
export class ModelUnavailableError extends DomainError {
  constructor(options?: { cause?: unknown }) {
    super(
      "MODEL_UNAVAILABLE",
      "Nenhum modelo configurado conseguiu responder. Tente novamente mais tarde.",
      options,
    );
  }
}
```

```ts
export interface ModelUnavailablePayload {
  code: "MODEL_UNAVAILABLE";
  message: string;
}
```

Regras:

- Gerado pelo wrapper quando o primário esgota as tentativas e não há reserva, ou quando o reserva falha após o primário esgotar.
- Relançado pelo nó `roteador` (não vira fallback de rota) e propagado pelo grafo e pelo `runChat`.
- Traduzido pelo controller HTTP para `503` com apenas `{ code, message }`; `cause`, stack e resposta do provedor não são expostos.
- Não persiste o turno: o `append` ocorre somente após execução bem-sucedida.
- Não substitui `400`, `404`, `422` ou `504`; timeout do `withTimeout` continua `504`.

Origem: FR-009, FR-010, FR-011; Decision 6 do research.

## Fluxo de estados do modelo

```text
createChatModelFromEnv
  └─ sem fallbackModel:
       primário.withRetry(2) ──sucesso──→ modelo primário (modelUsed = primário)
                            └─falha────→ ModelUnavailableError → 503

  └─ com fallbackModel distinto:
       primário.withRetry(2).withFallbacks([reserva])
         ├─ sucesso do primário ─────────→ modelUsed = primário
         ├─ falha do primário + reserva ok→ evento fallback(node), modelUsed = reserva
         └─ falha de ambos ──────────────→ ModelUnavailableError → 503
```

Invariantes do fluxo:

- O reserva só é chamado após o primário esgotar as tentativas.
- O primário nunca é chamado depois do reserva dentro da mesma chamada.
- Retry bem-sucedido no primário não gera evento `fallback`.
- Falha total nunca resulta em `200` nem persiste turno.
- Fallback no roteador mantém exatamente um evento `route` e uma estratégia executada.
