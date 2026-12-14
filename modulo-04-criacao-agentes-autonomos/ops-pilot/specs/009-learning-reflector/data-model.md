# Data Model: Reflector de Aprendizado

**Feature**: `009-learning-reflector` | **Date**: 2026-12-09

Todas as entidades abaixo são derivadas da [spec](./spec.md). Reutilizamos a tabela `memories` e a entidade `Memory` da feature 008; esta iteração adiciona decisão, contexto de turno e operação de esquecimento por texto.

## LearningDecision

Decisão estruturada produzida pelo avaliador para um turno.

```ts
export interface LearningDecision {
  hasLearning: boolean;
  fact: string;
}
```

| Campo | Tipo | Regra |
|-------|------|-------|
| `hasLearning` | `boolean` | `false` descarta o fato, mesmo que `fact` tenha texto |
| `fact` | `string` | candidato; só é considerado quando `hasLearning` é `true` |

Schema:

```ts
export const learningDecisionSchema = z.object({
  hasLearning: z.boolean(),
  fact: z.string(),
});
```

- No máximo uma decisão por turno.
- Saída ausente, com tipo errado, JSON inválido ou sem os campos obrigatórios é inválida e não grava nada.
- A mensagem do erro nunca inclui a mensagem do usuário nem o fato candidato.

## LearnedFact

Fato durável aceito para persistência.

```ts
export interface LearnedFact {
  userId: string;
  fact: string;      // normalizado e validado
  createdAt: string; // gerado pelo MemoryStore
}
```

Regras de normalização (`normalizeLearnedFact`):

| Entrada | Resultado |
|---------|-----------|
| `"  Prefiro alertas por serviço  "` | `"Prefiro alertas por serviço"` |
| `""`, `"   "`, `null`, número | descartado |
| texto com `\n` ou `\r` | descartado |
| texto com mais de 500 caracteres após trim | descartado |
| texto com exatamente 500 caracteres | aceito |
| texto com bullet inicial | preservado (o bullet só é removido na comparação de esquecimento) |

O fato é persistido como `Memory.fact` pelo `MemoryStore.remember`, que ainda aplica trim, deduplicação semântica e embedding.

## LearningTurn

Estado efêmero do turno, usado para decidir se o aprendizado pode rodar.

```ts
export interface LearningTurn {
  forgetUsed: boolean;
}

export interface ChatTurnContext {
  userId: string;
  turn: LearningTurn;
}
```

- Criado por `runChat` quando há `userId`.
- Propagado por `AsyncLocalStorage` (`runWithChatTurn`).
- `forgetUsed` começa `false` e vira `true` na primeira invocação de `forget_preference`, mesmo que o fato não exista ou a memória falhe.
- Não é persistido, não é compartilhado entre requisições e não aparece na resposta.
- Sem `userId`, não há contexto de turno.

## LearningRequest

Entrada do serviço de aprendizado.

```ts
export interface LearningRequest {
  userId: string;
  message: string; // última mensagem do usuário no turno
}
```

- `message` é exatamente `request.message` já validado e trimado pelo schema HTTP.
- Histórico, resposta do assistente, trace e prompt não são usados.
- Aprendizado só é agendado depois de estratégia concluída e turno persistido.

## LearningResult

Resultado interno da avaliação, sem conteúdo sensível.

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

| Status | Significado | Efeito |
|--------|-------------|--------|
| `learned` | fato novo gravado | uma linha em `memories` |
| `duplicate` | `remember` deduplicou | nenhuma linha nova |
| `not_learned` | `hasLearning: false` ou fato inválido | nada gravado |
| `invalid` | saída/entrada inválida | nada gravado |
| `secret` | barreira determinística rejeitou | nada gravado |
| `failed` | avaliador ou memória falhou | nada gravado; chat intacto |

`LearningResult` é usado apenas em testes e composição interna; não vai para a resposta HTTP.

## ForgetPreferenceInput / ForgetPreferenceResult

Entrada e saída da ferramenta `forget_preference`.

```ts
export interface ForgetPreferenceInput {
  fact: string; // texto copiado do bloco de memórias
}

export interface ForgetPreferenceResult {
  removed: boolean;
  removedCount: number;
}
```

Schema de entrada:

```ts
export const forgetPreferenceInputSchema = z.object({
  fact: z.string().trim().min(1).max(500).describe(
    "Texto exato do fato exibido em [Memórias relevantes do usuário].",
  ),
});
```

- `removed: true` somente quando ao menos uma memória do usuário foi removida.
- `removedCount` é o número de linhas removidas (pode ser maior que 1 se houver duplicatas exatas).
- Sem correspondência, sem `userId` ou em falha da memória: `{ removed: false, removedCount: 0 }`.
- Nenhum id, embedding, score ou dado de outro usuário é retornado.

## Normalização de comparação

`normalizeFactForComparison` é usada por `forgetByFact`:

