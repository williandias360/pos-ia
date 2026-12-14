# Contrato: Chat com Aprendizado

**Feature**: `009-learning-reflector`

## Requisição

Nenhum campo novo. O aprendizado usa o `userId` já existente:

```ts
export interface ChatRequest {
  message: string;
  conversationId?: string;
  strategy: string;
  reflect: boolean;
  userId?: string; // opcional, trim, 1..200
}
```

- Sem `userId`: nenhuma avaliação, gravação, recall ou remoção.
- `userId` inválido continua resultando em `400 INVALID_BODY` com issue em `userId`, antes de qualquer execução.

## Resposta

Inalterada:

```ts
export interface ChatResponseBody {
  answer: string;
  trace: TraceEvent[];
  metrics: ChatMetrics;
  conversationId: string;
}
```

- Nenhum campo `learnedFact`, `learning` ou `forget`.
- Nenhuma métrica nova; `llmCalls` e `historyMessages` não incluem a avaliação de aprendizado.
- O fato aprendido não é injetado no prompt do turno corrente.

## Ordem de execução

```text
1. Validar o corpo (zod)                         → 400
2. Criar/carregar conversa                       → 404
3. Selecionar estratégia                         → 422
4. recall(userId, message)                       → 500 em falha
5. Compor prompt (histórico → memórias → pedido)
6. Executar estratégia com contexto do turno     → 504 em timeout
7. Persistir turno
8. Agendar aprendizado (se aplicável)
9. Responder 200
```

- A estratégia roda dentro de `runWithChatTurn({ userId, turn })`.
- O contexto do turno permite que `forget_preference` use o `userId` correto e marque `turn.forgetUsed`.
- A ordem preserva a precedência de erros existente: `400` → `404` → `422` → `500` → `504`.
- Falha de recall, estratégia, timeout ou append não agenda aprendizado.

## Condições de agendamento

O aprendizado é agendado somente quando **todas** forem verdadeiras:

1. A requisição tem `userId`.
2. A estratégia terminou sem erro.
3. O timeout não venceu.
4. O turno foi persistido com sucesso.
5. `turn.forgetUsed` é `false`.

Se qualquer condição falhar, `LearningScheduler.schedule` não é chamado.

## Agendamento

```ts
learning?.schedule({ userId, message: request.message });
```

- `learning` é opcional na composição; sem ele, o chat funciona como antes.
- A chamada é envolvida em `try/catch`; um scheduler defeituoso não derruba o chat.
- `schedule` não retorna promise e não é aguardado.
- A avaliação recebe apenas `request.message` (última mensagem do usuário).

## Composição

```ts
export interface ChatControllerDependencies {
  registry: StrategyRegistry;
  conversationStore: ConversationStore;
  memoryStore: MemoryStore;
  learning?: LearningScheduler; // NOVO
  timeoutMs?: number;
}

export interface AppDependencies {
  registry: StrategyRegistry;
  conversationStore: ConversationStore;
  memoryStore: MemoryStore;
  learning?: LearningScheduler; // NOVO
  timeoutMs?: number;
}
```

`createRuntimeRegistry` passa a aceitar:

```ts
createRuntimeRegistry({ llm?, memoryStore? })
```

Quando `memoryStore` é informado, o registry inclui `forget_preference`; sem ele, o comportamento é o anterior. Arena, bench e CLIs não usam essa composição.

## Contexto do turno

```ts
export interface LearningTurn {
  forgetUsed: boolean;
}

export interface ChatTurnContext {
  userId: string;
  turn: LearningTurn;
}

export function createLearningTurn(): LearningTurn;
export function runWithChatTurn<T>(
  context: ChatTurnContext,
  operation: () => Promise<T>,
): Promise<T>;
export function getChatTurnContext(): ChatTurnContext | undefined;
```

- Implementado com `AsyncLocalStorage`.
- Uma instância por requisição; nunca compartilhada entre turnos concorrentes.
- `runChat` só cria contexto quando há `userId`.
- A ferramenta lê o contexto; nenhuma estratégia precisa conhecer `userId`.

## Garantias

- A resposta é entregue sem esperar o aprendizado.
- Falha do avaliador, da barreira, da memória ou do scheduler não altera a resposta nem o turno persistido.
- Nenhuma rejeição não tratada escapa.
- Nenhum conteúdo sensível aparece em erro, trace, métrica ou log.
- O isolamento por `userId` é preservado em aprendizado, recall e esquecimento.

## Testes mínimos

- `userId` + turno bem-sucedido → `schedule` chamado uma vez com `{ userId, message }`.
- Sem `userId` → `schedule` não chamado.
- Estratégia lança → `500`, `schedule` não chamado.
- Timeout → `504`, `schedule` não chamado.
- `forget_preference` usado no turno → `schedule` não chamado e memória removida.
- Scheduler lança → resposta continua `200`.
- Resposta `200` mantém exatamente `answer`, `trace`, `metrics`, `conversationId`.
- Métricas não incluem a avaliação de aprendizado.
