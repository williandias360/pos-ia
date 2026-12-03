# Contract: Reflection Layer

**Feature**: `002-reflection-layer` | **Type**: Library API (internal module `src/agents/reflection.ts`)

## Purpose

Decorar qualquer `ReasoningStrategy` com revisão automática: um crítico avalia a resposta contra as observações do trace, reprovações disparam regeneração com feedback, e o processo para em aprovação ou em `maxReflections`.

---

## `withReflection`

```ts
function withReflection(
  strategy: ReasoningStrategy,
  options: ReflectionOptions,
): ReasoningStrategy;
```

### Inputs

| Nome | Tipo | Obrigatório | Regra |
|------|------|-------------|-------|
| `strategy` | `ReasoningStrategy` | sim | Qualquer estratégia; não é mutada |
| `options.llm` | `BaseChatModel` | sim | Mesmo modelo da base |
| `options.critic` | `Critic` | não | Padrão: `new ModelCritic(llm)` |
| `options.maxReflections` | `number` | não | Inteiro `>= 0`; padrão `2` |

### Output

Um novo `ReasoningStrategy`:

| Propriedade | Valor |
|-------------|-------|
| `name` | `reflect:<strategy.name>` |
| `run(input, options?)` | Executa base + crítico + regenerações |

### Errors

| Situação | Erro | Código |
|----------|------|--------|
| `maxReflections` não inteiro ou negativo | `InvalidReflectionLimitError` | `INVALID_REFLECTION_LIMIT` |
| Veredito do crítico inválido/ausente | `CriticOutputError` | `CRITIC_OUTPUT_ERROR` |
| Erro da estratégia base | Repassado sem alteração | — |

### Guarantees

1. A estratégia base recebe a **mesma** `ReasoningInput` na primeira execução.
2. Em regeneração, a base recebe `context.reflectionFeedback` e `context.reflectionAttempt`.
3. `maxReflections = 0` → resultado base retornado sem nenhuma chamada ao crítico.
4. Número de avaliações do crítico ≤ `maxReflections`.
5. Número de execuções da base ≤ `1 + maxReflections`.
6. `trace` contém todos os eventos da base, um evento `critique` por avaliação e termina em `answer`.
7. `metrics` = soma de todas as execuções base + todas as avaliações do crítico.
8. `reflection` descreve `attempts`, `approved`, `exhausted` e `feedback`.

### Example

```ts
const base = createReactStrategy({ llm, tools });
const reflected = withReflection(base, { llm, maxReflections: 2 });

const result = await reflected.run(
  { objective: "Quantos alertas críticos estão disparando?" },
  { maxIterations: 8 },
);

result.answer;      // resposta final (aprovada ou última)
result.trace;       // thought, action, observation, critique..., answer
result.metrics;     // chamadas da base + crítico + regenerações
result.reflection;  // { attempts, approved, exhausted, feedback? }
```

---

## `Critic`

```ts
interface Critic {
  critique(context: CritiqueContext): Promise<CritiqueResult>;
}
```

### `CritiqueContext`

| Campo | Tipo |
|-------|------|
| `objective` | `string` |
| `answer` | `string` |
| `observations` | `{ tool?: ToolName; content: string }[]` |
| `previousFeedback` | `string \| undefined` |
| `attempt` | `number` |

### `CritiqueResult`

| Campo | Tipo | Regra |
|-------|------|-------|
| `approved` | `boolean` | — |
| `feedback` | `string` | Não vazio |
| `metrics` | `RunMetrics` | Contagem da avaliação |

### `ModelCritic`

```ts
class ModelCritic implements Critic {
  constructor(llm: BaseChatModel);
}
```

- Usa `llm.withStructuredOutput(critiqueSchema, { name: "critique" })`.
- Schema: `{ approved: boolean; feedback: string (não vazio) }`.
- Prompt: objetivo, resposta atual, observações do trace, feedback anterior, tentativa.
- Instrução: aprovar apenas se a resposta for sustentada pelas observações; sem observações, declarar a ausência de evidências.
- Mede suas chamadas com `CountingCallbackHandler` e devolve `metrics`.

---

## `applyReflectionFeedback`

```ts
function applyReflectionFeedback(input: ReasoningInput): string;
```

Função pura usada pelas estratégias base.

| Entrada | Saída |
|---------|-------|
| `{ objective: "x" }` | `"x"` |
| `{ objective: "x", context: { reflectionFeedback: "f" } }` | `"x\n\n[Reflexão anterior — tentativa 1]\nf\nCorrija a resposta considerando as observações das ferramentas."` |

Garantias:

- Não muta `input`.
- Determinística: mesma entrada → mesma saída.
- Sem feedback: retorna o objetivo exato.

---

## Trace contract

```text
1. <eventos da base, incluindo o answer rejeitado>
2. critique: <feedback 1>
3. <eventos da regeneração 1, incluindo seu answer>
4. critique: <feedback 2>
   ...
N. answer: <result.answer>
```

Regras:

- `critique` aparece imediatamente após o trace da execução que ele avaliou.
- `content` do `critique` é o `feedback`.
- O trace nunca termina em `critique`.
- Nenhum evento anterior é removido.

---

## Metrics contract

```text
result.metrics.llmCalls  = Σ base[i].metrics.llmCalls + Σ critic[j].metrics.llmCalls
result.metrics.latencyMs = Σ base[i].metrics.latencyMs + Σ critic[j].metrics.latencyMs
```

Sem contagem dupla: o decorador não adiciona tempo próprio.
