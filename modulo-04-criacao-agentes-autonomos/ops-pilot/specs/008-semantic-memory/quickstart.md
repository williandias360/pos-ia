# Quickstart: Memória Semântica por Usuário

**Feature**: `008-semantic-memory` | **Date**: 2026-12-09

Guia de validação end-to-end. Os cenários offline usam `":memory:"` e um provedor de embeddings fake; nenhum deles baixa modelo ou acessa rede.

## Prerequisites

- Node.js 24 LTS e dependências instaladas (`npm install`).
- `@huggingface/transformers` disponível em `node_modules`.
- Nenhum banco externo é necessário; `node:sqlite` é built-in.
- Para o cenário manual com o modelo real, é necessário cache local preenchido ou acesso à rede na primeira execução.
- Nunca versionar segredos; o modelo não usa chave de API.

---

## 1. Suíte determinística (offline)

```bash
npm run typecheck
npm test
```

Expected:

- `tsc --noEmit` sem erros.
- `node:test` passa integralmente, incluindo:
  - `src/tests/memory-vector.test.ts`
  - `src/tests/memory-store.test.ts`
  - `src/tests/memory-recall.test.ts`
  - `src/tests/memory-remember.test.ts`
  - `src/tests/memory-forget.test.ts`
  - `src/tests/memory-failure.test.ts`
  - `src/tests/embeddings.test.ts`
  - `src/tests/memory-chat.test.ts`
  - `src/tests/http-chat.test.ts` e demais testes de chat ajustados.
- Nenhum arquivo é criado em `data/` pela suíte.
- Nenhum download de modelo e nenhuma chamada de rede.

Estado final desta implementação: `235` testes passando (incluindo os 53 novos de memória/embeddings) e `tsc --noEmit` verde.

Cobertura mínima esperada:

| Cenário | Resultado esperado |
|---------|--------------------|
| `remember` de fato novo | linha criada com id, user, fact, embedding e created_at |
| `remember` duplicado > 0,92 | nenhuma linha nova; devolve existente com `created: false` |
| `remember` com similaridade exatamente 0,92 | nova linha (`created: true`) |
| `remember` mesmo fato para dois usuários | duas linhas independentes |
| `remember` concorrente | uma única linha |
| `recall` top-3 | no máximo 3, todos `score >= 0,3`, ordem decrescente |
| `recall` com fato sem palavra em comum | fato relevante retornado |
| `recall` usuário sem memória | `[]` sem gerar embedding |
| `forget` do próprio fato | `true` e fato deixa de aparecer |
| `forget` de outro usuário / id inexistente | `false`, sem alteração |
| embedding BLOB | 1536 bytes, round-trip 384 floats |
| reabrir arquivo temporário | memórias preservadas |
| DDL duas vezes | sem erro e sem perda |

---

## 2. Vetores puros (offline)

Validar produto escalar, ranking e serialização sem banco e sem modelo:

```bash
node --import tsx --input-type=module -e '
  import { dotProduct, rankMemories } from "./src/memory/vector.ts";

  const a = new Float32Array(384);
  a[0] = 1;
  const b = new Float32Array(384);
  b[0] = 0.8;
  b[1] = 0.6;
  const memory = (id) => ({ id, userId: "u", fact: id, createdAt: "2026-01-01T00:00:00.000Z" });

  console.log("dot", dotProduct(a, b).toFixed(4));
  console.log(
    "rank",
    rankMemories(
      [
        { memory: memory("x"), embedding: b },
        { memory: memory("y"), embedding: a },
      ],
      a,
      0.3,
      3,
    ).map((item) => [item.memory.id, item.score.toFixed(4)]),
  );
'
```

Expected:

```text
dot 0.8000
rank [ [ "y", "1.0000" ], [ "x", "0.8000" ] ]
```

O contrato é: produto escalar puro, filtro inclusivo `>= 0.3`, ordenação decrescente, desempate por `createdAt`/`id` e limite 3.

---

## 3. Store em `":memory:"` com embeddings fake (offline)

```bash
node --import tsx --input-type=module -e '
  import { SqliteMemoryStore } from "./src/memory/sqlite-memory-store.ts";

  const fake = {
    dimensions: 384,
    async embed(text) {
      const v = new Float32Array(384);
      // "trabalho no checkout" e "qual time cuida dos pagamentos?" recebem o mesmo eixo
      v[0] = /checkout|pagamento/i.test(text) ? 1 : 0;
      v[1] = /checkout|pagamento/i.test(text) ? 0 : 1;
      return v;
    },
  };

  const store = new SqliteMemoryStore({ path: ":memory:", embeddings: fake });

  const created = await store.remember("willian", "Trabalho no time de checkout.");
  console.log("created", created.created);

  const found = await store.recall("willian", "Qual time cuida dos pagamentos?");
  console.log("recall", found.map((item) => [item.memory.fact, item.score.toFixed(2)]));

  const removed = await store.forget("willian", created.memory.id);
  console.log("forgot", removed, (await store.recall("willian", "pagamentos")).length);
'
```

