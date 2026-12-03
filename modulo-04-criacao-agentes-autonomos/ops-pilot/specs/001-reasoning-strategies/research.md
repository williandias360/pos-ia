# Research: Núcleo de Raciocínio e Arena de Estratégias

**Feature**: `001-reasoning-strategies`
**Date**: 2026-11-30
**Status**: Complete — no `NEEDS CLARIFICATION` remaining

## Context

O repositório já declara a stack obrigatória (`@langchain/core` 0.3, `@langchain/langgraph` 0.2, `@langchain/openai` 0.4, `zod` 3, `sequelize` 6, `pg` 8, `tsx`, `node:test`) e possui `src/` vazio. O plano precisa definir como capturar trace, contar chamadas de LLM, impor limites de iteração, compor o grafo de Plan-and-Execute, separar store em memória de persistência relacional e validar tudo sem rede.

## Decisions

### D-001 — ReAct com o agente pré-construído do LangGraph

- **Decision**: usar `createReactAgent` de `@langchain/langgraph/prebuilt`, com o modelo e as ferramentas injetados, e executar com `streamMode: "values"` para coletar snapshots do estado.
- **Rationale**: atende diretamente ao requisito de usar o agente ReAct pré-construído; os snapshots preservam as mensagens já produzidas mesmo quando o limite de iterações interrompe a execução.
- **Alternatives considered**: `AgentExecutor` do LangChain (legado e sem o mesmo modelo de estado); loop ReAct manual (mais código e foge do requisito).

### D-002 — Trace derivado das mensagens do estado

- **Decision**: converter as mensagens do estado em eventos: `AIMessage` com conteúdo vira `thought`, cada `tool_call` vira `action`, `ToolMessage` vira `observation` e a última `AIMessage` sem tool calls vira `answer`.
- **Rationale**: as mensagens são a representação canônica do agente; a conversão é determinística e não depende de logs internos.
- **Alternatives considered**: `streamEvents` v2 (mais granular, porém mais sensível a detalhes de versão e desnecessário para o trace de domínio); captura apenas por callbacks (perde observações de ferramentas).

### D-003 — Contagem de chamadas de LLM por callback

- **Decision**: implementar `CountingCallbackHandler` estendendo `BaseCallbackHandler` e incrementar em `handleChatModelStart`; o handler é passado em todas as invocações e no `config` dos grafos. A latência é medida ao redor de `run`.
- **Rationale**: um único ponto captura chamadas do ReAct, do planejador, do executor, do replanejador e de `withStructuredOutput`, sem instrumentar cada call site.
- **Alternatives considered**: incrementos manuais (fáceis de esquecer); wrapper de modelo (interfere em `bindTools`/`withStructuredOutput`).

### D-004 — Limite de iterações com guarda e limite de recursão

- **Decision**: no ReAct, um `IterationGuardCallback` lança `IterationLimitError` quando a contagem de chamadas de modelo excede `maxIterations`; `recursionLimit` é configurado como `maxIterations * 2 + 2` como proteção adicional. No Plan-and-Execute, o estado mantém `iterations` e o grafo encerra ao atingir o limite ou 8 passos.
- **Rationale**: `recursionLimit` sozinho conta supersteps do grafo, o que não corresponde à iteração de raciocínio; a guarda dá semântica precisa e o limite de recursão evita laços patológicos.
- **Alternatives considered**: usar apenas `recursionLimit` (semântica opaca); truncar o trace depois (as ferramentas já teriam causado efeitos).

### D-005 — Plan-and-Execute como grafo explícito

- **Decision**: construir `StateGraph` com estado anotado (`objective`, `plan`, `remainingSteps`, `completedSteps`, `observations`, `trace`, `iterations`, `answer`, `done`) e nós `planner`, `executor`, `replanner`; aresta condicional após o replanejador decide entre `executor` e `END`.
- **Rationale**: expõe o plano, a execução de um passo por iteração e a revisão do restante no trace, além de permitir testar o cap de 8 passos como função pura.
- **Alternatives considered**: um único prompt de planejamento (sem replanejamento); template pronto de plan-and-execute (menos controle sobre trace e métricas).

### D-006 — Saída estruturada com zod e colaboradores injetáveis

- **Decision**: o planejador e o replanejador usam `llm.withStructuredOutput(zodSchema, { name })` e revalidam o resultado com zod. As interfaces `Planner`, `StepExecutor` e `Replanner` são injetadas no grafo; a produção usa adaptadores baseados no modelo e os testes usam fakes determinísticos.
- **Rationale**: tipagem forte na fronteira, erros claros para saída inválida e testes sem rede.
- **Alternatives considered**: modo JSON com parse manual (mais frágil); function calling manual (mais código e menos portável).

### D-007 — Store em memória para tools/arena e Sequelize para persistência

- **Decision**: definir a interface `OpsStore`; `InMemoryOpsStore` é populado por `fixtures.ts` e usado pelas ferramentas, pela arena e pelos testes; `SequelizeOpsStore` implementa a mesma interface sobre os modelos Sequelize e é usado pelo seed. Os testes de unidade nunca importam o módulo de banco.
- **Rationale**: atende ao store em memória exigido, mantém os testes rápidos e determinísticos e garante persistência relacional para inspeção.
- **Alternatives considered**: usar Postgres em todos os caminhos (testes lentos e dependentes de infraestrutura); usar apenas memória (sem persistência).

### D-008 — Seed determinístico e idempotente

