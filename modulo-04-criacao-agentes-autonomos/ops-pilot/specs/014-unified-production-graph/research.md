# Research: Grafo Unificado de Produção

**Feature**: `014-unified-production-graph` | **Date**: 2026-12-15

Nenhum `[NEEDS CLARIFICATION]` permaneceu: a spec fixou o grafo de seis nós, as três estratégias roteáveis, o fallback `react`, o evento `route`, o campo `node` obrigatório e o override do `/chat`. As decisões abaixo registram como implementar isso dentro dos padrões já existentes do OpsPilot.

---

## Decision 1 — Grafo explícito com LangGraph em `production-graph.ts`

**Decision**: Implementar `createProductionGraph(options)` em `src/graph/production-graph.ts` usando `StateGraph`/`Annotation` do `@langchain/langgraph` com os nós `contexto`, `roteador`, `react`, `planExecute`, `reflect` e `resposta`. O fluxo é fixo (`START → contexto → roteador → estratégia escolhida → resposta → END`), com aresta condicional do roteador para exatamente um dos três nós de estratégia.

O estado carrega o turno (`rawMessage`, `summary`, `history`, `memories`, `strategyOverride`, `reflect`), o resultado do contexto (`objective`, `contextBreakdown`), a decisão (`route`, `routeReason`, `routeSource`, `selectedStrategy`, `nodeName`), e a saída (`answer`, `trace`, `metrics`, `usage`). Reducers acumulam `trace`, somam `metrics` e somam `usage`; os demais campos são substituídos.

**Rationale**: O grafo unificado é o próprio artefato pedido e usa a mesma biblioteca dos grafos existentes (ReAct e Plan-and-Execute). Um `StateGraph` deixa explícitos os nós, a aresta condicional e a consolidação final, além de permitir testar cada nó e o fluxo completo sem rede. `Annotation` já é o padrão de `plan-and-execute.ts`.

**Alternatives considered**:
- Função sequencial assíncrona sem LangGraph: mais simples, mas não expressa o grafo/nós pedidos e dificultaria inspecionar a composição; rejeitado.
- Um grafo por estratégia com roteador externo: duplicaria a orquestração e o tracing; rejeitado.

---

## Decision 2 — Nó de contexto monta uma vez, sem `system`; breakdown ajusta depois

**Decision**: O nó `contexto` chama `buildContext({ summary, history, memories, objective: rawMessage })` (sem `system`) com `parseContextBudget(options.env ?? process.env)` e devolve `objective = built.prompt` e `contextBreakdown = built.breakdown`. O prompt orçado é o mesmo enviado como `HumanMessage` ao roteador e como `objective` à estratégia escolhida. Como o `systemPrompt` da estratégia só é conhecido após o roteamento e não faz parte do texto do prompt (é a instrução de sistema da própria estratégia), o nó `resposta` recalcula apenas `contextBreakdown.system = estimateTokens(selectedStrategy.systemPrompt ?? "")` e `total = system + history + memories + request`, preservando os demais campos.

**Rationale**: Cumpre “montar o contexto uma única vez antes do roteador” e mantém o contrato de breakdown da feature 011/013 (`system` = instrução principal da estratégia escolhida; `history` inclui resumo + janela; `memories` = fatos retidos; `request` = pedido do usuário). Não há chamada ao `ContextBuilder` duas vezes nem divergência entre o que roteador e estratégia veem.

**Alternatives considered**:
- Montar contexto com o `systemPrompt` de cada estratégia após rotear: exigiria montar depois do roteador e daria ao roteador um prompt diferente do da estratégia; rejeitado.
- Incluir `systemPrompt` no texto do `HumanMessage`: quebraria o formato canônico do builder e a forma como as estratégias aplicam sua instrução de sistema; rejeitado.
- Manter `system` zerado no breakdown: quebraria o contrato observável de métricas; rejeitado.

---

## Decision 3 — Roteador com `withStructuredOutput` e tabela determinística

**Decision**: Exportar de `production-graph.ts` a constante determinística `ROUTE_TABLE` e o prompt de sistema `ROUTER_SYSTEM_PROMPT` (ou `buildRouterPrompt()`) contendo uma tabela markdown com as três estratégias:

| Estratégia | Rota | Quando usar |
|------------|------|-------------|
| ReAct | `react` | Pedidos diretos ou investigação simples que exige poucas ferramentas e resposta rápida |
| Plan-and-Execute | `planExecute` | Pedidos com múltiplos passos, dependências ou necessidade de plano explícito e replanejamento |
| Reflexão | `reflect` | Pedidos críticos ou ambíguos em que a resposta precisa de verificação/crítica antes de ser entregue |