1. `trim`.
2. Remove um prefixo de bullet (`-`, `*` ou `•`) seguido de espaço.
3. Colapsa sequências de espaços em um único espaço.
4. Aplica `toLowerCase`.

Exemplos:

| Armazenado | Pedido | Correspondência |
|------------|--------|-----------------|
| `Prefiro alertas por serviço.` | `prefiro alertas por serviço.` | sim |
| `Prefiro alertas por serviço.` | `- PREFIRO   ALERTAS POR SERVIÇO.` | sim |
| `Prefiro alertas por serviço.` | `Prefiro alertas agrupados.` | não |
| `Prefiro alertas por serviço.` | `• prefiro alertas por serviço.` | sim |

## MemoryStore (alterado)

```ts
export interface MemoryStore {
  remember(userId: string, fact: string): Promise<RememberResult>;
  recall(userId: string, query: string): Promise<RecalledMemory[]>;
  forget(userId: string, memoryId: string): Promise<boolean>;
  forgetByFact(userId: string, fact: string): Promise<ForgetByFactResult>; // NOVO
}

export interface ForgetByFactResult {
  removed: boolean;
  removedCount: number;
}
```

### `forgetByFact` no SQLite

1. Normaliza `userId` e `fact`; entrada vazia lança `InvalidMemoryError`.
2. Abre `BEGIN IMMEDIATE`.
3. `SELECT id, fact FROM memories WHERE user_id = ?`.
4. Compara `normalizeFactForComparison(row.fact)` com o alvo normalizado.
5. Remove todas as correspondências com `DELETE FROM memories WHERE id = ? AND user_id = ?`.
6. `COMMIT` e devolve `{ removed: correspondências > 0, removedCount: correspondências }`.
7. Em erro, `ROLLBACK` e propaga erro tipado (`PersistenceError` quando não for domínio).

Não há alteração de schema: a tabela continua com `(id, user_id, fact, embedding, created_at)`.

## Fluxo do chat

```text
POST /chat
  ├─ valida userId (400 se inválido)
  ├─ carrega/cria conversa (404 se inexistente)
  ├─ seleciona estratégia (422 se desconhecida)
  ├─ recall(userId, message)
  ├─ compõe prompt (histórico → memórias → pedido)
  ├─ executa estratégia dentro de runWithChatTurn({ userId, turn })
  │    └─ forget_preference pode marcar turn.forgetUsed = true
  ├─ persiste turno
  ├─ se userId && !turn.forgetUsed: learning.schedule({ userId, message })
  └─ responde 200 { answer, trace, metrics, conversationId }
```

- Falha em recall, estratégia, timeout ou append: nenhum agendamento.
- `learning.schedule` é não bloqueante e qualquer falha dele é contida.
- O fato aprendido não entra no prompt do turno corrente; só em recalls futuros.
- A resposta `200` não ganha campos nem métricas.

## Barreira de segredos

`containsSecret(fact)` rejeita, no mínimo:

| Categoria | Exemplos de padrão |
|-----------|--------------------|
| Senha | `senha`, `password`, `passwd`, `pwd` |
| Token/chave | `token`, `api key`, `api_key`, `secret`, `client secret`, `private key` |
| Credencial | `credencial`, `credential`, `cookie de sessão` |
| Cabeçalho | `Authorization: Bearer <token>`, `Basic <base64>` |
| Chave privada | bloco `-----BEGIN ... PRIVATE KEY-----` |
| JWT | `eyJ...eyJ...` com três segmentos |
| Prefixos conhecidos | `sk-`, `ghp_`, `gho_`, `github_pat_`, `xoxb-`, `xoxp-` |
| Connection string | `scheme://usuario:senha@host` |
| Alta entropia | token contínuo com 32+ caracteres, letras e dígitos, entropia estimada alta |

- A checagem é conservadora: casos ambíguos são tratados como segredo.
- O fato é descartado sem ser gravado e sem aparecer em erro/log.

## Relacionamentos

- `LearningDecision` pertence a um turno e a um `userId` lógico.
- `LearnedFact` vira uma `Memory` do mesmo `userId`.
- `LearningTurn` conecta a execução da estratégia ao agendamento do aprendizado.
- `ForgetPreferenceInput`/`Result` operam somente sobre `Memory` do `userId` do turno.
- Nenhum relacionamento novo entre `memories` e as tabelas operacionais ou de conversa.

## Invariantes

- Nenhum fato é aprendido sem `userId`.
- Nenhum segredo é gravado, mesmo quando o avaliador diz `hasLearning: true`.
- No máximo uma memória nova por turno.
- Turno com `forget_preference` não gera aprendizado.
- Falha de aprendizado nunca altera a resposta, o trace, as métricas ou o turno persistido.
- `forgetByFact` nunca cruza usuários e nunca remove por similaridade semântica.
- Nenhuma mensagem, fato ou segredo aparece em erro, log ou resposta.
