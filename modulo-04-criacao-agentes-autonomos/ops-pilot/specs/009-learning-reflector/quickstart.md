# Quickstart: Reflector de Aprendizado

**Feature**: `009-learning-reflector` | **Date**: 2026-12-09

Guia de validação end-to-end. Os cenários offline usam fakes determinísticos e `":memory:"`; nenhum deles baixa modelo ou acessa rede.

## Prerequisites

- Node.js 24 LTS e dependências instaladas (`npm install`).
- `node:sqlite` e `node:async_hooks` são built-in; nenhum banco externo.
- Para o cenário manual com modelo real, é necessário `OPENROUTER_API_KEY` e `OPENROUTER_MODEL` no ambiente de runtime. Nunca versionar segredos.
- A feature 008 (memória semântica) deve estar presente, pois `forgetByFact` reutiliza a tabela `memories`.

---

## 1. Suíte determinística (offline)

```bash
npm run typecheck
npm test
```

Expected:

- `tsc --noEmit` sem erros.
- `node:test` passa integralmente com **302 testes** (67 novos desta feature), incluindo:
  - `src/tests/learning-fact.test.ts`
  - `src/tests/learning-evaluator.test.ts`
  - `src/tests/learning-service.test.ts`
  - `src/tests/forget-preference-tool.test.ts`
  - `src/tests/memory-forget-fact.test.ts`
  - `src/tests/learning-chat.test.ts`
  - testes de chat e memória existentes.
- Nenhum arquivo é criado em `data/` pela suíte.
- Nenhum download de modelo e nenhuma chamada de rede.

---

## 2. Normalização e segredos (offline)

Validação pura, sem banco e sem modelo:

```bash
node --import tsx --input-type=module -e '
  import { normalizeLearnedFact } from "./src/learning/fact.ts";
  import { containsSecret } from "./src/learning/secrets.ts";

  console.log("ok", normalizeLearnedFact("  Prefiro alertas por serviço  "));
  console.log("multilinha", normalizeLearnedFact("linha 1\nlinha 2"));
  console.log("senha", containsSecret("Minha senha é hunter2"));
  console.log("comum", containsSecret("Prefiro alertas agrupados por serviço."));
'
```

Expected:

```text
ok Prefiro alertas por serviço
multilinha undefined
senha true
comum false
```

O contrato completo está em [`contracts/fact-guards.md`](./contracts/fact-guards.md).

---

## 3. Avaliador com saída estruturada (offline)

Usar `ScriptedChatModel` com uma resposta JSON ou `tool_calls` representando:

```json
{ "hasLearning": true, "fact": "Trabalho no time de checkout." }
```

Verificar:

| Cenário | Resultado esperado |
|---------|--------------------|
| decisão válida | `hasLearning` e `fact` retornados |
| decisão sem `fact` | `LearningOutputError` genérico |
| `hasLearning` como texto | `LearningOutputError` genérico |
| modelo lança | `LearningOutputError` genérico |
| mensagem/fato não aparecem no erro | `error.message` genérico |

Referência: [`contracts/learning-evaluator.md`](./contracts/learning-evaluator.md).

---

## 4. Serviço de aprendizado (offline)

Com `FakeLearningEvaluator` e `FakeMemoryStore`:

| Cenário | Resultado esperado |
|---------|--------------------|
| `hasLearning: true` + fato válido | `learned`; `remember` chamado uma vez |
| `hasLearning: false` | `not_learned`; nenhuma gravação |
| fato vazio, multilinha ou 501 caracteres | `not_learned`; nenhuma gravação |
| fato com senha/token/JWT/connection string | `secret`; nenhuma gravação |
| fato já existente | `duplicate`; `created: false` |
| avaliador lança | `failed`; sem rejeição |
| `remember` lança | `failed`; sem rejeição |
| `schedule` chamado | retorna imediatamente; `evaluate` roda depois |

Referência: [`contracts/learning-service.md`](./contracts/learning-service.md).

---

## 5. Esquecimento por texto (offline)

Com `SqliteMemoryStore` em `":memory:"` e embeddings fake:

