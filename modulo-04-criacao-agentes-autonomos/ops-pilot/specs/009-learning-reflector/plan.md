# Implementation Plan: Reflector de Aprendizado

**Branch**: `009-learning-reflector` | **Date**: 2026-12-09 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/009-learning-reflector/spec.md`

## Summary

Adicionar aprendizado de fatos duráveis ao chat do OpsPilot. Depois que um turno com `userId` é concluído com sucesso, um avaliador com `withStructuredOutput({ hasLearning, fact })` lê somente a última mensagem do usuário, aplica uma barreira determinística contra segredos e normaliza o fato; se ele for durável, `MemoryStore.remember` é chamado em segundo plano, sem atrasar nem alterar a resposta. Uma nova ferramenta `forget_preference` remove, por correspondência exata normalizada, as memórias do `userId` do turno corrente. O contexto do turno chega à ferramenta por `AsyncLocalStorage`, porque o LangGraph sobrescreve `configurable`; o runtime registra a ferramenta apenas no chat HTTP, mantendo arena e bench inalterados.

## Technical Context

**Language/Version**: TypeScript ESM com `strict: true`, Node.js 24 LTS

**Primary Dependencies**: `@langchain/core` (`withStructuredOutput`, `tool`), `@langchain/langgraph` existentes, `zod`, `express`, `node:async_hooks` (built-in), `node:sqlite` (`DatabaseSync`)

**Storage**: SQLite local existente via `node:sqlite`; reutiliza a tabela `memories` da feature 008 (`id`, `user_id`, `fact`, `embedding`, `created_at`); nenhuma migração de schema, apenas a operação `forgetByFact`

**Testing**: `node:test` via `tsx`, com `ScriptedChatModel` para a saída estruturada, `FakeMemoryStore` estendido, `FakeLearningScheduler` injetado no chat e `":memory:"` para o store SQLite; nenhum teste carrega o modelo real ou acessa a rede

**Target Platform**: Servidor Linux com Node.js 24; CLI existente (`dev`, `arena`, `bench`)

**Project Type**: Projeto único (serviço web + CLI) em `src/`

**Performance Goals**: O aprendizado acontece depois da resposta, em uma promise não aguardada; o turno HTTP não espera a avaliação nem a gravação. Não há meta numérica rígida nesta iteração

**Constraints**: Uma avaliação e no máximo uma memória por turno; sem novas métricas; contrato `200` do chat inalterado; fato com até 500 caracteres e uma linha; segredos bloqueados por regra determinística; falhas silenciosas para o usuário; `npm run typecheck` e `npm test` sempre verdes

**Scale/Scope**: Uma avaliação de modelo por turno com `userId`; o mesmo provedor do chat; sem fila, retry, backfill ou endpoint de gerenciamento de memória

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Princípio | Avaliação | Evidência no plano |
|-----------|-----------|--------------------|
| 1. Camadas explícitas (http/cli → controller → service → model) | PASS | `http` continua validando o corpo; `chat-service` decide quando agendar; `learning/` concentra avaliação, regras puras e serviço; `agents/memory-tools.ts` expõe a ferramenta; domínio não faz IO |
| 2. Validações na fronteira com `zod` | PASS | `chatRequestSchema` já valida `userId`; a saída do avaliador é validada por `learningDecisionSchema`; a entrada da ferramenta é validada por `forgetPreferenceInputSchema` |
| 3. Erros são domínio | PASS | `LearningOutputError` para saída estruturada inválida; falhas do avaliador, segredo, memória e ferramenta são contidas e traduzidas em resultado seguro, sem vazar detalhes |
| 4. Teste é parte da tarefa | PASS | Testes puros de normalização/segredo, avaliador com `ScriptedChatModel`, serviço, ferramenta, store e integração HTTP |
| 5. Segurança por padrão | PASS | Barreira determinística de segredos mesmo com `hasLearning: true`; nenhuma mensagem, fato ou segredo em logs/erros; ferramenta escopada ao `userId` do turno |
| 6. Spec antes de código | PASS | Spec `009-learning-reflector` validada (16/16 itens) antes deste plano |
| 7. Pequeno e reversível | PASS | Fases atômicas: contratos → regras puras → avaliador/serviço → ferramenta → chat/runtime → testes |
| 8. Funções puras | PASS | Normalização de fato, detecção de segredo, comparação exata e leitura do resultado são funções puras; IO fica no avaliador, no serviço e no store |
| 9. Persistência SQLite local | PASS | Reutiliza `node:sqlite` e a tabela `memories`; `forgetByFact` usa prepared statements e transação; testes em `":memory:"` |

**Pós-design (Phase 1)**: Reavaliado após `research.md`, `data-model.md`, `contracts/` e `quickstart.md`; todos os nove princípios continuam PASS. Nenhuma entrada em Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/009-learning-reflector/
├── plan.md                          # Este arquivo
├── research.md                      # Decisões técnicas (Phase 0)
├── data-model.md                    # Entidades, regras e fluxo (Phase 1)
├── quickstart.md                    # Cenários de validação (Phase 1)
├── contracts/
│   ├── learning-evaluator.md        # withStructuredOutput, prompt e falhas
│   ├── fact-guards.md               # Normalização e barreira de segredos
│   ├── learning-service.md          # Agendamento assíncrono e gravação
│   ├── forget-preference.md         # Ferramenta, contexto do turno e matching
│   └── chat-learning.md             # Integração com o /chat e contrato
├── checklists/requirements.md       # Checklist da spec (já existente)
└── tasks.md                         # Phase 2 (/speckit.tasks — não criado aqui)
```