O schema `zod` da decisão é:

```ts
export const routeDecisionSchema = z.object({
  route: z.enum(["react", "planExecute", "reflect"]),
  reason: z.string().trim().min(1),
});
```

O roteador usa `llm.withStructuredOutput(routeDecisionSchema, { name: "route" })`, invoca com `[SystemMessage(ROUTER_SYSTEM_PROMPT), HumanMessage(state.objective)]` e revalida o retorno com `safeParse` (defesa contra modelos/adaptadores que não impõem o schema). `route` e `reason` vão para o evento `route`; `reason` é normalizado com `trim`.

**Rationale**: A tabela no prompt dá ao modelo um critério explícito e testável; `withStructuredOutput` é o padrão já adotado pelo planejador, replanejador e crítico. Revalidar com `zod` na fronteira do modelo cumpre o princípio 2 e detecta rota desconhecida/justificativa vazia antes de qualquer execução. O prompt é constante (sem timestamps/ordem de objeto), garantindo determinismo.

**Alternatives considered**:
- Saída de texto livre com parse manual: frágil e sem garantia de campos; rejeitado.
- Roteamento por heurística/palavras-chave: não usa o modelo e contraria o requisito de decisão estruturada; rejeitado.
- Schema com `route: z.string()` validado depois: funciona, mas `z.enum` documenta as opções no schema e no adaptador; escolhido `z.enum` + `safeParse`.

---

## Decision 4 — Fallback do roteador para `react`

**Decision**: Quando `strategy` não foi informado, o roteador executa o modelo configurado. Se a chamada lançar erro, não houver `routerLlm`, o retorno não passar em `safeParse`, ou a rota estiver fora das três opções, o nó grava um evento `route` de origem `fallback` com `route: "react"` e uma justificativa determinística (por exemplo, “Roteador indisponível; usando react como fallback.”), seleciona `react` e segue o fluxo normal. As métricas da chamada tentada (contagem/latência/usage observáveis) ainda são somadas quando houve chamada.

**Rationale**: Produção resiliente: um erro de roteamento não deve derrubar o turno nem executar estratégia fora da tabela. A ausência de `routerLlm` em testes/composições antigas também cai de forma previsível em `react`, mantendo a suíte existente executável (com trace atualizado). O fallback é auditável no trace via `source: "fallback"` e justificativa.

**Alternatives considered**:
- Lançar erro de domínio e responder 500/502: piora disponibilidade e exige novo mapeamento HTTP; rejeitado.
- Sortear/executar todas as estratégias: quebra o requisito de executar apenas uma; rejeitado.

---

## Decision 5 — Três nós de estratégia, mapeamento de override e `reflect`

**Decision**: Os nós de estratégia são exatamente três: `react`, `planExecute` e `reflect`.

Mapeamento de rota do roteador para chave do `StrategyRegistry`:
- `react` → `registry.get("react")`, nó `react`
- `planExecute` → `registry.get("plan-and-execute")`, nó `planExecute`
- `reflect` → `registry.get("reflect:react")`, nó `reflect`

Override explícito no `/chat` (`strategy` presente) é validado contra `registry.names` **antes** de contexto/roteador/estratégia; nome desconhecido lança `UnknownStrategyError` (422 com `validStrategies: [...registry.names]`). O mapeamento do override para nó:
- `react` → nó `react`, rota `react`
- `plan-and-execute` → nó `planExecute`, rota `planExecute`
- qualquer nome `reflect:*` (inclusive `reflect:react` e `reflect:plan-and-execute`) → nó `reflect`, rota `reflect`, usando a chave informada no registry.

`reflect: true` da requisição é aplicado com `selectStrategy(registry, chaveBaseOuEfetiva, true)` uma única vez (não decora duas vezes nome já `reflect:*`), exatamente como hoje. A estratégia efetivamente selecionada define o nó: nome iniciado por `reflect:` → nó `reflect`; `plan-and-execute` → nó `planExecute`; demais bases → nó `react`. Se o registry não tiver a chave necessária para uma rota do roteador, há fallback para `react`.

Com override não há chamada ao modelo roteador: o evento `route` tem `source: "override"`, `route` e `reason` determinísticos (ex.: “Estratégia definida explicitamente na requisição.”) e `node: "roteador"`.

