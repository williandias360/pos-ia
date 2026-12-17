# Quickstart: Grafo Unificado de Produção

**Feature**: `014-unified-production-graph` | **Date**: 2026-12-15

Guia de validação end-to-end. Todos os cenários automatizados são offline e determinísticos; nenhum acessa rede externa, modelo real, banco persistente ou `.env`.

## Prerequisites

- Node.js 24 LTS e dependências instaladas (`npm install`).
- Nenhuma chave de API ou serviço externo para os testes.
- Modelos roteirizados (`ScriptedChatModel`) e estratégias fake/registry injetados em teste.

Referências:

- [Contrato HTTP de `/chat`](./contracts/http-chat.md)
- [Contrato interno do grafo](./contracts/production-graph.md)
- [Contrato do trace](./contracts/trace.md)
- [Modelo de dados](./data-model.md)
- [Pesquisa/Decisões](./research.md)

---

## 1. Gates estáticos e suíte

```bash
npm run typecheck
npm test
```

Expected:

- `tsc --noEmit` sem erros.
- `node:test` passa integralmente, incluindo testes existentes migrados para o trace com `node`/`route`.
- Testes novos presentes:
  - `src/tests/production-graph.test.ts`
  - `src/tests/http-chat-router.test.ts`

---

## 2. Roteamento automático e tabela no prompt (US1, US2)

```bash
node --import tsx --test src/tests/production-graph.test.ts
```

Expected:

- `buildRouterPrompt()` contém a tabela com as três rotas (`react`, `planExecute`, `reflect`) e critérios de quando usar cada uma; duas chamadas produzem texto idêntico.
- Com `routerLlm` (`ScriptedChatModel`) retornando `{ route, reason }` válido, o grafo executa exatamente o nó da rota (uma estratégia chamada, as outras zero) e retorna `{ answer, trace, metrics, usage, contextBreakdown }`.
- O trace contém um evento `route` com `route`, `reason`, `source: "router"` e `node: "roteador"`.
- A chamada do roteador entra em `metrics.llmCalls`/`latencyMs` e no `promptTokens` somado à estratégia.
- O `HumanMessage` recebido pelo roteador usa o mesmo prompt orçado entregue à estratégia.

---

## 3. Fallback do roteador (US2 / Edge Cases)

Expected em `production-graph.test.ts`:

- Saída estruturada inválida, rota fora das três, `reason` vazio, erro lançado pelo modelo ou ausência de `llm`: o grafo executa `react`, retorna `200`/resultado normal e registra evento `route` com `source: "fallback"`, `route: "react"`, `node: "roteador"` e justificativa não vazia.
- Nenhuma estratégia fora da tabela é executada.
- Quando houve tentativa de chamada ao roteador, a métrica observável é somada; sem `llm`, `llmCalls` inclui apenas a estratégia.

---

## 4. Trace auditável com `node` e `answer` único (US3)

```bash
node --import tsx --test src/tests/trace.test.ts src/tests/production-graph.test.ts
```

Expected:

- Todo evento retornado pelo grafo tem `node` não vazio; eventos de estratégia têm o nó executado (`react`, `planExecute` ou `reflect`) mesmo que a estratégia fake tenha produzido eventos sem nó/outro nó.
- Eventos `answer` internos da estratégia são descartados; há exatamente um evento `answer` final com `node: "resposta"` e conteúdo igual a `answer`.
- `formatTrace` prefixa cada linha com `[node]`; evento `route` sai como `N. [roteador] route: <route> (<source>) — <reason>`.
- Formatos de `thought`, `action`, `observation`, `plan`, `critique` e `answer` continuam determinísticos; formatar duas vezes é idêntico; `\r\n` normaliza para `\n`.

---

## 5. Override pelo `/chat` (US4)

```bash
node --import tsx --test src/tests/http-chat-router.test.ts src/tests/http-chat.test.ts
```

Expected:

- `POST /chat` com `{ message }` e `routerLlm` configurado: roteador decide; resposta `200` com `answer`, `trace`, `metrics`, `conversationId`; trace começa com `route` (`source: "router"`).
- `POST /chat` com `{ message, strategy: "plan-and-execute" }`: o modelo roteador tem zero chamadas; o nó `planExecute` executa; trace tem `route` com `source: "override"` e `route: "planExecute"`.
- `strategy: "reflect:plan-and-execute"` (com ou sem `reflect: true`): executa a estratégia refletida uma única vez, `registry.reflectCalls` não aumenta por dupla decoração, `route: "reflect"`, `source: "override"`, eventos com `node: "reflect"`.
- `strategy: "bogus"` → `422 UNKNOWN_STRATEGY` com `validStrategies` igual a `registry.names`, sem chamar roteador nem estratégia.
- `strategy: "   "` → `400 INVALID_BODY` com issue em `strategy`.
- Conversa inexistente + estratégia desconhecida → `404 CONVERSATION_NOT_FOUND` (precedência preservada).

---

## 6. Contexto único e orçado (US5)

Expected em `production-graph.test.ts` e `chat-context-budget.test.ts`:

- Com resumo, histórico e memórias grandes e `CONTEXT_BUDGET_*` baixos, o nó `contexto` chama o builder uma única vez; roteador e estratégia recebem o mesmo `objective` orçado.
- As regras de corte existentes se mantêm: resumo truncado no final, mensagens mais antigas descartadas por inteiro, memórias de menor score descartadas, system/pedido atual intactos.
- `contextBreakdown.system` corresponde ao `systemPrompt` da estratégia escolhida (0 quando ausente); `history`, `memories`, `request` iguais aos do contexto montado; `total` é a soma exata.
- `metrics.historyMessages` permanece o total de mensagens carregadas do store.

---

## 7. Preservação dos comportamentos existentes

Expected na suíte completa (`npm test`):

- Persistência atômica do turno só após sucesso; falha de persistência → `500` sem append duplicado.
- Resumo automático e uso de memórias continuam iguais; `forget_preference` continua suprimindo aprendizado; falha no aprendizado não altera a resposta.
- `reflect: true` continua aplicando reflexão uma vez; timeout do grafo → `504`; estratégia que lança erro → `500` sem vazar segredo.
- Arena e bench continuam executando estratégias diretamente (sem roteador), agora com trace formatado contendo `node`.
