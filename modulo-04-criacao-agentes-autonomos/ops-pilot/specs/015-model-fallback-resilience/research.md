# Research: Resiliência de Modelo com Fallback

**Feature**: `015-model-fallback-resilience` | **Date**: 2026-12-16

Nenhum `[NEEDS CLARIFICATION]` permaneceu: a spec fixou o modelo reserva opcional, retry no primário, fallback via `withFallbacks`, evento de trace `fallback`, `metrics.modelUsed` e `503` quando nenhum modelo responde. As decisões abaixo registram como implementar isso sem quebrar os contratos existentes do OpsPilot.

---

## Decision 1 — Wrapper `ResilientChatModel` preserva a interface `BaseChatModel`

**Decision**: Manter `createChatModelFromEnv(env)` como ponto único da fábrica, mas retornar um `ResilientChatModel` que estende `BaseChatModel` e encapsula o primário e o reserva. O wrapper:

- cria o runnable do primário com `withRetry({ stopAfterAttempt: 2 })` (duas tentativas totais por padrão, configurável na fábrica para testes);
- quando há reserva distinto, aplica `withFallbacks([reserva])` sobre o runnable do primário;
- implementa `bindTools` usando os modelos internos e devolvendo um `Runnable` que preserva `invoke`/`stream`, para que `createReactAgent`, Plan-and-Execute e `withStructuredOutput` continuem funcionando;
- implementa `_generate` invocando o runnable resiliente e convertendo a `AIMessage` retornada em `ChatResult` (incluindo `usage_metadata`/`tokenUsage` para as métricas de tokens).

**Rationale**: `withRetry`/`withFallbacks` retornam `Runnable`, que não expõe `bindTools` nem `withStructuredOutput`; devolver esse runnable diretamente quebraria as estratégias existentes. Um wrapper `BaseChatModel` mantém o tipo e o comportamento observável dos consumidores atuais, enquanto usa as APIs pedidas internamente.

**Alternatives considered**:
- Retornar `RunnableWithFallbacks` e ajustar todos os consumidores para `Runnable`: exigiria reescrever bindTools/structured output e os tipos das estratégias; rejeitado.
- Implementar retry/fallback manualmente em cada estratégia: duplicaria lógica, não cumpriria a fábrica única e deixaria sumarização/aprendizado sem resiliência; rejeitado.
- Usar apenas `withFallbacks` sem retry: não atende ao pedido de `withRetry` no primário; rejeitado.

---

## Decision 2 — `OPENROUTER_MODEL_FALLBACK` opcional, com normalização determinística

**Decision**: Adicionar `OPENROUTER_MODEL_FALLBACK` ao schema de ambiente como string opcional, com `trim`. Valor ausente, vazio ou apenas espaços é normalizado para `undefined` (sem reserva). Se o valor normalizado for igual a `OPENROUTER_MODEL`, também é tratado como ausente, pois não há reserva distinto. `OPENROUTER_API_KEY` e `OPENROUTER_MODEL` continuam obrigatórios e o erro `ModelConfigError` existente é preservado.

**Rationale**: A variável nova não pode quebrar ambientes que só configuram o primário. A normalização evita chamadas duplicadas ao mesmo modelo e mantém o contrato determinístico. A validação na fábrica (fronteira de configuração) segue o princípio de zod na borda.

**Alternatives considered**:
- Tornar `OPENROUTER_MODEL_FALLBACK` obrigatório: quebraria instalações existentes e contraria a spec; rejeitado.
- Rejeitar valor vazio com `ModelConfigError`: transformaria uma configuração opcional ausente em falha de startup; rejeitado.
- Permitir reserva igual ao primário: faria uma segunda tentativa inútil e poderia mascarar a ausência de redundância; rejeitado.

---

## Decision 3 — Tracker por turno com `AsyncLocalStorage` para fallback e `modelUsed`

**Decision**: Criar `src/agents/model-resilience.ts` com:

- `ModelFallbackEvent` (`from`, `to`, `node`);
- `ModelResilienceTracker` com `fallbackEvents` e `modelUsed`;
- armazenamento `AsyncLocalStorage` que associa o tracker ao turno e o nó atual (`GraphNode`);
- `runWithModelResilience(tracker, operation)` para abrir o escopo do turno;
- `withModelNode(node, operation)` para indicar o nó que está executando (`roteador`, `react`, `planExecute`, `reflect`);
- `recordModelFallback(from, to)` e `recordModelUsed(model)` chamados pelo `ResilientChatModel`.