**Rationale**: Atende “as 3 estratégias como nós” mantendo a compatibilidade com os quatro nomes históricos do registry (`reflect:plan-and-execute` continua aceito como override dentro do nó `reflect`). Validar o override antes do contexto garante `422` sem executar contexto/estratégia e preserva a precedência existente de conversa inexistente (`404`). Selecionar a estratégia uma única vez evita dupla reflexão e mantém a contagem de `registry.reflectCalls` previsível.

**Alternatives considered**:
- Quatro nós (um por nome do registry): contradiz “3 estratégias como nós” e duplicaria nós só por variante de reflexão; rejeitado.
- Tratar `reflect` como nó separado que reflete a rota escolhida dinamicamente: exigiria estado extra e tornaria o grafo ambíguo; a rota `reflect` usa a variante refletida de ReAct por padrão, como registrado em Assumptions da spec.
- Validar override dentro do nó `roteador`: montaria contexto antes do 422; rejeitado.

---

## Decision 6 — Contrato de trace: `node` obrigatório, evento `route` e consolidação de `answer`

**Decision**:
- `TraceEvent` em `src/agents/strategy.ts` passa a ter `node: GraphNode` obrigatório, com `GraphNode = "contexto" | "roteador" | "react" | "planExecute" | "reflect" | "resposta"`. Os tipos existentes (`thought`, `action`, `observation`, `plan`, `critique`, `answer`) permanecem.
- Novo membro da união: `{ type: "route"; route: "react" | "planExecute" | "reflect"; reason: string; source: "router" | "override" | "fallback"; node: "roteador" }`.
- Estratégias existentes passam a estampar seus próprios eventos: ReAct → `node: "react"`; Plan-and-Execute (planner, executor/ReAct interno, replanner) → `node: "planExecute"`; eventos `critique` da camada Reflection → `node: "reflect"`. `messagesToTrace(messages, node)` recebe o nó e aplica a todo evento convertido.
- O nó de estratégia do grafo executa a estratégia e **retaggeia** todos os eventos não-`answer` com `node: nodeName` (garante o nó do grafo mesmo para estratégias legadas/fake), descartando os eventos `answer` internos e guardando `answer` no estado.
- O nó `resposta` adiciona exatamente um evento `{ type: "answer", content: answer, node: "resposta" }` ao final.
- `formatTrace` passa a exibir o nó em todo evento (`${index}. [${node}] ...`) e o evento `route` como `${index}. [roteador] route: ${route} (${source}) — ${reason}` (justificativa com continuação indentada em 3 espaços e normalização de `\r\n`). O resto do formato existente é preservado.

**Rationale**: Um campo obrigatório no tipo impede eventos sem nó por construção; a consolidação no grafo cumpre o requisito de um único `answer` originado pelo nó de resposta, sem quebrar o contrato das estratégias standalone (arena/bench continuam recebendo trace completo). A formatação determinística estendida mantém a legibilidade auditável e os testes de idempotência.

**Alternatives considered**:
- `node` opcional e preenchido só no grafo: permitiria eventos sem nó fora do grafo e não cumpriria o contrato global de trace; rejeitado.
- Manter o `answer` interno da estratégia e também o do nó `resposta`: duplicaria eventos e violaria FR-008; rejeitado.
- Formatar em JSON: quebraria o formato textual determinístico usado por arena/CLI e testes; rejeitado.

---

## Decision 7 — Métricas e breakdown somados no grafo

**Decision**: O nó `roteador` mede a chamada com `CountingCallbackHandler` + `buildMetrics(counter, startedAt)` e captura `counter.usage()`, do mesmo modo que o crítico. O estado soma `metrics` (`llmCalls`, `latencyMs`) e `usage` (`sumUsage`) entre roteador e estratégia. O nó `resposta` devolve `metrics` e o breakdown com `system` da estratégia escolhida (Decision 2). O `runChat` continua montando `ChatMetrics` com `historyMessages`, `promptTokens` e `contextBreakdown` a partir do resultado do grafo.

**Rationale**: Preserva exatamente o formato de `metrics` da feature 011/013 e garante que a chamada do roteador seja contabilizada quando existe. `CountingCallbackHandler` já é o mecanismo padrão de contagem e `sumUsage` evita inventar cobertura quando um provedor não reporta tokens.

**Alternatives considered**:
- Contar roteador fora do grafo no `runChat`: espalharia a responsabilidade e quebraria testes unitários do grafo; rejeitado.
- Não contabilizar o roteador: violaria FR-010 e subestimaria custo; rejeitado.

---

