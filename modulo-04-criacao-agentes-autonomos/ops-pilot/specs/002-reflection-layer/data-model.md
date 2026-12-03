# Data Model: Camada Reflection

**Feature**: `002-reflection-layer` | **Date**: 2026-11-30

Entidades em memória; nenhuma tabela, arquivo ou migração nova. Os tipos abaixo estendem `src/agents/strategy.ts` e `src/agents/reflection.ts`.

---

## ReflectionOptions

Configuração passada a `withReflection`.

| Campo | Tipo | Obrigatório | Regra |
|-------|------|-------------|-------|
| `llm` | `BaseChatModel` | sim | Mesmo modelo/configuração da estratégia base |
| `critic` | `Critic` | não | Injetável para testes; padrão `ModelCritic(llm)` |
| `maxReflections` | `number` | não | Inteiro `>= 0`; padrão `2`; inválido → `InvalidReflectionLimitError` |

**Validação** (na fronteira do decorador):

- `maxReflections` ausente → `2`.
- `Number.isInteger(maxReflections) === false` → erro.
- `maxReflections < 0` → erro.
- `maxReflections === 0` → reflexão desabilitada (nenhuma chamada ao crítico).

---

## CritiqueContext

Entrada do crítico.

| Campo | Tipo | Notas |
|-------|------|-------|
| `objective` | `string` | Objetivo original da execução |
| `answer` | `string` | Resposta atual a ser avaliada |
| `observations` | `{ tool?: ToolName; content: string }[]` | Extraídas de `trace` com `type === "observation"` |
| `previousFeedback` | `string \| undefined` | Feedback da avaliação anterior, quando houver |
| `attempt` | `number` | 1-based; número da avaliação |

---

## CritiqueResult

Veredito do crítico.

| Campo | Tipo | Notas |
|-------|------|-------|
| `approved` | `boolean` | `true` encerra a reflexão |
| `feedback` | `string` | Não vazio; obrigatório mesmo quando aprovado |
| `metrics` | `RunMetrics` | Chamadas/latência do crítico; somadas ao total |

Saída estruturada validada por zod; ausência/invalidez → `CriticOutputError`.

---

## Critic (interface)

| Método | Assinatura | Notas |
|--------|-----------|-------|
| `critique` | `(context: CritiqueContext) => Promise<CritiqueResult>` | Determinístico nos testes via fake |

Implementação padrão `ModelCritic`: `llm.withStructuredOutput(critiqueSchema, { name: "critique" })`.

---

## ReflectionSummary

Resumo anexado ao resultado final. Campo **opcional** em `StrategyResult` para preservar compatibilidade.

| Campo | Tipo | Notas |
|-------|------|-------|
| `attempts` | `number` | Avaliações do crítico realizadas (`0..maxReflections`) |
| `approved` | `boolean` | `true` se a última avaliação aprovou |
| `exhausted` | `boolean` | `true` se parou por orçamento sem aprovação |
| `feedback` | `string \| undefined` | Último feedback recebido |

**Invariantes**:

- `attempts === 0` ⇔ `maxReflections === 0` ou nenhuma avaliação executada.
- `exhausted === true` ⇒ `approved === false` e `attempts === maxReflections`.
- `approved === true` ⇒ `exhausted === false`.

---

## StrategyResult (estendido)

| Campo | Tipo | Mudança |
|-------|------|---------|
| `answer` | `string` | inalterado |
| `trace` | `TraceEvent[]` | inalterado; ganha eventos `critique` |
| `metrics` | `RunMetrics` | inalterado; valores somados |
| `reflection` | `ReflectionSummary` | **novo, opcional** |

---

## ReasoningInput (estendido)

| Campo | Tipo | Mudança |
|-------|------|---------|
| `objective` | `string` | inalterado |
| `context` | `Record<string, unknown>` | inalterado no tipo; o decorador grava `reflectionFeedback` e `reflectionAttempt` |

`applyReflectionFeedback(input)` é a única função que lê `context.reflectionFeedback`; sem feedback, devolve `input.objective` sem alteração.

---

## TraceEvent — uso de `critique`

O tipo já existe em `src/agents/strategy.ts`:

```ts
{ type: "critique"; content: string }
```

Sem mudança de schema. Regras de emissão:

1. Um evento `critique` por avaliação do crítico.
2. `content` é o `feedback` do veredito (não o `approved`).
3. A ordem é: trace base → `critique` → trace da regeneração → `critique` → … → `answer` final.
4. O trace base é preservado integralmente, inclusive seu evento `answer` (resposta rejeitada).
5. O último evento é sempre `answer` com o texto de `result.answer`.

---

## Strategy registry

| Nome | Classe | Padrão na arena |
|------|--------|-----------------|
| `react` | Base | sim |
| `plan-and-execute` | Base | sim |
| `reflect:react` | Decorada | não (opt-in via `--strategies`) |
| `reflect:plan-and-execute` | Decorada | não (opt-in via `--strategies`) |

**Regras**:

- `name` da decorada = `reflect:` + `name` da base.
- Deduplicação e validação acontecem antes de qualquer execução.
- Nome desconhecido → `UnknownStrategyError` listando os quatro nomes válidos.

---

## Transições de estado da reflexão

```text
[start]
  └─ maxReflections == 0 ───────────────► [return base]
  └─ run(base) ──► evaluate(1)
        ├─ approved ───────────────────► [return current, approved]
        ├─ !approved && attempts >= maxReflections
        │                               ► [return current, exhausted]
        └─ !approved && attempts < maxReflections
              └─ regenerate(feedback) ──► evaluate(2) → ...
```

**Garantias**:

- Número de avaliações ≤ `maxReflections`.
- Número de regenerações ≤ `maxReflections - 1`.
- Número de execuções da base ≤ `1 + maxReflections`.
- `maxReflections = 0` nunca chama o crítico.