Expected:

```text
created true
recall [ [ "Trabalho no time de checkout.", "1.00" ] ]
forgot true 0
```

O provider acima é apenas um exemplo determinístico: os textos não compartilham palavras, mas recebem vetores alinhados. Nos testes, o fake é normalizado e cobre também os limiares de dedup/recall.

---

## 4. Deduplicação e isolamento (offline)

Validações automatizadas em `src/tests/memory-store.test.ts`:

| Verificação | Resultado esperado |
|-------------|--------------------|
| mesmo fato duas vezes | segunda chamada `created: false` |
| paráfrase com score > 0,92 | não cria linha |
| score exatamente 0,92 | cria linha |
| mesmo fato para `user-a` e `user-b` | duas linhas |
| `recall("user-a", ...)` | nunca retorna fato de `user-b` |
| `forget("user-b", idDoUserA)` | `false` e fato permanece |
| `remember` concorrente | `COUNT(*) = 1` para o fato |

---

## 5. Contrato HTTP com fake (offline)

```bash
npm test -- --test-name-pattern "memória"
```

Expected em `src/tests/memory-chat.test.ts`:

- `POST /chat` com `userId` e fato relevante injeta o fato no prompt da estratégia fake.
- Mensagem e fato não compartilham palavras, mas o recall acontece.
- Sem `userId`, o prompt não contém bloco de memórias.
- `userId` vazio/whitespace devolve `400` com `path: "userId"`.
- Usuário sem memórias mantém o prompt atual.
- Combinação com histórico: histórico → memórias → pedido atual.
- Falha de recall devolve `500`, não executa a estratégia e não grava turno.
- Resposta `200` continua com `answer`, `trace`, `metrics` e `conversationId`.

Referências: [`contracts/http-chat.md`](./contracts/http-chat.md) e [`contracts/prompt-composition.md`](./contracts/prompt-composition.md).

---

## 6. Persistência entre instâncias (offline)

```bash
export OPSPILOT_DB="/tmp/opspilot-memory/opspilot.db"
rm -rf /tmp/opspilot-memory
```

Usar `SqliteMemoryStore` com um fake determinístico, criar um fato, fechar, abrir outra instância no mesmo arquivo e executar `recall`. Expected: o fato reaparece com o mesmo `id`, `fact`, `createdAt` e score.

O teste automatizado correspondente está em `src/tests/memory-store.test.ts` e usa `":memory:"` para o restante dos casos.

---

## 7. Modelo local real (opcional, requer cache ou rede)

```bash
export OPSPILOT_DB="/tmp/opspilot-memory/opspilot.db"
npm run dev
```

Em outro terminal:

```bash
curl -s -X POST http://localhost:3000/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"Quais alertas devo priorizar?","userId":"willian"}' | jq
```

Expected:

- `200` com `answer`, `trace`, `metrics` e `conversationId`.
- Se houver fatos relevantes para `willian`, o prompt os contém e a resposta reflete o contexto.
- A primeira execução pode baixar o modelo para `.cache/`; execuções seguintes reutilizam o cache.
- Sem `userId`, o comportamento é idêntico ao chat sem memória.

Para registrar fatos no cenário manual, use o store diretamente (não há endpoint nesta iteração):

```ts
await memoryStore.remember("willian", "Trabalho no time de checkout.");
await memoryStore.remember("willian", "Prefiro alertas agrupados por serviço.");
```

---

## 8. Falhas e bordas

| Cenário | Verificação |
|---------|-------------|
| `userId` vazio ou > 200 | `400 INVALID_BODY` com issue no campo |
| usuário sem memórias | prompt sem bloco, resposta normal |
| nenhum score >= 0,3 | nenhum fato injetado |
| menos de 3 fatos elegíveis | retorna somente os elegíveis |
| BLOB corrompido/tamanho errado | `MemoryIntegrityError`, sem ignorar o fato |
| falha ao carregar modelo | `500 INTERNAL_ERROR` sem detalhes; estratégia não executa |
| banco existente sem `memories` | DDL cria a tabela sem apagar dados |
| duas instâncias `":memory:"` | memórias isoladas |
| recall com reflexão | injeção única, sem duplicar |
| memória de outro usuário | nunca aparece em recall, forget ou dedup |

---

## Out of Scope

- Endpoints HTTP para registrar/listar/esquecer memórias.
- Extração automática de fatos a partir das mensagens do chat.
- Autenticação/autorização por `userId`.
- Expiração, TTL, paginação ou limite de memórias.
- Busca vetorial nativa no SQLite ou índice ANN.
- Métrica de hits de memória no chat.
- Modelos de embedding diferentes de `all-MiniLM-L6-v2`.
