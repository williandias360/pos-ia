# Research: Reflector de Aprendizado

**Feature**: `009-learning-reflector` | **Date**: 2026-12-09

Este documento resolve as decisões técnicas necessárias para implementar a spec sem `NEEDS CLARIFICATION`.

## D-001 — Momento do aprendizado

- **Decision**: executar o aprendizado somente depois que o turno foi concluído com sucesso, o turno foi persistido e a resposta já está pronta. `LearningService.schedule` dispara o trabalho com `setImmediate` e não retorna promise; `runChat` não aguarda a avaliação nem a gravação.
- **Rationale**: cumpre FR-005 e SC-004 sem acoplar a latência do chat ao modelo avaliador. O `setImmediate` roda depois do ciclo de I/O corrente, o que dá à resposta HTTP chance de ser entregue antes do trabalho pesado.
- **Alternatives considered**: aguardar a avaliação antes de responder (aumenta a latência e viola FR-005); `queueMicrotask` (roda antes da resposta); worker thread/fila externa (complexidade desproporcional e sem requisito).

## D-002 — Saída estruturada

- **Decision**: `learningDecisionSchema = z.object({ hasLearning: z.boolean(), fact: z.string() })`, consumido via `llm.withStructuredOutput(schema, { name: "learning" })`, com `safeParse` do resultado.
- **Rationale**: é exatamente o formato pedido pelo usuário, reaproveita o padrão já usado em `reflection.ts` e `plan-and-execute.ts`, e permite validar tipos na fronteira do modelo. `safeParse` evita confiar no provedor.
- **Alternatives considered**: pedir JSON em texto e fazer `JSON.parse` manual (mais frágil); confiar no retorno do modelo sem validação (quebra FR-018); usar duas chamadas separadas (mais custo e sem ganho).

## D-003 — Contexto do turno para a ferramenta

- **Decision**: `runChat` executa a estratégia dentro de `runWithChatTurn({ userId, turn }, ...)`, implementado com `AsyncLocalStorage`. A ferramenta `forget_preference` lê o contexto por `getChatTurnContext()`.
- **Rationale**: o LangGraph substitui `config.configurable` por chaves internas (`__pregel_*`, `checkpoint_map`, etc.) antes de chamar a ferramenta; um protótipo confirmou que `userId` passado em `configurable` não chega ao `tool`. `AsyncLocalStorage` propaga o contexto por toda a execução assíncrona, inclusive através de `createReactAgent`, `withReflection` e do grafo de plano-e-execução, sem estado global compartilhado entre requisições.
- **Alternatives considered**: `configurable` (não chega à ferramenta); criar tools e estratégias por requisição (quebra o registry e aumenta o custo); mutar um objeto global com o `userId` (corrida entre requisições concorrentes); embutir `userId` no texto da ferramenta (o modelo poderia inventar ou trocar).

## D-004 — Barreira de segredos

- **Decision**: implementar `containsSecret(fact)` pura, aplicada depois da normalização e antes de `remember`, independentemente de `hasLearning`.
- **Rationale**: FR-015 exige defesa determinística mesmo quando o modelo erra. Uma lista de padrões e uma checagem de entropia cobrem credenciais comuns sem depender de rede ou de nova dependência.
- **Alternatives considered**: confiar só no prompt (viola FR-015); usar um classificador adicional (mais latência e custo); persistir e filtrar na leitura (o segredo já estaria gravado).

## D-005 — Normalização do fato aprendido

- **Decision**: `normalizeLearnedFact` faz trim, rejeita vazio, rejeita `\r`/`\n` e rejeita acima de 500 caracteres, preservando o restante do texto.
- **Rationale**: FR-009 e FR-010 pedem exatamente essas barreiras. Preservar o texto interno evita perder nuance da preferência e mantém o idioma original.
- **Alternatives considered**: colapsar espaços internos (muda o fato e a comparação de esquecimento); truncar em 500 (perde conteúdo silenciosamente); aceitar múltiplas linhas (permite colar blocos e segredos compostos).

## D-006 — Esquecimento por texto exato

- **Decision**: adicionar `MemoryStore.forgetByFact(userId, fact)` que normaliza para comparação (trim, bullet inicial, espaços internos e caixa), encontra **todas** as memórias exatamente iguais do usuário e as remove em transação, devolvendo `{ removed, removedCount }`. Nenhuma similaridade semântica é usada.
- **Rationale**: FR-024 a FR-030 pedem correspondência exata normalizada, remoção de todas as correspondências e idempotência. Reutilizar a tabela `memories` evita schema novo.
- **Alternatives considered**: `forget(userId, memoryId)` com o modelo informando o id (expõe identificadores e permite remover memória errada); busca semântica (removeria preferências parecidas sem confirmação); `DELETE ... WHERE fact = ?` puro (não cobre caixa/bullet/espaços).

## D-007 — Ferramenta separada das ferramentas de ops