O grafo abre o tracker ao redor de `invoke`, envolve o roteador com `withModelNode("roteador", ...)` e a estratégia escolhida com `withModelNode(nodeName, ...)`. O wrapper registra a troca para o reserva e o modelo que atendeu com sucesso. O grafo lê o snapshot ao final e usa os eventos para o trace e `modelUsed`.

**Rationale**: O evento `fallback` precisa saber em qual nó ocorreu, e o mesmo modelo é compartilhado por roteador, estratégias, resumo e aprendizado. `AsyncLocalStorage` já é usado pelo projeto (`learning/turn-context.ts`), isola turnos concorrentes e permite que o wrapper registre observabilidade sem conhecer grafo, HTTP ou estratégias. Um callback handler custom também funcionaria, mas exigiria propagar callbacks e nós por todas as camadas; o tracker concentra isso em um escopo por turno.

**Alternatives considered**:
- Emitir evento apenas por `response_metadata` da mensagem: o roteador usa `withStructuredOutput` e perde a mensagem bruta; não cobriria todos os casos; rejeitado.
- Guardar estado mutável global no modelo: misturaria turnos concorrentes; rejeitado.
- Alterar todas as estratégias para receber um coletor de trace: mudaria assinaturas públicas e duplicaria a lógica; rejeitado.

---

## Decision 4 — Política de retry e fallback

**Decision**: O primário e o reserva usam `withRetry({ stopAfterAttempt: 2 })`: duas tentativas totais (uma nova tentativa) no primário antes de acionar o reserva e, depois, no reserva. O reserva é acionado no máximo uma vez como ramo de fallback por chamada. A política é configurável no wrapper (`maxAttempts`/`retryFactory`) para testes determinísticos, mas o padrão de produção é o acima. Erros de abort/timeout do sinal externo não são convertidos em falha de modelo; devem continuar propagando para que o `withTimeout` do `/chat` produza `504`.

**Rationale**: Uma nova tentativa cobre falhas transitórias sem alongar demais a latência; o reserva é a segunda linha de defesa, com a mesma política limitada solicitada para a fábrica. A separação entre falha de modelo e abort/timeout preserva a precedência de `504` sobre `503`.

**Alternatives considered**:
- Várias tentativas adicionais no primário e no reserva: aumentaria muito a latência e o custo; rejeitado.
- Nenhuma tentativa no primário: não atenderia ao pedido de `withRetry`; rejeitado.
- Retry ilimitado no reserva: o reserva já é a última opção; uma falha após a política limitada deve encerrar em `503`; rejeitado.

---

## Decision 5 — Evento `fallback` no trace e `metrics.modelUsed`

**Decision**:
- Adicionar a `TraceEvent` a variante `{ type: "fallback"; from: string; to: string; node: GraphNode }`.
- `formatTrace` passa a renderizar `[node] fallback: <from> → <to>` de forma determinística.
- O grafo consolida os eventos do tracker: eventos de fallback do roteador entram imediatamente após o evento `route`; eventos de fallback da estratégia entram após os eventos da estratégia e antes do único `answer` final. Cada acionamento do reserva gera um evento, na ordem de ocorrência.
- `ProductionGraphResult` ganha `modelUsed: string | null`; `ChatMetrics` ganha `modelUsed: string | null`.
- `modelUsed` é o modelo reserva quando houve ao menos um evento `fallback` no turno; caso contrário, o último modelo que atendeu com sucesso; se não houve chamada de modelo, `null`. Quando o wrapper não expõe identidade (ex.: dublê de teste) mas houve chamada (`llmCalls > 0`), o grafo usa `OPENROUTER_MODEL` do ambiente como primário; sem essa configuração, permanece `null`.

**Rationale**: O evento `fallback` no trace dá auditabilidade por nó, enquanto `modelUsed` funciona como indicador rápido de degradação. A ordem escolhida preserva os invariantes da feature 014 (um `route` e um `answer` final) e mantém o trace determinístico sem exigir timestamps. O fallback do roteador continua sendo um evento de modelo, distinto do `route` de fallback para `react`.

**Alternatives considered**:
- Colocar todos os eventos de fallback no início do trace: perderia a relação com o nó e a ordem de execução; rejeitado.
- Não adicionar `node` ao evento: violaria o contrato global de trace da feature 014; rejeitado.
- Fazer `modelUsed` refletir apenas a última chamada: uma chamada posterior ao primário esconderia a degradação; a spec assumiu reserva como indicador do turno; rejeitado.

