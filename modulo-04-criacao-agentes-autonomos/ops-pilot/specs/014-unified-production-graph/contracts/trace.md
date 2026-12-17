# Contract: Trace Events com `node` e `route`

**Feature**: `014-unified-production-graph` | **Date**: 2026-12-15

Contrato do trace compartilhado por estratégias, arena e grafo unificado. Alteração aditiva em relação às features `001`/`002`/`003`: novo tipo `route` e campo `node` obrigatório em todo evento.

## Tipos

```ts
export type GraphNode =
  | "contexto"
  | "roteador"
  | "react"
  | "planExecute"
  | "reflect"
  | "resposta";

export type RouteName = "react" | "planExecute" | "reflect";
export type RouteSource = "router" | "override" | "fallback";

export type TraceEvent =
  | { type: "thought"; content: string; node: GraphNode }
  | { type: "action"; tool: ToolName; args: Record<string, unknown>; content?: string; node: GraphNode }
  | { type: "observation"; content: string; tool?: ToolName; node: GraphNode }
  | { type: "plan"; steps: string[]; content?: string; node: GraphNode }
  | { type: "critique"; content: string; node: GraphNode }
  | { type: "route"; route: RouteName; reason: string; source?: RouteSource; node: "roteador" }
  | { type: "answer"; content: string; node: GraphNode };
```

## Regras por evento

| Evento | Campos obrigatórios | Campos opcionais | Nós possíveis |
|--------|---------------------|------------------|---------------|
| `thought` | `node`, `content` | — | `react`, `planExecute`, `reflect` |
| `action` | `node`, `tool`, `args` | `content` | `react`, `planExecute`, `reflect` |
| `observation` | `node`, `content` | `tool` | `react`, `planExecute`, `reflect` |
| `plan` | `node`, `steps` | `content` | `planExecute`, `reflect` |
| `critique` | `node`, `content` | — | `planExecute`, `reflect` |
| `route` | `node: "roteador"`, `route`, `reason` | `source` (sempre emitido pelo grafo) | `roteador` |
| `answer` | `node`, `content` | — | `resposta` (no grafo) / estratégia (standalone) |

Invariantes:

- Nenhum evento tem `node` ausente, vazio ou fora de `GraphNode`.
- `reason` do evento `route` é string não vazia após `trim`.
- `source` é exatamente `"router"`, `"override"` ou `"fallback"`.
- Evento `route` existe uma vez no trace do grafo unificado; trace de estratégia standalone (arena) não tem `route`.
- No trace retornado pelo `/chat`, há exatamente um evento `answer`, sempre o último, com `node: "resposta"` e `content` igual a `answer` da resposta HTTP.
- `source: "fallback"` sempre tem `route: "react"`.

## Produtores por estratégia (standalone)

| Origem | `node` estampado nos eventos |
|--------|------------------------------|
| `createReactStrategy` / `messagesToTrace(messages, "react")` | `react` |
| `createPlanAndExecuteStrategy` (planner, executor ReAct interno, replanner) | `planExecute` |
| `withReflection` (eventos `critique`) | `reflect` |
| `messagesToTrace(messages, node)` | recebe o `node` por parâmetro (obrigatório) |

No grafo unificado, o nó de estratégia retaggeia todos os eventos para o nó executado (`react`, `planExecute` ou `reflect`), independentemente do nó original.

## Formatação determinística (`formatTrace`)

- Trace vazio → `"(trace vazio)"`.
- Todo evento é prefixado com `${index}. [${event.node}] `.
- `thought`: `${index}. [${node}] thought: ${content}` (continuação indentada em 3 espaços).
- `action`: `${index}. [${node}] action: ${tool}(${stableStringify(args)})` + conteúdo opcional com continuação indentada.
- `observation`: `${index}. [${node}] observation [${tool}]: ${content}` (ou sem `[tool]` quando ausente).
- `plan`: `${index}. [${node}] plan: 1) ...; 2) ...`.
- `critique`: `${index}. [${node}] critique: ${content}`.
- `route`: `${index}. [roteador] route: ${route} (${source}) — ${reason}`; quebras de linha em `reason` são normalizadas (`\r\n` → `\n`) e a continuação é indentada em 3 espaços.
- `answer`: `${index}. [${node}] answer: ${content}`.

Garantias:

- Mesma lista de eventos → saída idêntica caractere a caractere.
- Normalização de `\r\n` e `trim` de conteúdo preservada do contrato anterior.
- Eventos `route` com `reason` multilinha continuam legíveis e determinísticos.

## Exemplo de trace do `/chat`

```json
[
  {
    "type": "route",
    "route": "react",
    "reason": "Pedido direto com poucas ferramentas.",
    "source": "router",
    "node": "roteador"
  },
  {
    "type": "thought",
    "content": "Vou listar os alertas em disparo.",
    "node": "react"
  },
  {
    "type": "action",
    "tool": "list_alerts",
    "args": { "status": "firing" },
    "node": "react"
  },
  {
    "type": "observation",
    "tool": "list_alerts",
    "content": "[{\"id\":\"alert-001\"}]",
    "node": "react"
  },
  {
    "type": "answer",
    "content": "Há 1 alerta em disparo.",
    "node": "resposta"
  }
]
```

Formatação correspondente:

```text
1. [roteador] route: react (router) — Pedido direto com poucas ferramentas.
2. [react] thought: Vou listar os alertas em disparo.
3. [react] action: list_alerts({"status":"firing"})
4. [react] observation [list_alerts]: [{"id":"alert-001"}]
5. [resposta] answer: Há 1 alerta em disparo.
```