### Source Code (repository root)

```text
src/
├── learning/
│   ├── contracts.ts                 # NOVO: LearningDecision, schemas e constantes
│   ├── fact.ts                      # NOVO: normalização de fato aprendido
│   ├── secrets.ts                   # NOVO: barreira determinística de segredos
│   ├── errors.ts                    # NOVO: LearningOutputError
│   ├── evaluator.ts                 # NOVO: LearningEvaluator + ModelLearningEvaluator
│   ├── service.ts                   # NOVO: LearningService (evaluate + schedule)
│   └── turn-context.ts              # NOVO: AsyncLocalStorage do turno e flag de forget
├── memory/
│   ├── memory-store.ts              # ALTERADO: ForgetResult + forgetByFact
│   ├── sqlite-memory-store.ts       # ALTERADO: forgetByFact transacional
│   └── fact.ts                      # NOVO: normalização para comparação exata
├── agents/
│   └── memory-tools.ts              # NOVO: createMemoryTools + forget_preference
├── services/
│   └── chat-service.ts              # ALTERADO: contexto do turno + agendamento
├── http/
│   ├── chat-controller.ts           # ALTERADO: recebe LearningScheduler
│   └── server.ts                    # ALTERADO: compõe llm, memória e aprendizado
└── tests/
    ├── learning-fact.test.ts        # NOVO: normalização e barreira de segredos
    ├── learning-evaluator.test.ts   # NOVO: saída estruturada, prompt e falhas
    ├── learning-service.test.ts     # NOVO: agendamento, gravação e contenção
    ├── forget-preference-tool.test.ts # NOVO: ferramenta, escopo e idempotência
    ├── memory-forget-fact.test.ts   # NOVO: forgetByFact no SQLite
    ├── learning-chat.test.ts        # NOVO: integração HTTP e contrato
    ├── helpers/memory-store.ts      # ALTERADO: forgetByFact + duplicatas
    ├── helpers/learning.ts          # NOVO: FakeLearningScheduler/FakeEvaluator
    └── helpers/scripted-chat-model.ts # REUTILIZADO
```

**Structure Decision**: Projeto único existente. O novo módulo `src/learning/` segue a separação já usada por `src/memory/` (contrato, regras puras, serviço e runtime). A ferramenta fica em `src/agents/`, ao lado das demais ferramentas, mas não é adicionada a `createAgentTools`; somente o registry HTTP a compõe, preservando arena, bench, MCP e os testes existentes.

## Design Decisions