- **Decision**: `npm run seed` executa `src/scripts/seed.ts`; o serviço de seed exige `DATABASE_URL`, recusa execução com `NODE_ENV=production`, usa transação e `sequelize.sync({ force: true })`, grava IDs fixos e imprime um resumo. O cenário tem 5 serviços, 6 alertas (3 firing/3 resolved) e 1 incidente aberto para exercitar `resolve_incident`.
- **Rationale**: restaura o estado basal a cada execução, sem duplicar registros, e cobre a ferramenta de resolução.
- **Alternatives considered**: migrations + upserts (mais setup para um cenário de demonstração); `TRUNCATE` manual (equivalente, porém menos declarativo).

### D-009 — CLI da arena com `node:util` e zod

- **Decision**: `src/arena.ts` usa `parseArgs` de `node:util`, com objetivo posicional, `--strategies` separado por vírgulas e `--max-iterations` inteiro positivo; a validação é feita com zod e todos os nomes de estratégia são verificados antes de qualquer execução.
- **Rationale**: sem dependência nova, compatível com Node 24 e com falha rápida.
- **Alternatives considered**: `commander`/`yargs` (dependência extra); parsing manual de `process.argv` (mais propenso a erro).

### D-010 — Formatação determinística de trace

- **Decision**: `formatTrace(events)` é uma função pura que numera eventos, usa serialização JSON com chaves ordenadas, normaliza quebras de linha e indenta continuações; timestamps não entram na saída formatada.
- **Rationale**: permite testes de snapshot exatos e leitura humana, sem variação por horário.
- **Alternatives considered**: `JSON.stringify` direto (menos legível); incluir timestamps (quebra determinismo).

### D-011 — Fábrica única de modelo OpenRouter

- **Decision**: `src/agents/model.ts` expõe `createChatModelFromEnv(env = process.env)`, valida `OPENROUTER_API_KEY` e `OPENROUTER_MODEL` com zod, cria `ChatOpenAI` com `temperature: 0` e `configuration.baseURL = "https://openrouter.ai/api/v1"`. A arena cria o modelo uma vez e o injeta nas estratégias; os testes injetam modelos falsos.
- **Rationale**: cumpre o caminho único de configuração, evita leitura de credenciais nas estratégias e permite testar a validação sem rede.
- **Alternatives considered**: cada estratégia criar seu cliente (viola FR-004); `initChatModel` genérico (menos explícito sobre OpenRouter).

### D-012 — Testes determinísticos com modelo roteirizado

- **Decision**: usar `node:test` via `tsx`; criar `ScriptedChatModel` em `src/tests/helpers/` implementando `_generate`, `bindTools` e `withStructuredOutput` com respostas pré-definidas. Testar store e trace com snapshots exatos; testar ReAct, Plan-and-Execute, contagem e limites com o modelo roteirizado. Nenhum teste acessa rede ou banco.
- **Rationale**: cumpre a constituição, evita flakiness e permite verificar chamadas e limites com precisão.
- **Alternatives considered**: MSW/nock (desnecessário); testes contra OpenRouter (lentos, caros e não determinísticos).

### D-013 — Taxonomia de erros de domínio

- **Decision**: `DomainError` base com `code`; subclasses para configuração de modelo, status inválido, serviço inexistente, incidente inexistente, incidente já resolvido, plano inválido, limite de iterações, estratégia desconhecida e banco. Ferramentas convertem erros de domínio em observações `{ ok: false, error }`; a borda CLI traduz para mensagem e código de saída.
- **Rationale**: mantém o domínio previsível e permite que o agente observe falhas de ferramenta sem quebrar o processo.
- **Alternatives considered**: lançar erros crus (vazam detalhes e não têm código); strings de erro (sem contrato).

### D-014 — Configuração de banco sem `.env`

- **Decision**: o módulo Sequelize lê apenas `process.env.DATABASE_URL`; não há `dotenv`. Se a variável faltar no seed, o erro é explícito. Testes não importam `src/models/index.ts`.
- **Rationale**: respeita a regra de nunca ler `.env` e isola a suíte da infraestrutura.
- **Alternatives considered**: credenciais padrão no código (inseguro); carregar `.env` (proibido pela constituição).

## Resolved Unknowns

| Unknown | Resolution |
|---------|------------|
| Como capturar trace completo do ReAct? | Snapshots de estado via `streamMode: "values"` e conversão de mensagens (D-001, D-002). |
| Como contar chamadas de LLM de todos os nós? | Callback handler em `handleChatModelStart` (D-003). |
| Como impor iteração máxima no ReAct? | Guarda de callback + `recursionLimit` de segurança (D-004). |
| Como testar Plan-and-Execute sem rede? | Injeção de `Planner`, `StepExecutor` e `Replanner` (D-005, D-006, D-012). |
| Como conciliar store em memória e Postgres? | Interface `OpsStore` com duas implementações (D-007). |
| Como garantir seed idempotente? | IDs fixos + transação + `sync({ force: true })` (D-008). |
| Como validar CLI sem dependência nova? | `node:util parseArgs` + zod (D-009). |
| Como formatar trace de forma determinística? | Função pura com JSON de chaves ordenadas e sem timestamps (D-010). |
| Como configurar OpenRouter em um único lugar? | `createChatModelFromEnv` com zod (D-011). |
| Como lidar com erros de ferramenta no trace? | `DomainError` + observação estruturada (D-013). |