```ts
await store.remember("user-a", "Prefiro alertas por serviço.");
await store.remember("user-b", "Prefiro alertas por serviço.");

const result = await store.forgetByFact(
  "user-a",
  "- PREFIRO   ALERTAS POR SERVIÇO.",
);

console.log(result); // { removed: true, removedCount: 1 }
```

Verificar:

| Cenário | Resultado esperado |
|---------|--------------------|
| caixa, bullet e espaços | correspondência encontrada |
| fato semanticamente parecido | nada removido |
| mesmo fato em `user-b` | permanece intacto |
| segunda chamada | `{ removed: false, removedCount: 0 }` |
| duplicatas exatas do mesmo usuário | todas removidas; `removedCount` correto |
| fato inexistente | `{ removed: false, removedCount: 0 }` |

Referência: [`contracts/forget-preference.md`](./contracts/forget-preference.md).

---

## 6. Ferramenta `forget_preference` (offline)

Dentro de `runWithChatTurn`:

```ts
const turn = createLearningTurn();
const tools = createMemoryTools(store);
const tool = tools.find((candidate) => candidate.name === "forget_preference")!;

const result = await runWithChatTurn({ userId: "user-a", turn }, () =>
  tool.invoke({ fact: "Prefiro alertas por serviço." }),
);

console.log(result); // {"removed":true,"removedCount":1}
console.log(turn.forgetUsed); // true
```

Verificar:

- Sem `userId` no contexto → `removed: false`, nada removido.
- Falha da memória → resultado seguro, sem exceção.
- A ferramenta não é exposta por `createAgentTools`, arena, bench ou MCP.
- A descrição orienta pedido explícito e cópia do texto exato do bloco de memórias.

---

## 7. Integração com o chat (offline)

Com `FakeLearningScheduler` injetado em `createApp`:

| Cenário | Resultado esperado |
|---------|--------------------|
| turno `200` com `userId` | `schedule` chamado uma vez com `{ userId, message }` |
| turno sem `userId` | `schedule` não chamado |
| estratégia lança | `500`; `schedule` não chamado |
| timeout | `504`; `schedule` não chamado |
| `forget_preference` usado | `schedule` não chamado; fato removido |
| scheduler lança | resposta continua `200` |
| resposta `200` | exatamente `answer`, `trace`, `metrics`, `conversationId` |

Também verificar:

- O fato aprendido não aparece no prompt do turno corrente.
- Em um turno posterior com mensagem semanticamente relacionada, o fato pode ser recuperado pelo recall da feature 008.
- Nenhuma métrica nova é adicionada.

Referência: [`contracts/chat-learning.md`](./contracts/chat-learning.md).

---

## 8. Fluxo aprendido → recuperado (offline)

Com `SqliteMemoryStore` em `":memory:"`, embeddings fake e `LearningService`:

1. `evaluate({ userId: "user-a", message: "Trabalho no time de checkout." })` com avaliador devolvendo esse fato.
2. `recall("user-a", "Qual time cuida dos pagamentos?")`.
3. Expected: o fato aparece no top-3, desde que o score fake atenda ao mínimo `0.3`.

Isso prova o encadeamento da feature 009 com a feature 008 sem modelo real.

---

## 9. Cenário manual com modelo real (opcional)

```bash
export OPSPILOT_DB="/tmp/opspilot-learning/opspilot.db"
rm -rf /tmp/opspilot-learning
npm run dev
```

Em outro terminal:

```bash
curl -s -X POST http://localhost:3000/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"Trabalho no time de checkout e prefiro alertas agrupados por serviço.","userId":"willian"}' | jq
```

Expected:

- `200` com o contrato atual.
- O turno é respondido antes da avaliação de aprendizado.
- Após alguns instantes, o fato pode ser recuperado em um turno posterior:

```bash
curl -s -X POST http://localhost:3000/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"Quais alertas devo priorizar?","userId":"willian"}' | jq
```

Para esquecer:

```bash
curl -s -X POST http://localhost:3000/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"Esqueça que eu prefiro alertas agrupados por serviço.","userId":"willian"}' | jq
```