1. **Contexto por turno com `AsyncLocalStorage`**: o LangGraph substitui `config.configurable` por chaves internas dentro das ferramentas (validado em protótipo), então `runChat` executa a estratégia dentro de `runWithChatTurn({ userId, turn })`. A ferramenta lê `getChatTurnContext()` e nunca depende de estado global mutável compartilhado entre requisições.
2. **Flag de esquecimento no turno**: `LearningTurn` é um objeto `{ forgetUsed: boolean }` criado por turno. A ferramenta marca `forgetUsed = true` na primeira invocação, mesmo quando não encontra o fato ou quando a memória falha; `runChat` consulta a flag depois do sucesso.
3. **Agendamento best-effort**: `LearningService.schedule` dispara `setImmediate` e não retorna promise. `evaluate` contém todas as falhas internamente. `runChat` chama `schedule` depois do append bem-sucedido e envolve a chamada em `try/catch`, para que nem um scheduler defeituoso derrube o chat.
4. **Saída estruturada validada**: `learningDecisionSchema = z.object({ hasLearning: z.boolean(), fact: z.string() })`; `ModelLearningEvaluator` usa `llm.withStructuredOutput(schema, { name: "learning" })` e faz `safeParse` do retorno. Saída inválida vira `LearningOutputError`, sem incluir a mensagem ou o fato na mensagem de erro.
5. **Prompt do avaliador**: prompt de sistema fixo com regras explícitas e exemplos de fato durável (preferência, time, papel, contexto estável, restrição recorrente), pedido pontual, pergunta/comando/status e segredo. O avaliador recebe apenas `request.message` como `HumanMessage`.
6. **Barreira determinística de segredos**: `containsSecret(fact)` é pura e cobre senha/password, token, API key, private key, credencial, cookie de sessão, `Authorization: Bearer`, JWT, prefixos conhecidos (`sk-`, `ghp_`, `xox...`), strings de conexão com usuário:senha e tokens longos de alta entropia. A barreira roda depois da normalização e antes de `remember`, independentemente de `hasLearning`.
7. **Normalização do fato aprendido**: `normalizeLearnedFact(raw)` aceita apenas string, faz trim, rejeita vazio, rejeita `\n`/`\r`, rejeita acima de 500 caracteres e preserva o texto interno. O limite e a regra de uma linha são barreiras de segurança contra conteúdo colado e fatos compostos.
8. **Esquecimento exato, não semântico**: `normalizeFactForComparison` faz trim, remove um prefixo de bullet (`-`, `*`, `•`), colapsa espaços internos e aplica `toLowerCase`. `MemoryStore.forgetByFact(userId, fact)` compara o texto normalizado de todas as memórias do usuário, remove **todas** as correspondências em transação e devolve `{ removed, removedCount }`. Nenhuma similaridade semântica é usada.
9. **Ferramenta separada das ferramentas de ops**: `createMemoryTools(memoryStore)` devolve `[forget_preference]`; `createRuntimeRegistry({ llm, memoryStore })` concatena essas ferramentas apenas no registry do chat. `createAgentTools`, arena, bench e MCP permanecem inalterados. A descrição orienta o assistente a usar a ferramenta somente em pedido explícito e copiar o texto exato do bloco de memórias.
10. **Serviço injetável e testável**: `LearningService` depende de `LearningEvaluator` e `MemoryStore`; `LearningScheduler` é a interface mínima usada pelo chat. Testes injetam avaliador fake, memory fake e scheduler fake; o runtime compõe `ModelLearningEvaluator` com o mesmo `llm` do chat.
11. **Ordem do chat preservada**: `runChat` valida conversa, carrega histórico, seleciona estratégia, faz recall, compõe o prompt, executa, persiste o turno e só então agenda o aprendizado. Falha de recall/estratégia/timeout/append não agenda aprendizado. A resposta `200` continua com `answer`, `trace`, `metrics` e `conversationId`; nenhuma métrica nova.
12. **Privacidade em erros e logs**: nenhuma camada registra a mensagem original, o fato candidato, o segredo ou detalhes internos. Erros de domínio têm mensagens genéricas; a ferramenta devolve `{ removed: false, removedCount: 0 }` em falha, sem código interno.
13. **Sem migração de schema**: `forgetByFact` lê `id, fact` da tabela existente e deleta por `id` + `user_id`; não há coluna nova, índice novo nem alteração nas linhas da feature 008.
14. **Escopo e isolamento**: toda operação de aprendizado, recall e esquecimento usa o `userId` já validado na fronteira (trim, 1..200). Sem `userId`, não há avaliação, gravação, recall ou remoção; a ferramenta responde `removed: false, removedCount: 0`.

## Complexity Tracking

> Sem violações da constituição que precisem de justificativa.

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| Nenhuma | — | — |

## Phase Status

- [x] Phase 0 — Research (`research.md`)
- [x] Phase 1 — Data model, contracts e quickstart
- [x] Phase 2 — Tasks (`/speckit.tasks`)
- [x] Phase 3 — Implement (`/speckit.implement`)
