# Contract: Fábrica de Modelo Resiliente

**Feature**: `015-model-fallback-resilience` | **Date**: 2026-12-16

Contrato interno de `src/agents/model.ts` e do wrapper em `src/agents/model-resilience.ts`.

## Entrada de ambiente

| Variável | Obrigatória | Regra |
|----------|-------------|-------|
| `OPENROUTER_API_KEY` | Sim | `trim`, mínimo 1; ausência/invalidade → `ModelConfigError` |
| `OPENROUTER_MODEL` | Sim | `trim`, mínimo 1; ausência/invalidade → `ModelConfigError` |
| `OPENROUTER_MODEL_FALLBACK` | Não | `trim`; ausente, vazio ou apenas espaços → sem reserva; igual ao primário → sem reserva distinto |

```ts
export function createChatModelFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): BaseChatModel;
```

A função continua sendo o único ponto de criação de modelo usado por `/chat`, arena, bench e demais consumidores de runtime. `createModel()` delega para ela.

## Retorno

O retorno concreto é um `ResilientChatModel` que estende `BaseChatModel`, com:

```ts
export class ResilientChatModel extends BaseChatModel {
  readonly primaryModelName: string;
  readonly fallbackModelName?: string;
}
```

Garantias:

- `invoke`/`stream` e `_generate` continuam disponíveis como em qualquer `BaseChatModel`.
- `bindTools(tools, kwargs)` vincula as ferramentas aos modelos internos e devolve um `Runnable` que preserva `invoke`/`stream`, aplicando a mesma política de retry/fallback.
- `withStructuredOutput(schema, config)` herdado continua funcionando porque `bindTools` é implementado.
- `usage_metadata`/`tokenUsage` da resposta são preservados para as métricas de tokens existentes.
- Nenhuma chamada de rede é feita na construção; apenas na execução.

## Política de execução

```text
primário.withRetry({ stopAfterAttempt: 2 })
  ├─ sem reserva: sucesso → retorna; falha final → ModelUnavailableError
  └─ com reserva: .withFallbacks([reserva])
       ├─ sucesso do primário → retorna
       ├─ falha do primário + sucesso do reserva → registra fallback e retorna
       └─ falha de ambos → ModelUnavailableError
```

Regras:

- Duas tentativas totais no primário e no reserva por padrão (uma repetição em cada modelo); configurável apenas para testes/seam interno.
- O reserva é chamado no máximo uma vez como ramo de fallback por chamada.
- `AbortError`/timeout do sinal externo não é convertido em `ModelUnavailableError`; deve propagar para o timeout do `/chat` resultar em `504`.
- O reserva usa a mesma chave, URL base e `temperature: 0` do primário.

## Observabilidade

- Ao acionar o reserva, o wrapper registra `{ from: primaryModelName, to: fallbackModelName, node }` no tracker do turno.
- Ao obter sucesso, registra o modelo efetivo (`recordModelUsed`).
- Fora de um escopo de turno (ex.: sumarização/learning), os registros são no-op.
- O tracker é aberto pelo grafo unificado; o nó é definido com `withModelNode`.

## Erros

| Situação | Erro | HTTP |
|----------|------|------|
| Configuração obrigatória ausente | `ModelConfigError` | falha de startup / configuração |
| Primário falha após retry, sem reserva | `ModelUnavailableError` (`MODEL_UNAVAILABLE`) | `503` |
| Primário falha após retry e reserva falha | `ModelUnavailableError` (`MODEL_UNAVAILABLE`) | `503` |
| Saída estruturada inválida do roteador | não é erro de modelo; fallback de rota `react` | `200` |
| Timeout total do `/chat` | `ChatTimeoutError` (`CHAT_TIMEOUT`) | `504` |

`ModelUnavailableError` não expõe `cause`, stack ou resposta do provedor na borda HTTP.
