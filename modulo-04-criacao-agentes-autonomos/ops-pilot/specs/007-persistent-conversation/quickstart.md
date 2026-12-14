# Quickstart: Conversa Persistente com Histórico

**Feature**: `007-persistent-conversation` | **Date**: 2026-12-08

Guia de validação end-to-end da memória de conversa. Todos os cenários offline usam `":memory:"` ou diretório temporário e não dependem de rede nem de modelo real.

## Prerequisites

- Node.js 24 LTS e dependências instaladas (`npm install`).
- Nenhum banco externo é necessário; `node:sqlite` é built-in.
- Para os cenários HTTP determinísticos, use a suíte de testes com fake.
- Para o cenário manual com o servidor real, configure o provedor de modelo no ambiente normalmente usado pelo projeto (sem versionar segredos).

---

## 1. Suíte determinística (offline)

```bash
npm run typecheck
npm test
```

Expected:

- `tsc --noEmit` sem erros.
- `node:test` passa integralmente, incluindo:
  - `src/tests/conversation-store.test.ts`
  - `src/tests/history.test.ts`
  - `src/tests/chat-conversation.test.ts`
  - `src/tests/chat-history.test.ts`
  - `src/tests/chat-errors.test.ts`
  - `src/tests/http-chat.test.ts` ajustado
- Nenhum arquivo é criado em `data/` pela suíte.

Cobertura mínima esperada:

| Cenário | Resultado esperado |
|---------|--------------------|
| `create()` em `":memory:"` | conversa com id, `createdAt` e `updatedAt` |
| `append` de `[user, assistant]` | 2 mensagens, sequências 1 e 2 |
| `append` em conversa inexistente | `CONVERSATION_NOT_FOUND` |
| `lastMessages` em conversa vazia | `[]` |
| `lastMessages` default | até 12, em ordem cronológica |
| conversa com 14 mensagens | apenas as 12 mais recentes |
| duas conversas | histórico isolado |
| `role` inválido via SQL direto | `CHECK constraint failed` |
| `content` só espaços via SQL direto | `CHECK constraint failed` |
| mensagem com conversa inexistente via SQL direto | `FOREIGN KEY constraint failed` |
| DDL executado duas vezes | sem erro e sem perda de dados |
| reabrir arquivo temporário | histórico preservado |

---

## 2. Store em `":memory:"` (offline)

```bash
node --import tsx --input-type=module -e '
  import { SqliteConversationStore } from "./src/store/sqlite-conversation-store.ts";

  let seq = 0;
  const store = new SqliteConversationStore({
    path: ":memory:",
    idGenerator: () => `id-${++seq}`,
    now: () => "2026-12-08T12:00:00.000Z",
  });

  const conversation = await store.create();
  await store.append(conversation.id, [
    { role: "user", content: "Liste os alertas críticos." },
    { role: "assistant", content: "Há 1 alerta crítico em disparo." },
  ]);

  const history = await store.lastMessages(conversation.id);
  console.log(conversation.id, history.length, history.map((m) => `${m.sequence}:${m.role}`).join(","));
'
```

Expected:

```text
id-1 2 1:user,2:assistant
```

O `id` pode variar conforme a ordem de geração; o importante é `history.length = 2` e a ordem `1:user,2:assistant`.

---

## 3. Persistência entre instâncias (offline)

```bash
export OPSPILOT_DB="/tmp/opspilot-conversation/opspilot.db"
rm -rf /tmp/opspilot-conversation

node --import tsx --input-type=module -e '
  import { SqliteConversationStore } from "./src/store/sqlite-conversation-store.ts";

  const a = new SqliteConversationStore({ path: process.env.OPSPILOT_DB });
  const conversation = await a.create();
  await a.append(conversation.id, [
    { role: "user", content: "Primeira mensagem." },
    { role: "assistant", content: "Primeira resposta." },
  ]);

  const b = new SqliteConversationStore({ path: process.env.OPSPILOT_DB });
  const history = await b.lastMessages(conversation.id, 12);
  console.log(conversation.id, history.length, history[0]?.content);
'
```

Expected:

```text
<id> 2 Primeira mensagem.
```

Reabrir uma terceira instância não duplica mensagens e preserva a sequência.

---

## 4. Contrato HTTP com fake (offline)

```bash
npm test -- --test-name-pattern "conversa"
```

Expected:

- `POST /chat` sem `conversationId` devolve `200` com um `conversationId` novo e `metrics.historyMessages = 0`.
- O mesmo `conversationId` em uma segunda chamada devolve o mesmo id e `historyMessages = 2`.
- `conversationId` inexistente devolve `404 CONVERSATION_NOT_FOUND` sem executar a estratégia.
- `conversationId` vazio devolve `400 INVALID_BODY` com `path: "conversationId"`.
- Falha da estratégia devolve erro e não grava mensagens.
- `reflect: true` mantém `historyMessages` igual ao número injetado, sem duplicar.
- A resposta `200` contém exatamente `answer`, `trace`, `metrics` e `conversationId`.

Referência: [`contracts/http-chat.md`](./contracts/http-chat.md).

---

## 5. Janela de 12 e métrica (offline)

O teste de integração cria uma conversa com 14 mensagens anteriores e verifica:

| Verificação | Resultado esperado |
|-------------|--------------------|
| mensagens no prompt | exatamente as 12 mais recentes |
| mais antiga descartada | mensagens 1 e 2 fora do prompt |
| ordem no prompt | cronológica crescente |
| `metrics.historyMessages` | `12` |
| conversa nova | `0` |
| reflexão ativada | mesmo valor, sem duplicação |

Referências: [`contracts/prompt-composition.md`](./contracts/prompt-composition.md) e [`data-model.md`](./data-model.md).

---

## 6. Servidor real (opcional, requer modelo configurado)

```bash
export OPSPILOT_DB="/tmp/opspilot-conversation/opspilot.db"
npm run dev
```

Em outro terminal:

```bash
CONVERSATION_ID="$(curl -s -X POST http://localhost:3000/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"Liste os alertas críticos em disparo."}' | jq -r '.conversationId')"

curl -s -X POST http://localhost:3000/chat \
  -H 'Content-Type: application/json' \
  -d "{\"message\":\"E quais são do checkout?\",\"conversationId\":\"$CONVERSATION_ID\"}" | jq
```

Expected:

- Primeira resposta: `200`, `conversationId` preenchido, `historyMessages: 0`.
- Segunda resposta: mesmo `conversationId`, `historyMessages` igual ao número de mensagens anteriores (até 12).
- Reiniciar o servidor e repetir a segunda chamada preserva o histórico.

---

## 7. Falhas e isolamento

| Cenário | Verificação |
|---------|-------------|
| `conversationId` inexistente | `404`, sem execução e sem gravação |
| timeout de 180 s | `504`, sem gravação |
| erro interno da estratégia | `500` sem detalhes, sem gravação |
| duas conversas em paralelo | históricos isolados |
| append concorrente na mesma conversa | cada turno é atômico; sem par pela metade |
| banco existente sem tabelas de conversa | DDL adiciona as tabelas sem apagar dados operacionais |

---

## Out of scope

- Listagem, expiração ou exclusão de conversas.
- Autenticação/autorização por conversa.
- Sumarização ou truncamento do histórico por tokens.
- Migração de conversas antigas de outro armazenamento.
- Mensagens de sistema ou ferramentas no histórico do prompt.
