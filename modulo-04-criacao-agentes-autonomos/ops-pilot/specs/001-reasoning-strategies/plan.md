# Implementation Plan: Núcleo de Raciocínio e Arena de Estratégias

**Branch**: `001-reasoning-strategies` | **Date**: 2026-11-30 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/001-reasoning-strategies/spec.md`

## Summary

Implementar o núcleo de raciocínio do OpsPilot com um contrato único de estratégia, fábrica compartilhada de modelo OpenRouter, ferramentas de domínio sobre store em memória, estratégia ReAct usando o agente pré-construído do LangGraph, estratégia Plan-and-Execute em grafo com replanejamento e limite de 8 passos, arena CLI para comparar estratégias e seed determinístico de 5 serviços e 6 alertas (3 firing/3 resolved) persistido em Postgres via Sequelize.

A abordagem separa domínio puro (tipos, trace, fixtures, cap de plano), serviços de raciocínio (estratégias, ferramentas) e adaptadores de IO (modelo, store, Sequelize, CLI). Os testes usam modelo roteirizado e store em memória, sem rede ou banco.

## Technical Context

**Language/Version**: TypeScript 5.6+ em ESM estrito, Node.js 24 LTS

**Primary Dependencies**: `@langchain/core` 0.3.80, `@langchain/langgraph` 0.2.74, `@langchain/openai` 0.4.9, `zod` 3.25, `sequelize` 6.37, `pg` 8, `express` 4 (stack, não usado nesta feature), `tsx` 4, `node:test`

**Storage**: Postgres via Sequelize para persistência e seed; store em memória para ferramentas, arena e testes

**Testing**: `node:test` via `tsx`; modelo de chat roteirizado; sem rede e sem banco nos testes de unidade

**Target Platform**: CLI Node.js em Linux/macOS; processo único

**Project Type**: Projeto único TypeScript (biblioteca interna + CLI)

**Performance Goals**: Sem meta de throughput; execução limitada por `maxIterations` e por no máximo 8 passos no Plan-and-Execute; arena executa estratégias sequencialmente

**Constraints**: Temperatura 0; OpenRouter via `OPENROUTER_API_KEY`/`OPENROUTER_MODEL`; nunca ler `.env`; trace determinístico; nenhum segredo no repositório; testes offline; máximo de 8 passos no plano

**Scale/Scope**: 5 serviços e 6 alertas no seed; 3 ferramentas; 2 estratégias; uma execução de arena por processo

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Gate | Status | Evidence |
|------|--------|----------|
| Camadas explícitas (`cli -> controller -> service -> model`) | PASS | `src/arena.ts` e `src/scripts/seed.ts` são bordas; `src/services/*` orquestra; `src/agents/*` e `src/store/*` são serviços/adaptadores; `src/models/*` é persistência. Domínio puro em `trace.ts`, `fixtures.ts` e helpers de plano. |
| Validação na fronteira com zod | PASS | Flags da arena, schemas das ferramentas, entrada do seed e saídas estruturadas do planner/replanner são validados com zod. |
| Erros de domínio traduzidos na borda | PASS | `DomainError` com `code`; ferramentas devolvem observação estruturada; CLI traduz para mensagem e exit code. |
| Teste é parte da tarefa | PASS | `store.test.ts`, `trace.test.ts`, `react.test.ts`, `plan-and-execute.test.ts`, `arena.test.ts` e `model.test.ts` em `src/tests/**`; `npm run typecheck` e `npm test` são gates. |
| Segurança por padrão | PASS | Nenhum segredo no repo; nenhum `dotenv`; fábrica lê apenas `process.env`; seed recusa produção; nenhuma ferramenta destrutiva além do seed isolado. |
| Spec antes de código | PASS | `spec.md`, `research.md` e este plano precedem `tasks.md` e implementação. |
| Pequeno e reversível | PASS | Workstreams abaixo são independentes e mapeáveis a commits pequenos. |
| Funções puras | PASS | Formatação de trace, fixtures, cap de passos, parsing de flags e validação de schemas são funções puras; IO fica nos adaptadores. |
| Stack obrigatória | PASS | Node 24, TypeScript ESM strict, zod, node:test, express, sequelize/pg, LangChain/LangGraph. |

**Result**: No violations. Complexity Tracking remains empty.

## Project Structure

### Documentation (this feature)

```text
specs/001-reasoning-strategies/
├── plan.md              # This file
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output
├── contracts/
│   ├── arena-cli.md
│   ├── reasoning-strategy.md
│   ├── seed-cli.md
│   └── tools.md
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2 output (/speckit.tasks — not created here)
```

### Source Code (repository root)

```text
src/
├── agents/
│   ├── errors.ts              # DomainError e subclasses
│   ├── metrics.ts             # RunMetrics, CountingCallbackHandler, IterationGuardCallback
│   ├── model.ts               # Fábrica única OpenRouter -> ChatOpenAI
│   ├── plan-and-execute.ts    # Grafo planner/executor/replanner + estratégia
│   ├── react.ts               # Estratégia ReAct com createReactAgent
│   ├── strategy.ts            # ReasoningStrategy, TraceEvent, StrategyResult
│   ├── tools.ts               # list_alerts, open_incident, resolve_incident (zod)
│   └── trace.ts               # Conversão de mensagens e formatTrace puro
├── models/
│   ├── alert.ts               # AlertModel (Sequelize)
│   ├── incident.ts            # IncidentModel (Sequelize)
│   ├── index.ts               # Instância Sequelize e associações (lazy)
│   └── service.ts             # ServiceModel (Sequelize)
├── services/
│   ├── arena-service.ts       # Registry de estratégias, execução e formatação de saída
│   └── seed-service.ts        # Seed transacional, idempotente e resumo
├── store/
│   ├── fixtures.ts            # Seed determinístico puro
│   ├── in-memory.ts           # InMemoryOpsStore
│   ├── ops-store.ts           # Interface OpsStore
│   └── sequelize-store.ts     # SequelizeOpsStore
├── scripts/
│   └── seed.ts                # Entrada CLI do seed
├── tests/
│   ├── helpers/
│   │   └── scripted-chat-model.ts
│   ├── arena.test.ts
│   ├── model.test.ts
│   ├── plan-and-execute.test.ts
│   ├── react.test.ts
│   ├── seed.test.ts
│   ├── store.test.ts
│   └── trace.test.ts
└── arena.ts                   # Entrada CLI da arena (parseArgs + zod)
```

**Structure Decision**: Projeto único, sem frontend. A borda CLI (`src/arena.ts`, `src/scripts/seed.ts`) chama serviços (`src/services/*`), que dependem de estratégias/ferramentas (`src/agents/*`) e de stores (`src/store/*`). A persistência fica em `src/models/*` e só é importada pelo seed/Sequelize store. `src/agents/model.ts` é um adaptador de infraestrutura de modelo, não a camada MVC de dados.

## Implementation Strategy

### Workstream 1 — Fundação de domínio e métricas

1. Criar `src/agents/strategy.ts` com `ReasoningInput`, `RunOptions`, `TraceEvent`, `RunMetrics`, `StrategyResult` e `ReasoningStrategy`.
2. Criar `src/agents/errors.ts` com `DomainError` e subclasses (`ModelConfigError`, `InvalidIterationLimitError`, `InvalidAlertStatusError`, `ServiceNotFoundError`, `IncidentNotFoundError`, `IncidentAlreadyResolvedError`, `InvalidPlanError`, `IterationLimitError`, `UnknownStrategyError`, `DatabaseConfigError`, `ToolExecutionError`).
3. Criar `src/agents/metrics.ts` com `CountingCallbackHandler` (incrementa em `handleChatModelStart`), `IterationGuardCallback` e helper de latência.
4. Criar `src/agents/trace.ts` com:
   - conversão de mensagens LangChain em `TraceEvent[]`;
   - `formatTrace(events)` puro, com numeração, JSON de chaves ordenadas, normalização de newlines e indentação de continuações;
   - tratamento de trace vazio.
5. Criar `src/agents/model.ts` com `createChatModelFromEnv(env = process.env)`, validação zod de `OPENROUTER_API_KEY`/`OPENROUTER_MODEL`, `ChatOpenAI` com `temperature: 0` e `configuration.baseURL = "https://openrouter.ai/api/v1"`.

**Tests first**: `trace.test.ts`, `model.test.ts`.

### Workstream 2 — Store, fixtures e seed

1. Criar `src/store/ops-store.ts` com a interface `OpsStore` (`listAlerts`, `getService`, `openIncident`, `resolveIncident`, `listIncidents`).
2. Criar `src/store/fixtures.ts` com os dados determinísticos do `data-model.md` (5 serviços, 6 alertas, 1 incidente aberto) e função pura `buildSeedData()`.
3. Criar `src/store/in-memory.ts` com `InMemoryOpsStore`, cópias defensivas, filtro por status, resolução de serviço por ID/nome, geração de ID injetável e erros de domínio.
4. Criar `src/models/{service,alert,incident,index}.ts` com Sequelize, associações, índices e `DATABASE_URL` obrigatório. O módulo não é importado por testes de unidade.
5. Criar `src/store/sequelize-store.ts` implementando `OpsStore` sobre os modelos.
6. Criar `src/services/seed-service.ts`: valida `DATABASE_URL`, recusa `NODE_ENV=production` sem `--force`, abre transação, `sequelize.sync({ force: true })`, insere fixtures, valida contagens e devolve resumo.
7. Criar `src/scripts/seed.ts` e adicionar `"seed": "tsx src/scripts/seed.ts"` ao `package.json`.

**Tests first**: `store.test.ts` (contagens, filtro, abertura/resolução, erros, imutabilidade).

### Workstream 3 — Ferramentas

1. Em `src/agents/tools.ts`, definir os schemas zod de `list_alerts`, `open_incident`, `resolve_incident` e o tipo `ToolName`.
2. Implementar as tools LangChain com `tool(...)` do `@langchain/core/tools`, recebendo `OpsStore` por injeção.
3. Retornar objetos serializáveis `{ ok: true, ... }` ou `{ ok: false, error: { code, message } }`; serializar para string na fronteira da tool.
4. Garantir que erros esperados do store não escapem como exceção; erros inesperados viram `ToolExecutionError`.
5. Criar helper `createAgentTools(store)` para reutilização por ReAct, executor e testes.

**Tests**: cobertos por `store.test.ts` e pelos testes de estratégia.

### Workstream 4 — Estratégia ReAct

1. Em `src/agents/react.ts`, criar `createReactStrategy({ llm, tools })` que compila `createReactAgent({ llm, tools, prompt })`.
2. Executar com `streamMode: "values"` para coletar snapshots de mensagens; passar `callbacks: [counter, guard]` e `recursionLimit: maxIterations * 2 + 2`.
3. Converter mensagens em trace (`thought`, `action`, `observation`, `answer`).
4. Em caso de `IterationLimitError`, usar o último snapshot, adicionar `answer` informando o limite e devolver métricas parciais.
5. Garantir que a resposta final seja a última `AIMessage` sem tool calls; se vazia, usar mensagem explícita.

**Tests first**: `react.test.ts` com `ScriptedChatModel` (tool call → observação → resposta final; limite; contagem).

### Workstream 5 — Plan-and-Execute

1. Em `src/agents/plan-and-execute.ts`, definir schemas zod:
   - plano: `{ steps: string[] }` com 1..8 passos;
   - replano: `{ remainingSteps: string[]; critique: string; done: boolean; answer?: string }`.
2. Criar funções puras `capSteps(steps, max)` e `validatePlan` para o cap de 8 e rejeição de passos vazios/duplicados.
3. Criar interfaces injetáveis `Planner`, `StepExecutor`, `Replanner`; adaptadores de produção usam `llm.withStructuredOutput(...)` e um subagente ReAct limitado para executar um passo.
4. Construir `StateGraph` com `Annotation.Root` e nós `planner`, `executor`, `replanner`; aresta condicional após `replanner` (`executor` ou `END`).
5. O executor executa exatamente um passo por iteração, registra `thought`/`action`/`observation` e incrementa `iterations`.
6. O replanner revisa o restante após cada passo, registra `critique` e, se mudar o plano, registra novo `plan`; encerra quando `done`, quando não restam passos ou quando `iterations >= min(maxIterations, 8)`.
7. A resposta final é a `answer` do replanner ou uma mensagem explícita de plano não concluído.

**Tests first**: `plan-and-execute.test.ts` com planner/executor/replanner fakes; ordem dos eventos, uma etapa por iteração, cap de 8, plano inválido.

### Workstream 6 — Arena CLI

1. Em `src/services/arena-service.ts`, criar registry `react`/`plan-and-execute`, validar todos os nomes antes de executar, rodar sequencialmente com o mesmo input/options e formatar seções.
2. Em `src/arena.ts`, usar `parseArgs` de `node:util`:
   - objetivo posicional (default definido no contrato);
   - `--strategies` CSV;
   - `--max-iterations` inteiro 1..32;
   - `--help`.
3. Validar com zod antes de criar modelo/estratégias; traduzir `DomainError` para mensagem e exit code.
4. Imprimir `Resposta`, `Trace` e `Métricas` por estratégia; nunca imprimir segredos.

**Tests first**: `arena.test.ts` com registry de estratégias fake; mesmo input, saída, falha rápida para estratégia inválida.

### Workstream 7 — Validação final

1. `npm run typecheck`.
2. `npm test` (offline, sem banco).
3. `npm run seed` com `DATABASE_URL` exportado e verificar o resumo.
4. Executar a arena com modelo real se as variáveis OpenRouter estiverem disponíveis; caso contrário, registrar a validação offline como suficiente para a feature.
5. Confirmar que nenhum segredo, `.env` ou credencial foi commitado.

## Testing Plan

| Test file | Covers | Network/DB |
|-----------|--------|------------|
| `src/tests/store.test.ts` | Fixtures 5/6/3/3, filtro `list_alerts`, abertura, resolução, erros de domínio, imutabilidade | No |
| `src/tests/trace.test.ts` | Trace vazio, todos os tipos, args com chaves ordenadas, multiline, idempotência | No |
| `src/tests/model.test.ts` | Config ausente, temperatura 0, baseURL OpenRouter, sem chamada de rede | No |
| `src/tests/react.test.ts` | Trace thought/action/observation/answer, limite de iterações, contagem de LLM | No |
| `src/tests/plan-and-execute.test.ts` | Ordem planner→executor→replanner, um passo por iteração, cap 8, plano inválido | No |
| `src/tests/seed.test.ts` | Contagens do seed, status dos alertas, guarda de produção | No |
| `src/tests/arena.test.ts` | Mesmo input para todas, seleção, saída, falha rápida, exit codes | No |

`ScriptedChatModel` deve implementar `_generate`, `bindTools` e `withStructuredOutput` com respostas pré-definidas e contagem de chamadas, sem rede.

## Risks and Mitigations

| Risk | Impact | Mitigation |
|------|--------|------------|
| Diferenças de API no LangGraph 0.2 | Compilação ou trace quebrado | Fixar versões do lockfile; usar `createReactAgent`, `StateGraph` e `Annotation` conforme tipos instalados; typecheck como gate |
| `recursionLimit` não corresponder a iterações de raciocínio | Limite impreciso | Guarda por callback em `handleChatModelStart` + teste dedicado de limite |
| Modelo OpenRouter sem suporte a tool calling | ReAct/executor falham | Documentar requisito; erro claro; testar com modelo roteirizado |
| `sequelize.sync({ force: true })` destrutivo | Perda de dados se apontado para base errada | Seed dedicado, transação, recusa em produção, `DATABASE_URL` explícito |
| Latência e respostas não determinísticas em execuções reais | Comparações variam | Temperatura 0; testes com modelo roteirizado; trace formatter sem timestamps |
| Contagem de LLM com `withStructuredOutput` | Métrica subestimada | Callback em `handleChatModelStart`; teste com modelo instrumentado |
| Trace parcial quando o limite interrompe | Ação sem observação | Documentar; resposta informa o limite; teste de limite verifica trace parcial |
| Postgres indisponível no ambiente | Seed não executa | Testes offline não dependem de banco; erro explícito no seed; quickstart documenta |

## Complexity Tracking

No Constitution Check violations. No additional projects, repositories or abstractions beyond the required `OpsStore` split and strategy contract.

## Artifacts

- `specs/001-reasoning-strategies/plan.md` (this file)
- `specs/001-reasoning-strategies/research.md`
- `specs/001-reasoning-strategies/data-model.md`
- `specs/001-reasoning-strategies/quickstart.md`
- `specs/001-reasoning-strategies/contracts/reasoning-strategy.md`
- `specs/001-reasoning-strategies/contracts/tools.md`
- `specs/001-reasoning-strategies/contracts/arena-cli.md`
- `specs/001-reasoning-strategies/contracts/seed-cli.md`