## Decision 8 — Integração no `/chat` e injeção do roteador

**Decision**:
- `chatRequestSchema.strategy` perde o `.default("react")`; continua opcional com `trim().min(1)` (vazio/whitespace → `400`).
- `ChatRunOptions`, `ChatControllerDependencies` e `AppDependencies` ganham `routerLlm?: BaseChatModel`; `createChatController` repassa a dependência e `startServer` passa o `llm` já criado por `createChatModelFromEnv()`.
- `runChat`: cria/valida conversa e carrega histórico/resumo (comportamento atual); se `request.strategy` vier, valida contra o registry **antes** do recall/contexto (unknown → `UnknownStrategyError`); faz recall de memórias; cria/executa o grafo unificado com os dados carregados, `routerLlm`, registry, `env`, `strategy` e `reflect`, dentro do mesmo `withTimeout` e do mesmo contexto de `runWithChatTurn`; após sucesso persiste o turno e agenda aprendizado como hoje.
- O grafo é construído com `createProductionGraph({ registry, llm: routerLlm, env })` e invocado com o estado do turno; timeout continua cobrindo toda a execução (roteador + estratégia).
- O `production-graph.ts` exporta helpers puros (`ROUTE_TABLE`, `ROUTER_SYSTEM_PROMPT`, `routeDecisionSchema`, `resolveOverrideRoute`, `mapRouteToStrategyKey`, `tagTraceEvents`, `consolidateGraphTrace`, `adjustBreakdownSystem`) para testes unitários diretos, além de `createProductionGraph`.

**Rationale**: Mantém a fronteira HTTP/serviço intacta (controller só valida e traduz erros), preserva persistência/sumarização/aprendizado/timeout e permite testes offline injetando `routerLlm: ScriptedChatModel` ou omitindo-o (fallback `react`). O override é validado depois de carregar a conversa para manter o `404` existente com precedência sobre `422`.

**Alternatives considered**:
- Construir o grafo no `startServer` e passar uma instância pronta: exigiria alterar mais fábricas e dificultaria testes diretos de `runChat`; criar por turno é barato e mantém injeção simples.
- Fazer o grafo acessar stores diretamente: violaria camadas e dificultaria testes; rejeitado.

---

## Decision 9 — Estratégia de testes e migração dos existentes

**Decision**:
- Novos testes unitários `src/tests/production-graph.test.ts`: tabela/prompt determinístico; roteador com `withStructuredOutput` escolhendo cada uma das três rotas e registrando `route` (`route`, `reason`, `source`, `node: "roteador"`); fallback para saída inválida/rota desconhecida/reason vazio/erro do modelo/ausência de `routerLlm`; `node` em todos os eventos; consolidação de exatamente um `answer` com `node: "resposta"`; métricas do roteador somadas; breakdown com `system` da estratégia escolhida; contexto montado uma única vez e respeitando budgets; override sem chamar o roteador; `reflect: true` sem dupla reflexão; formatação determinística.
- Novo teste HTTP `src/tests/http-chat-router.test.ts`: `POST /chat` sem `strategy` com `routerLlm` roteirizado escolhendo cada nó; `route` no trace; override com `strategy` não chama o roteador e registra `source: "override"`; estratégia desconhecida retorna `422` sem chamar roteador/estratégia; `strategy` vazia `400`; erro do roteador cai em `react`; resposta `200` mantém `answer`, `trace`, `metrics`, `conversationId`.
- Atualizar `src/tests/trace.test.ts` e `arena.test.ts` para o formato com `[node]` e evento `route`.
- Atualizar `src/tests/helpers/http-chat.ts` (traces fake com `node`, helpers aceitando `routerLlm`) e os testes existentes de chat/estratégias/reflexão/contexto para: eventos com `node`, presença do evento `route` no trace, `strategy` padrão agora via roteador/fallback, e `answer` único no trace do `/chat`.
- Testes permanecem offline, sem banco/`.env`, com `ScriptedChatModel`/estratégias fake.

**Rationale**: Cobre FR-001..FR-018 e SC-001..SC-007 com baixo custo e determinismo. A migração pontual dos testes existentes é consequência inevitável do novo contrato público de trace (node/route) e do novo default de `strategy`.

**Alternatives considered**:
- Manter `node` opcional para não tocar testes antigos: violaria o contrato de trace pedido; rejeitado.
- Testar só via HTTP: dificultaria verificar fallback, breakdown e consolidação de trace isoladamente; unitários + HTTP dão cobertura precisa.
