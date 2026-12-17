# Contract: Trace Events com Fallback

**Feature**: `015-model-fallback-resilience` | **Date**: 2026-12-16

Contrato aditivo ao trace compartilhado da feature 014. O campo `node` continua obrigatório em todo evento e o novo tipo `fallback` registra a troca para o modelo reserva.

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
  | {
      type: "action";
      tool: ToolName;
      args: Record<string, unknown>;
      content?: string;
      node: GraphNode;
    }
  | { type: "observation"; content: string; tool?: ToolName; node: GraphNode }
  | { type: "plan"; steps: string[]; content?: string; node: GraphNode }
  | { type: "critique"; content: string; node: GraphNode }
  | {
      type: "route";
      route: RouteName;
      reason: string;
      source?: RouteSource;
      node: "roteador";
    }
  | { type: "fallback"; from: string; to: string; node: GraphNode }
  | { type: "answer"; content: string; node: GraphNode };
```

## Regras do evento `fallback`

| Campo | Tipo | Regra |
|-------|------|-------|
| `type` | `"fallback"` | Discriminante |
| `from` | string | Nome do modelo primário configurado |
| `to` | string | Nome do modelo reserva configurado |
| `node` | `GraphNode` | Nó que originou a chamada: `roteador`, `react`, `planExecute` ou `reflect` |

- Emitido uma vez por acionamento efetivo do reserva.
- Não emitido quando o primário sucede após retry, quando não há reserva ou quando a falha é apenas de decisão de rota.
- `from` e `to` nunca são vazios e nunca são iguais.
- `node` é sempre um nó válido; o evento não usa `contexto` nem `resposta`, pois a chamada de modelo não ocorre nesses nós.
- O evento não substitui `route`: um turno pode ter `route` de fallback para `react` sem evento `fallback` de modelo, e vice-versa.

## Formatação determinística

`formatTrace` renderiza:

```text
N. [<node>] fallback: <from> → <to>
```

Exemplo:

```text
1. [roteador] route: react (router) — pedido direto
2. [roteador] fallback: primary-model → reserve-model
3. [react] thought: ...
4. [resposta] answer: ...
```

Regras:

- O prefixo `[node]` continua em todos os eventos.
- O separador ` → ` é fixo; os nomes dos modelos não são normalizados além do valor configurado.
- A saída é idêntica caractere a caractere para os mesmos eventos.
- Conteúdo multilinha não é aplicável ao evento `fallback` (nomes de modelo são linhas simples).

## Invariantes do trace consolidado do `/chat`

1. Existe exatamente um evento `route`.
2. Existe exatamente um evento `answer` final, com `node: "resposta"`.
3. Todo evento tem `node` preenchido.
4. Eventos `fallback` do roteador aparecem depois do evento `route` e antes dos eventos da estratégia.
5. Eventos `fallback` da estratégia aparecem depois dos eventos da estratégia e antes do `answer` final, na ordem de ocorrência.
6. Fallback de modelo não remove nem duplica eventos da estratégia.
