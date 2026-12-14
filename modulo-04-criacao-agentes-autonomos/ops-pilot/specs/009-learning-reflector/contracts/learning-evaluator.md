# Contrato: Avaliador de Aprendizado

**Feature**: `009-learning-reflector`

## Interface

```ts
export interface LearningEvaluator {
  evaluate(userMessage: string): Promise<LearningDecision>;
}

export function createModelLearningEvaluator(llm: BaseChatModel): LearningEvaluator;
```

## Schema estruturado

```ts
export const learningDecisionSchema = z.object({
  hasLearning: z.boolean().describe(
    "true somente para fatos duráveis sobre o usuário; false para pedidos pontuais, perguntas, comandos, status, incidentes e segredos.",
  ),
  fact: z.string().describe(
    "Fato durável em uma linha, sem segredos; string vazia quando hasLearning for false.",
  ),
});
```

O avaliador usa `llm.withStructuredOutput(learningDecisionSchema, { name: "learning" })` e valida o retorno com `safeParse`.

## Entrada

- Única mensagem do usuário no turno, já trimada pelo schema HTTP.
- Nunca recebe histórico, resposta do assistente, trace, prompt de sistema do chat ou saída de ferramentas.
- A mensagem não é persistida pelo avaliador e não aparece em erros.

## Prompt de sistema

O prompt fixo deve conter, no mínimo:

1. O papel: extrair **no máximo um** fato durável sobre o usuário.
2. O que é durável: preferência, time, papel, contexto estável e restrição recorrente.
3. O que **não** é durável: pedido pontual, pergunta, comando, consulta de status, instrução sobre incidente específico, contexto temporário.
4. A proibição de segredos: senha, token, chave, cookie, credencial, connection string com credencial.
5. A regra de saída: `hasLearning: false` e `fact: ""` quando não houver fato.
6. Exemplos positivos e negativos.

## Resultado

```ts
export interface LearningDecision {
  hasLearning: boolean;
  fact: string;
}
```

## Falhas

| Situação | Comportamento |
|----------|---------------|
| Modelo lança erro | `LearningOutputError` com mensagem genérica; sem conteúdo |
| Retorno `null`, texto ou tipo errado | `safeParse` falha; `LearningOutputError` |
| Campo obrigatório ausente | `safeParse` falha; `LearningOutputError` |
| `hasLearning` como texto | `safeParse` falha; `LearningOutputError` |
| JSON inválido | `LearningOutputError` |

`LearningOutputError`:

```ts
export class LearningOutputError extends DomainError {
  constructor(message: string, options?: { cause?: unknown }) {
    super("LEARNING_OUTPUT_ERROR", message, options);
  }
}
```

A mensagem pública é fixa (por exemplo, `"O avaliador não produziu uma decisão válida."`) e nunca inclui a mensagem do usuário, o fato candidato ou o payload do modelo.

## Fora de escopo

- Retry automático.
- Múltiplas decisões por turno.
- Persistir a decisão.
- Métrica de chamadas do avaliador.
