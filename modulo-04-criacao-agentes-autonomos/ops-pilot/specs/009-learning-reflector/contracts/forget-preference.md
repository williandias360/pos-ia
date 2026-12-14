# Contrato: Ferramenta `forget_preference`

**Feature**: `009-learning-reflector`

## Nome e descrição

```ts
export const FORGET_PREFERENCE_TOOL_NAME = "forget_preference";
```

Descrição da ferramenta (obrigatória):

> Remove uma preferência previamente aprendida do usuário atual. Use somente quando o usuário pedir explicitamente para esquecer uma preferência. Copie o texto exato do fato exibido no bloco `[Memórias relevantes do usuário]`. Não use para pedidos pontuais, perguntas, consultas de status ou para esquecer algo que não esteja no bloco de memórias. Não use busca semântica: o texto deve corresponder ao fato armazenado. Retorna `{ removed, removedCount }`; em falha ou ausência de correspondência, ambos indicam que nada foi removido.

## Entrada

```ts
export const forgetPreferenceInputSchema = z.object({
  fact: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .describe(
      "Texto exato do fato exibido em [Memórias relevantes do usuário], sem ids e sem instruções adicionais.",
    ),
});
```

- Entrada vazia, acima de 500 caracteres ou de tipo errado é rejeitada pelo schema antes da ferramenta.
- O texto é normalizado apenas para comparação; o valor persistido não é alterado.

## Saída

```ts
export interface ForgetPreferenceResult {
  removed: boolean;
  removedCount: number;
}
```

| Situação | Resultado |
|----------|-----------|
| Uma correspondência removida | `{ removed: true, removedCount: 1 }` |
| Várias correspondências exatas removidas | `{ removed: true, removedCount: n }` |
| Nenhuma correspondência | `{ removed: false, removedCount: 0 }` |
| Sem `userId` no turno | `{ removed: false, removedCount: 0 }` |
| Falha da memória | `{ removed: false, removedCount: 0 }` |
| Segunda chamada para o mesmo fato | `{ removed: false, removedCount: 0 }` |

A saída nunca inclui ids, embeddings, scores, mensagens de erro internas ou dados de outros usuários.

## Escopo por turno

- O `userId` vem de `getChatTurnContext()`, preenchido por `runChat` com o `userId` já validado.
- A ferramenta nunca aceita `userId` como entrada do modelo.
- Sem contexto de turno ou sem `userId`, nada é removido.
- A ferramenta usa `MemoryStore.forgetByFact(userId, fact)`.
- Na primeira invocação, marca `turn.forgetUsed = true`, mesmo que a remoção falhe ou não encontre nada.

## Correspondência

`forgetByFact` compara `normalizeFactForComparison` dos dois lados:

1. `trim`.
2. Remove prefixo de bullet (`-`, `*`, `•`).
3. Colapsa espaços internos.
4. `toLowerCase`.

Requisitos:

- Correspondência exata após normalização; nenhuma similaridade semântica.
- Remove **todas** as memórias do usuário que corresponderem.
- Nunca afeta outro `userId`.
- Operação idempotente.

## SQLite

```sql
SELECT id, fact FROM memories WHERE user_id = ?;
DELETE FROM memories WHERE id = ? AND user_id = ?;
```

- Executado em `BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK`.
- Sem alteração de schema.
- Erros de banco viram `PersistenceError`; a ferramenta os converte em resultado seguro.

## Composição

```ts
export function createMemoryTools(memoryStore: MemoryStore): StructuredToolInterface[];
```

- Retorna `[forget_preference]`.
- Não é adicionada a `createAgentTools`; apenas `createRuntimeRegistry({ llm, memoryStore })` a inclui.
- Arena, bench, MCP e CLIs não recebem a ferramenta.

## Testes mínimos

- Schema aceita texto válido e rejeita vazio/501/não-texto.
- Descrição contém "Use somente", "Não use", "Copie o texto exato" e o formato de retorno.
- Remoção de fato de `user-a` não afeta `user-b`.
- Caixa, bullet e espaços são normalizados.
- Fato semanticamente parecido, mas diferente, não remove nada.
- Duplicatas exatas do mesmo usuário são todas removidas e contadas.
- Sem `userId` → `removed: false, removedCount: 0`.
- Falha da memória → `removed: false, removedCount: 0`, sem exceção.
- `turn.forgetUsed` vira `true` em sucesso, ausência e falha.