- O assistente deve chamar `forget_preference` com o texto exato exibido no bloco de memórias.
- O turno de esquecimento não gera novo aprendizado.
- O fato deixa de aparecer em recalls posteriores.

A primeira execução pode baixar o modelo de embeddings para `.cache/`; execuções seguintes reutilizam o cache. Nenhum segredo deve ser enviado nas mensagens de teste.

---

## 10. Falhas e bordas

| Cenário | Verificação |
|---------|-------------|
| `userId` vazio ou > 200 | `400 INVALID_BODY` antes de qualquer aprendizado |
| sem `userId` | nenhuma avaliação, gravação, recall ou remoção |
| avaliador indisponível | chat continua; nenhuma exceção vaza |
| memória indisponível no aprendizado | chat continua; nenhuma exceção vaza |
| memória indisponível no esquecimento | ferramenta devolve `{ removed: false, removedCount: 0 }` |
| saída estruturada inválida | nada é gravado; chat continua |
| fato com segredo | nada é gravado; segredo não aparece em erro/log |
| duas conversas simultâneas do mesmo usuário | dedup do store evita linha duplicada |
| fato aprendido abaixo de 0,3 no recall | permanece armazenado, mas não é injetado |
| turno com reflexão ou plano-e-execução | aprendizado ocorre após a resposta final; ferramenta disponível |
| turno com erro/timeout/abort | nenhum aprendizado |
| reinício do processo antes do `setImmediate` | fato pode ser perdido (best-effort documentado) |

---

## Out of Scope

- Endpoints HTTP para listar, criar ou esquecer memórias.
- Backfill de conversas existentes.
- Fila, retry ou garantia de entrega do aprendizado.
- Aprendizado sem `userId`.
- Busca semântica para esquecimento.
- Métrica, alerta ou auditoria de aprendizado.
- Alterações em arena, bench, CLIs ou MCP.
- Autenticação/autorização de `userId`.

---

## 11. Resultado da implementação (2026-12-11)

Validação executada offline, sem `.env`, sem rede e sem download do modelo.

| Item | Resultado |
|------|-----------|
| `npm run typecheck` | sem erros |
| `npm test` | 302 testes, 302 passando, 0 falhas |
| Arquivos em `data/` | inalterados pela suíte (`ops-store.json` e `opspilot.db` mantiveram mtime e tamanho) |
| `src/arena.ts`, `src/bench.ts`, `src/mcp/` | sem alterações de produção |
| `createAgentTools` | continua sem `forget_preference` |
| Runtime HTTP | `forget_preference` disponível apenas com `memoryStore` |

Cenários observados:

```json
{
  "normalize": "Prefiro alertas por serviço",
  "secretPassword": true,
  "commonFact": false,
  "service": {
    "learned": { "status": "learned", "created": true },
    "notLearned": { "status": "not_learned", "created": false },
    "invalidFact": { "status": "not_learned", "created": false },
    "secret": { "status": "secret", "created": false },
    "duplicate": { "status": "duplicate", "created": false },
    "evaluatorFailure": { "status": "failed", "created": false },
    "memoryFailure": { "status": "failed", "created": false }
  },
  "forgetByFact": {
    "first": { "removed": true, "removedCount": 1 },
    "second": { "removed": false, "removedCount": 0 },
    "userBRemaining": 1
  },
  "tool": {
    "result": { "removed": true, "removedCount": 1 },
    "forgetUsed": true,
    "agentToolsExposeForget": false
  },
  "chat": {
    "status": 200,
    "keys": ["answer", "conversationId", "metrics", "trace"],
    "scheduled": [{ "userId": "user-a", "message": "Trabalho no time de checkout." }]
  }
}
```

- `normalizeLearnedFact("linha 1\nlinha 2")` retornou `undefined`.
- O fato aprendido foi recuperado em um recall posterior no teste `learning-recall.test.ts`.
- Um turno com `forget_preference` removeu o fato e não agendou aprendizado.
- Nenhum segredo, mensagem ou fato apareceu em resultado de erro ou log.
