# Contrato: Serviço de Aprendizado

**Feature**: `009-learning-reflector`

## Interface

```ts
export interface LearningRequest {
  userId: string;
  message: string;
}

export interface LearningScheduler {
  schedule(request: LearningRequest): void;
}

export interface LearningService extends LearningScheduler {
  evaluate(request: LearningRequest): Promise<LearningResult>;
}

export interface LearningServiceOptions {
  evaluator: LearningEvaluator;
  memoryStore: MemoryStore;
}

export function createLearningService(
  options: LearningServiceOptions,
): LearningService;
```

## `schedule`

- Retorna `void` imediatamente.
- Agenda `evaluate` com `setImmediate`.
- Não retorna promise e nunca rejeita para o chamador.
- Pode ser chamado apenas depois de um turno bem-sucedido.
- Se o processo encerrar antes da execução, o fato pode ser perdido (best-effort documentado na spec).

## `evaluate`

Ordem exata:

1. Validar `userId` e `message` não vazios após trim; se inválidos, `{ status: "invalid", created: false }`.
2. Chamar `evaluator.evaluate(message)`.
3. Se `hasLearning` for `false`, `{ status: "not_learned", created: false }`.
4. Normalizar `fact` com `normalizeLearnedFact`; se `undefined`, `{ status: "not_learned", created: false }`.
5. Aplicar `containsSecret(fact)`; se verdadeiro, `{ status: "secret", created: false }`.
6. Chamar `memoryStore.remember(userId, fact)`.
7. Se `created` for `true`, `{ status: "learned", created: true }`; caso contrário, `{ status: "duplicate", created: false }`.

Qualquer exceção em qualquer passo é capturada e vira `{ status: "failed", created: false }`. `evaluate` nunca rejeita.

## Resultado

```ts
export type LearningStatus =
  | "learned"
  | "duplicate"
  | "not_learned"
  | "invalid"
  | "secret"
  | "failed";

export interface LearningResult {
  status: LearningStatus;
  created: boolean;
}
```

- `LearningResult` não contém o fato, a mensagem, o id da memória, o embedding ou o erro original.
- `duplicate` é sucesso de contenção: a deduplicação da feature 008 já existia.

## Garantias

- No máximo uma chamada a `remember` por `evaluate`.
- Nenhuma chamada a `remember` quando `hasLearning` é `false`, o fato é inválido ou há segredo.
- Nenhuma exceção escapa de `evaluate` ou de `schedule`.
- Nenhum log de conteúdo.
- O mesmo `userId` da requisição é usado; nunca outro.

## Composição no runtime

```ts
const llm = createChatModelFromEnv();
const memoryStore = createSqliteMemoryStore();
const learning = createLearningService({
  evaluator: createModelLearningEvaluator(llm),
  memoryStore,
});
```

O `llm` é o mesmo do chat; o `memoryStore` é o mesmo usado por `recall` e por `forget_preference`.

## Testes mínimos

- `hasLearning: false` → `not_learned`, zero chamadas a `remember`.
- Fato válido → `learned`, uma chamada com o texto trimado.
- Fato vazio/multilinha/501 caracteres → `not_learned`, zero chamadas.
- Segredo mesmo com `hasLearning: true` → `secret`, zero chamadas.
- Dedup do store → `duplicate`, `created: false`.
- Avaliador lança → `failed`, sem rejeição.
- `remember` lança → `failed`, sem rejeição.
- `schedule` retorna antes de `evaluate` terminar.
- Nenhum resultado contém o fato ou a mensagem.