---

## Decision 6 — Falha total vira `503 MODEL_UNAVAILABLE`

**Decision**: Adicionar `ModelUnavailableError` em `src/agents/errors.ts` com código `MODEL_UNAVAILABLE` e mensagem pública genérica. O `ResilientChatModel` traduz a falha final do primário (sem reserva) ou do reserva para esse erro, preservando a causa apenas em memória. O nó `roteador` deve relançar `ModelUnavailableError` em vez de aplicar o fallback de rota; erros de saída estruturada inválida continuam caindo no fallback de rota `react`. O controller mapeia `ModelUnavailableError` para `503` com `{ code: "MODEL_UNAVAILABLE", message }`, sem stack, provedor ou payload bruto. O turno não é persistido porque o `append` do `runChat` só ocorre após sucesso.

**Rationale**: Separa indisponibilidade total de modelo (503) de decisão de rota inválida (fallback `react`, 200) e de timeout (504). Mantém o envelope de erro existente e evita vazamento de detalhes internos.

**Alternatives considered**:
- Deixar a falha total cair como `500`: não atende à spec e mistura erro de infraestrutura com bug interno; rejeitado.
- Fazer o roteador cair em `react` quando o modelo está totalmente indisponível: a estratégia também falharia e o turno acabaria em 500/504, além de mascarar a indisponibilidade; rejeitado.
- Retornar `502`: o contrato pedido é `503`; rejeitado.

---

## Decision 7 — Escopo de observabilidade e preservação dos fluxos existentes

**Decision**: O tracker de fallback e `metrics.modelUsed` cobrem as chamadas do roteador e das estratégias dentro do grafo unificado do `/chat`. Sumarização e aprendizado usam o mesmo modelo resiliente (portanto ganham retry/fallback), mas são operações best-effort e não alteram o trace nem `modelUsed` do turno; uma falha total nelas continua sendo contida pelo comportamento atual. Arena, bench e MCP usam a fábrica resiliente e mantêm seus formatos de saída atuais.

**Rationale**: Evita que uma falha de resumo (que já é silenciosa por contrato) contamine o trace do turno ou transforme um `/chat` bem-sucedido em `503`. Mantém o escopo pequeno e alinhado à spec.

**Alternatives considered**:
- Instrumentar também sumarização/aprendizado no trace: aumentaria o escopo, poderia expor eventos de operações internas e não é exigido pela spec; rejeitado.
- Não usar o wrapper em arena/bench: contrariaria o pedido de fábrica compartilhada e deixaria CLIs sem resiliência; rejeitado.

---

## Decision 8 — Estratégia de testes offline

**Decision**:
- Atualizar `src/tests/model.test.ts` para validar schema de ambiente, fallback ausente/vazio/igual ao primário, criação do wrapper e preservação do erro de configuração obrigatória.
- Criar `src/tests/model-resilience.test.ts` com modelos fake roteirizados: primário falha e sucede no retry (sem fallback), primário falha após retry e reserva sucede (evento `fallback`, `modelUsed` reserva), primário sem reserva falha (`ModelUnavailableError`), reserva também falha, `bindTools`/`withStructuredOutput` continuam funcionando e o modelo usado é registrado.
- Estender `src/tests/helpers/scripted-chat-model.ts` para aceitar respostas de erro/falha por chamada, mantendo o comportamento atual quando não configurado.
- Adicionar cenários em `src/tests/production-graph.test.ts` e `src/tests/http-chat-router.test.ts`: fallback no roteador e na estratégia com evento no nó correto, `metrics.modelUsed`, `503` sem persistência, precedência de `400/404/422/504`.
- Ajustar `chat-errors.test.ts`, `chat-token-metrics.test.ts` e demais testes que comparam o objeto de métricas para incluir `modelUsed` quando aplicável.
- Todos os testes usam objetos de ambiente e modelos fake; nenhuma rede, banco ou `.env`.

**Rationale**: Cobre os critérios de aceitação sem depender do OpenRouter e sem tornar a suíte lenta. O helper de falha roteirizada permite exercitar retry/fallback de forma determinística.

**Alternatives considered**:
- Testar com provedor real: violaria offline/segurança e seria não determinístico; rejeitado.
- Testar apenas via HTTP: dificultaria isolar o wrapper e o tracker; unitários + integração dão cobertura adequada; rejeitado.
