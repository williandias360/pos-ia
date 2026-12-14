# Contract: Prompt Composition com Memórias

**Feature**: `008-semantic-memory` | **Date**: 2026-12-09

## Function

```ts
// src/agents/history.ts
export interface PromptCompositionInput {
  history: ReadonlyArray<{ role: "user" | "assistant"; content: string }>;
  memories: ReadonlyArray<string>; // fatos já ordenados pelo recall
  objective: string;
}

export function composePrompt(input: PromptCompositionInput): string;
export function composeHistory(
  history: ReadonlyArray<{ role: "user" | "assistant"; content: string }>,
  objective: string,
): string;
```

- `composeHistory` passa a delegar para `composePrompt({ history, memories: [], objective })`, preservando o comportamento da feature 007.
- `composePrompt` é puro: não muta arrays, objetos ou strings recebidos.

## Layout

Com histórico e memórias:

```text
[Histórico recente da conversa]
Usuário: Liste os alertas.
Assistente: Há 1 alerta crítico.
Usuário: Qual serviço?
Assistente: Checkout.

[Memórias relevantes do usuário]
- Trabalha no time de checkout.
- Prefere alertas agrupados por serviço.

[Pedido atual]
Quais devo priorizar hoje?
```

Somente memórias:

```text
[Memórias relevantes do usuário]
- Trabalha no time de checkout.

[Pedido atual]
Quais devo priorizar hoje?
```

Somente histórico:

```text
[Histórico recente da conversa]
Usuário: ...
Assistente: ...

[Pedido atual]
...
```

Sem histórico e sem memórias:

```text
Quais devo priorizar hoje?
```

## Rules

1. Blocos são sempre nesta ordem: histórico, memórias, pedido atual.
2. Cada bloco presente é separado do seguinte por uma linha em branco.
3. Fatos são renderizados como `- <fato>`, na ordem recebida de `recall`.
4. Nenhum score, id, embedding ou metadado de memória entra no prompt.
5. Sem fatos, o bloco de memórias é totalmente omitido.
6. Sem histórico, o bloco de histórico é totalmente omitido.
7. Sem nenhum dos dois, `objective` é devolvido exatamente como recebido.
8. A função não altera o comportamento da reflexão: o feedback continua sendo anexado pela estratégia refletida.
9. O recall é executado uma única vez por turno; a composição não é refeita por tentativa.

## Integration

```ts
const recalled = request.userId
  ? await memoryStore.recall(request.userId, request.message)
  : [];

const objective = composePrompt({
  history,
  memories: recalled.map((item) => item.memory.fact),
  objective: request.message,
});
```

- `history` vem de `conversationStore.lastMessages` (até 12).
- `memories` vem de `memoryStore.recall` (até 3, score >= 0.3, ordenado).
- `objective` é a mensagem atual já validada/trimada.
- Sem `userId`, `memories` é `[]` e o resultado é idêntico ao da feature 007.

## Test Contract

- `composeHistory([], objective) === objective`.
- `composePrompt` com histórico e memórias produz exatamente o layout acima.
- Blocos vazios são omitidos.
- Ordem dos fatos é preservada.
- Entradas congeladas (`Object.freeze`) não causam erro e permanecem iguais.