- **Decision**: criar `src/agents/memory-tools.ts` com `createMemoryTools(memoryStore)` e concatenar o resultado em `createRuntimeRegistry`, somente no chat HTTP. `createAgentTools`, arena, bench e MCP não mudam.
- **Rationale**: FR-037 limita o escopo ao chat HTTP e FR-022 pede a ferramenta para as estratégias de chat. Separar também evita alterar as expectativas de descrição e de schema dos testes existentes.
- **Alternatives considered**: adicionar `forget_preference` a `createAgentTools` (levaria a ferramenta para arena/bench/MCP e exigiria ajustar contratos existentes); criar a ferramenta dentro de cada estratégia (duplicação e difícil de testar).

## D-008 — Serviço de aprendizado injetável

- **Decision**: `LearningEvaluator` e `LearningScheduler` são interfaces; `ModelLearningEvaluator` encapsula o modelo e `createLearningService` orquestra decisão, normalização, segredo e `remember`. O runtime injeta o mesmo `llm` do chat; os testes injetam fakes.
- **Rationale**: mantém o domínio testável, permite provar a ordem das barreiras e evita que o `runChat` conheça detalhes de prompt/modelo. Segue o padrão de injeção já usado no chat e no store.
- **Alternatives considered**: chamar o modelo diretamente em `runChat` (mistura camadas); testar apenas com modelo real (lento, não determinístico e dependente de rede); fazer o serviço lançar erros para o chat (violaria FR-019).

## D-009 — Contenção de falhas

- **Decision**: `LearningService.evaluate` captura qualquer falha do avaliador, da validação, da barreira ou da memória e devolve um status interno (`learned`, `duplicate`, `not_learned`, `invalid`, `secret`, `failed`). O chat nunca vê exceção do aprendizado.
- **Rationale**: FR-018 a FR-021 e SC-008 pedem que a resposta e o turno persistido permaneçam intactos. Status interno ajuda os testes sem expor conteúdo.
- **Alternatives considered**: propagar a falha (muda o status do chat); logar a mensagem/fato (viola FR-020); repetir automaticamente (latência e nova chance de vazar conteúdo).

## D-010 — Contrato do chat

- **Decision**: nenhum campo novo obrigatório, nenhuma métrica nova e nenhuma alteração em `answer`, `trace`, `metrics` ou `conversationId`. O agendamento é opcional na composição (`learning?`), então clientes e testes existentes continuam funcionando.
- **Rationale**: FR-034 a FR-036 e SC-007 preservam a compatibilidade da feature 007/008.
- **Alternatives considered**: adicionar `learnedFact` à resposta (expõe conteúdo e muda contrato); adicionar métrica `learningCalls` (escopo não pedido); tornar `userId` obrigatório (quebra clientes existentes).

## D-011 — Estratégia de testes

- **Decision**: usar `ScriptedChatModel` para simular a saída estruturada, `FakeMemoryStore` para registrar chamadas, `FakeLearningScheduler` para provar agendamento sem concorrência real e `":memory:"` para testar `forgetByFact` e o fluxo aprendido → recall. O contexto do turno é testado com a ferramenta real dentro de `runWithChatTurn`.
- **Rationale**: cobre todos os FRs sem rede, sem download de modelo e sem depender de timing de `setImmediate` no teste HTTP. O teste de `schedule` verifica que ele retorna imediatamente e que `evaluate` contém falhas.
- **Alternatives considered**: usar o modelo real (viola determinismo); testar `setImmediate` no HTTP (flaky); mockar a ferramenta no teste de integração (não provaria o escopo por turno).

## D-012 — Privacidade e logs

- **Decision**: nenhuma camada loga mensagem, fato candidato, segredo ou detalhes de exceção. Erros de domínio têm mensagens genéricas e a ferramenta devolve `{ removed: false, removedCount: 0 }` em falha.
- **Rationale**: FR-020 e FR-033 exigem que conteúdo sensível não apareça em erros, respostas ou logs. O resultado booleano é suficiente para o assistente e não expõe identificadores.
- **Alternatives considered**: logar o fato em nível debug (risco de segredo em log); devolver o código do erro da memória (exposição interna); devolver ids removidos (viola FR-027).

## D-013 — Compatibilidade com o runtime

- **Decision**: `createRuntimeRegistry` passa a aceitar `{ llm?, memoryStore? }` opcionais; `startServer` cria um único `llm`, um `MemoryStore` e um `LearningService`, e injeta todos. `createApp` e `createChatController` aceitam `learning?`.
- **Rationale**: evita criar duas instâncias do modelo e garante que a ferramenta de esquecimento use o mesmo store do recall. Os parâmetros opcionais preservam chamadas existentes.
- **Alternatives considered**: criar o modelo duas vezes (desperdício e configurações divergentes); instanciar o serviço dentro do controller (dificulta teste e mistura camadas); tornar `learning` obrigatório (quebra testes e composições existentes).

## D-014 — Escopo negativo

- **Decision**: não criar endpoints de memória, não fazer backfill de conversas existentes, não aprender sem `userId`, não usar busca semântica para esquecer, não alterar arena/bench/CLIs e não persistir decisões de aprendizado.
- **Rationale**: FR-037, FR-039 e FR-040 delimitam a iteração. Persistir decisões exigiria schema novo sem requisito.
- **Alternatives considered**: backfill (aprendizado retroativo proibido); tabela de auditoria de aprendizado (escopo não pedido e risco de guardar conteúdo sensível); endpoint de listagem (fora de escopo).
