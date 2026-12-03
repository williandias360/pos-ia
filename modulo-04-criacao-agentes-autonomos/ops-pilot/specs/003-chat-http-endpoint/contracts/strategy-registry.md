# Contract: Strategy Registry

**Feature**: `003-chat-http-endpoint` | **Type**: Internal module API (`src/agents/index.ts`)

## Purpose

Fornecer ao HTTP uma associação estável entre nomes de estratégia e estratégias executáveis, com aplicação explícita da camada de reflexão, sem acoplar a borda às estratégias concretas.

---

## Types

```ts
interface StrategyRegistry {
  readonly names: readonly string[];
  get(name: string): ReasoningStrategy | undefined;
  reflect(strategy: ReasoningStrategy): ReasoningStrategy;
}

interface AgentRegistryOptions {
  llm: BaseChatModel;
  tools: StructuredToolInterface[];
}

function createAgentRegistry(options: AgentRegistryOptions): StrategyRegistry;

function selectStrategy(
  registry: StrategyRegistry,
  name: string,
  reflect: boolean,
): ReasoningStrategy;
```

---

## `createAgentRegistry`

| Item | Regra |
|------|-------|
| `names` | `["react", "plan-and-execute", "reflect:react", "reflect:plan-and-execute"]` |
| `get("react")` | `createReactStrategy({ llm, tools })` |
| `get("plan-and-execute")` | `createPlanAndExecuteStrategy({ llm, tools })` |
| `get("reflect:react")` | `withReflection(react, { llm })` |
| `get("reflect:plan-and-execute")` | `withReflection(planAndExecute, { llm })` |
| `get(outro)` | `undefined` |
| `reflect(strategy)` | `withReflection(strategy, { llm })` |

- A construção não executa nenhuma estratégia.
- O mesmo `llm` é reutilizado pela base, pelas variantes refletidas e por `reflect`.
- Nenhuma leitura de ambiente ocorre aqui; `llm` e `tools` são injetados.

---

## `selectStrategy`

Função pura. Entrada `name` já validada como string não vazia pela borda.

| Condição | Resultado |
|----------|-----------|
| `registry.get(name) === undefined` | lança `UnknownStrategyError(name, [...registry.names])` |
| `reflect === true` e `name` não começa com `reflect:` | `registry.reflect(strategy)` |
| `reflect === true` e `name` começa com `reflect:` | `strategy` (sem dupla decoração) |
| `reflect === false` e nome base | `strategy` |
| `reflect === false` e nome `reflect:*` | `strategy` refletida explícita |

**Invariantes**:

- Não executa a estratégia; apenas resolve.
- Determinística: mesmas entradas → mesma decisão (a identidade do wrapper pode variar).
- Nunca retorna `undefined`; falha com erro de domínio.

---

## Errors

| Situação | Erro | Código | Tradução HTTP |
|----------|------|--------|---------------|
| Nome inexistente | `UnknownStrategyError` | `UNKNOWN_STRATEGY` | `422` |
| `reflect` falha ao decorar | Erro propagado | — | `500 INTERNAL_ERROR` |

---

## Test double

Um registry fake mínimo para integração:

```ts
const fakeRegistry: StrategyRegistry = {
  names: ["fake", "reflect:fake"],
  get(name) {
    if (name === "fake") return fakeBase;
    if (name === "reflect:fake") return fakeReflected;
    return undefined;
  },
  reflect(strategy) {
    return fakeReflected; // determinístico, sem modelo
  },
};
```

- `fakeBase.run` devolve `answer`, `trace` e `metrics` fixos.
- `fakeReflected.run` devolve o mesmo resultado com um evento `critique`.
- O registry fake pode contar chamadas para provar que `422` não executa nada.

---

## Non-goals

- Substituir o registry da arena (`src/services/arena-service.ts`).
- Listar estratégias por HTTP.
- Registrar estratégias em runtime.
- Cachear wrappers de reflexão.
