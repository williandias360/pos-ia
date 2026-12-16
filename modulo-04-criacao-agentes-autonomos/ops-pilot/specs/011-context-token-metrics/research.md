# Research: Instrumentação de Contexto e Tokens

**Feature**: `011-context-token-metrics` | **Date**: 2026-12-14

Nenhum `NEEDS CLARIFICATION` permaneceu: a spec fixou a fórmula de estimativa, a semântica de `null`, a agregação por turno, as fontes do breakdown, o formato do script e os critérios de teste. As decisões abaixo registram como implementar dentro dos padrões já existentes no OpsPilot.

---

## Decision 1 — `src/context/tokens.ts` como módulo puro de medição

**Decision**: Criar `src/context/tokens.ts` com:

- `estimateTokens(text: string): number`
- `estimateContextBreakdown(input: ContextBreakdownInput): ContextBreakdown`
- `extractPromptTokens(output: LLMResult): number | null`
- `sumUsage(...usages: ReadonlyArray<TokenUsage | undefined>): TokenUsage`
- tipos `ContextBreakdown`, `ContextBreakdownInput`, `TokenUsage`

`estimateTokens` usa `Math.ceil(Array.from(text).length / 4)`; texto vazio resulta em `0`. `Array.from` conta code points, não unidades UTF-16, para que acentos e símbolos não-BMP sejam tratados como caracteres.

**Rationale**: Concentra a fórmula em um único lugar, mantém a estimativa pura e testável e permite que o breakdown reutilize a mesma regra. O script apenas exibe o `promptTokens` real retornado pelo chat. Não adiciona dependência de tokenizer.

**Alternatives considered**:
- Tokenizer real (`tiktoken`, `@huggingface/transformers`): rejeitado por ser dependente de modelo, mais lento e desnecessário para uma estimativa declaradamente aproximada.
- `text.length / 4`: rejeitado porque `length` conta unidades UTF-16 e diverge da noção de caracteres usada na spec.
- Estimar o prompt já composto: rejeitado porque mistura rótulos, separadores e blocos, dificultando a quebra por fonte.

---

## Decision 2 — Usage real via `handleLLMEnd`

**Decision**: Estender `CountingCallbackHandler` em `src/agents/metrics.ts` para implementar `handleLLMEnd(output: LLMResult)`. O handler acumula `promptTokens` e uma flag `usageObserved`. A extração fica em `extractPromptTokens`:

1. Usar `output.llmOutput?.tokenUsage?.promptTokens` quando for inteiro maior ou igual a `0`.
2. Caso contrário, usar `usage_metadata.input_tokens` da primeira `ChatGeneration` disponível.
3. Caso nenhum valor válido exista, retornar `null`.

Se ambos existirem, o `llmOutput` prevalece e o metadado da mensagem não é somado, evitando contagem dupla. `0` é válido e marca `usageObserved = true`; valores negativos, fracionários, `NaN` ou de tipo errado são ignorados.

**Rationale**: O `@langchain/core` 0.3.80 chama `handleLLMEnd` uma vez por execução de modelo, tanto em streaming quanto em geração normal, e já converte `usage_metadata` em `llmOutput.tokenUsage` para chat models. O `@langchain/openai` 0.4.9 preenche ambos. O callback cobre ReAct, planner, executor, replanner e crítico sem código específico de provedor.

**Alternatives considered**:
- Ler usage apenas da `AIMessage` final: rejeitado porque perde chamadas intermediárias de ferramentas e de planejamento.
- Instrumentar cada estratégia manualmente: rejeitado por duplicação e risco de esquecer caminhos.
- Usar a API do provedor diretamente: rejeitado por acoplamento e por não cobrir modelos alternativos.
- Usar a estimativa como fallback: rejeitado pela spec; `promptTokens` deve ser real ou `null`.

**Evidência técnica**: `node_modules/@langchain/core/dist/language_models/chat_models.js` monta `llmOutput.tokenUsage` a partir de `chunk.message.usage_metadata` e chama `handleLLMEnd({ generations, llmOutput })`. `node_modules/@langchain/openai/dist/chat_models.js` preenche `usage_metadata` na geração e `tokenUsage` no `llmOutput`.

---

## Decision 3 — Propagar usage por `StrategyResult.usage` opcional

**Decision**: Manter `RunMetrics` como `{ llmCalls, latencyMs }` e adicionar um campo opcional `usage?: TokenUsage` em `StrategyResult`. Estratégias reais retornam `{ promptTokens }` a partir do contador. A reflexão combina o usage da base, de cada veredito do crítico e de cada regeneração com `sumUsage`.

No `chat-service`, `metrics.promptTokens` recebe `result.usage?.promptTokens ?? null`.

**Rationale**: Evita alterar `RunMetrics`, que é serializado por arena e bench. Assim, arena, bench, CLIs e MCP continuam com a mesma saída. O campo opcional mantém compatibilidade com estratégias fake e com testes existentes.

**Alternatives considered**:
- Adicionar `promptTokens` a `RunMetrics`: rejeitado porque arena e bench passariam a expor um campo novo e os fallbacks de métricas precisariam mudar.
- Guardar usage no `trace`: rejeitado porque o trace é semântico e não deve carregar telemetria.
- Usar um coletor global: rejeitado por risco de vazamento entre requisições concorrentes.

---

## Decision 4 — Breakdown como função pura de textos por fonte

**Decision**: `estimateContextBreakdown` recebe os textos já separados:

```ts
interface ContextBreakdownInput {
  system?: string;
  history?: ReadonlyArray<string>;
  memories?: ReadonlyArray<string>;
  request: string;
}
```

- `system`: `estimateTokens(system ?? "")`.
- `history`: soma de `estimateTokens` para cada conteúdo de mensagem carregada.
- `memories`: soma de `estimateTokens` para cada fato efetivamente injetado.
- `request`: `estimateTokens(request)`.
- `total`: soma exata dos quatro campos.

Não são somados rótulos (`[Histórico recente da conversa]`, `Usuário:`, etc.), separadores, schemas de ferramentas nem prompts auxiliares.

**Rationale**: Produz uma quebra determinística, sem IO e sem dependência de como o prompt é concatenado. Somar por item evita que separadores artificiais entrem na estimativa e mantém a regra de "conteúdo bruto" da spec.

**Alternatives considered**:
- Estimar o prompt composto inteiro: rejeitado porque não separa fontes e inclui rótulos.
- Estimar uma string concatenada com `\n`: rejeitado porque conta separadores que a spec exclui.
- Usar um tokenizer: rejeitado pelo custo e pela natureza aproximada do breakdown.

---

## Decision 5 — Expor `systemPrompt` opcional na estratégia

**Decision**: Adicionar `readonly systemPrompt?: string` a `ReasoningStrategy`:

- `createReactStrategy` expõe `options.prompt ?? SYSTEM_PROMPT`.
- `createPlanAndExecuteStrategy` expõe `PLANNER_PROMPT` como instrução principal.
- `withReflection` herda `strategy.systemPrompt`.
- Estratégias fake sem a propriedade valem `0` no breakdown.

**Rationale**: O chat service precisa estimar a fonte `system` antes de executar a estratégia. Expor a instrução na própria estratégia evita um mapa por nome no serviço e mantém o prompt encapsulado. A spec permite que instruções auxiliares de reflexão, planejamento e execução fiquem fora do breakdown; o `promptTokens` real cobre a diferença.

**Alternatives considered**:
- Mapear nomes de estratégia para prompts no `chat-service`: rejeitado por acoplamento e duplicação.
- Descobrir o system prompt a partir do trace: rejeitado porque o breakdown é calculado antes da execução.
- Somar todos os prompts auxiliares: rejeitado porque superestimaria ramificações que podem não executar.

---

## Decision 6 — Normalizar memórias com helper compartilhado

**Decision**: Extrair `normalizeMemories(facts: ReadonlyArray<string>): string[]` em `src/agents/history.ts`. `composePrompt` passa a usá-lo, e o `chat-service` usa o mesmo helper para alimentar `estimateContextBreakdown.memories`.

**Rationale**: Garante que o breakdown conte exatamente os fatos que o prompt injeta, após trim e descarte de vazios. Evita divergência entre a composição real e a medição.

**Alternatives considered**:
- Duplicar `trim`/`filter` no serviço: rejeitado por risco de drift.
- Contar todos os fatos retornados pelo recall: rejeitado porque fatos vazios não entram no prompt.

---

## Decision 7 — Script `scripts/conversa-longa.sh` com bash, curl e jq

**Decision**: Criar um script bash executável que:

- Usa `set -euo pipefail`.
- Lê `BASE_URL` (default `http://localhost:3000`) e `TURNS` (default `8`).
- Valida `TURNS` como inteiro `>= 1`.
- Verifica `jq` e `curl` com mensagem clara.
- Mantém um `userId` fixo de demonstração (`u-longa`) e reutiliza o `conversationId` da primeira resposta.
- Envia mensagens distintas, ciclando uma lista se `TURNS` for maior que a lista.
- Imprime em stdout exatamente uma linha por turno: `turno <n>: promptTokens=<valor>` ou `n/a`.
- Imprime o `conversationId` e erros em stderr.
- Falha com exit code não zero para servidor inacessível, status diferente de `200`, JSON inválido, `conversationId` ausente, `metrics.promptTokens` ausente ou tipo inválido.

**Rationale**: É o formato pedido na spec, usa ferramentas já disponíveis no ambiente e não adiciona dependências ao projeto. O header em stderr mantém stdout limpo para inspeção e testes.

**Alternatives considered**:
- Script Node/TypeScript: rejeitado porque a spec pede `conversa-longa.sh` e o script deve ser simples de rodar.
- Python: rejeitado por não fazer parte do stack do projeto.
- Reutilizar `scripts/script.sh`: rejeitado porque aquele arquivo é uma coleção manual de exemplos curl, sem loop, conversa compartilhada ou validação.

---

## Decision 8 — Testes offline e determinísticos

**Decision**:

- Testes unitários de `estimateTokens` e `estimateContextBreakdown` em `src/tests/tokens.test.ts`.
- Testes de `extractPromptTokens`, `CountingCallbackHandler` e `sumUsage` em `src/tests/token-usage.test.ts`.
- Testes de integração do `/chat` em `src/tests/chat-token-metrics.test.ts`, usando estratégias fake com `usage` e `systemPrompt`, histórico e memórias controladas, além de requisições concorrentes.
- Teste do script em `src/tests/conversa-longa-script.test.ts`, com um servidor local `node:http` e `execFile("bash", ...)`.
- Atualização dos testes que comparam métricas por igualdade exata: `http-chat.test.ts`, `chat-history.test.ts`, `learning-chat.test.ts`.
- Extensão de `ScriptedChatModel` para propagar `usage_metadata` da resposta para `llmOutput.tokenUsage`, permitindo testar o caminho real do callback sem rede.
- Extensão opcional de `FakeStrategy` e `ScriptedCritic` para aceitar `usage` e `systemPrompt`.

**Rationale**: Mantém a suíte rápida, determinística e sem segredos. O teste do script valida o contrato de stdout, `n/a` e falhas sem depender de um modelo real.

**Alternatives considered**:
- Testar contra OpenRouter: rejeitado por rede, custo e segredo.
- Testar apenas manualmente o script: rejeitado pela spec (`Com testes`).
- Snapshot de saída completa: rejeitado por fragilidade a mudanças de latência e ordem.

---

## Decision 9 — Semântica de `null` e usage parcial

**Decision**: `promptTokens` é:

- `null` quando nenhuma chamada do turno reporta usage válido;
- a soma dos valores reportados quando ao menos uma chamada reporta;
- `0` quando o provedor reporta explicitamente zero.

**Rationale**: Distingue "desconhecido" de "zero tokens" e não engana o operador com uma estimativa apresentada como real. A spec exige que chamadas sem usage contribuam com `0`, mas não inventem cobertura.

**Alternatives considered**:
- Fallback para `estimateTokens`: rejeitado por misturar real e estimado.
- `0` para indisponível: rejeitado por parecer consumo real.
- Omitir o campo: rejeitado por inconsistência de contrato.

---

## Decision 10 — Limitação documentada do breakdown em estratégias compostas

**Decision**: `contextBreakdown.system` usa apenas a instrução principal da estratégia selecionada. Em `plan-and-execute`, usa `PLANNER_PROMPT`; em `reflect:*`, herda o prompt da base. Instruções de crítico, replanejador e executor não entram no breakdown.

**Rationale**: O breakdown é um retrato estático do contexto montado antes da execução. Somar todos os prompts possíveis superestimaria ramificações não executadas e confundiria a leitura. O `promptTokens` real já contabiliza todas as chamadas efetivas.

**Alternatives considered**:
- Somar todos os prompts auxiliares: rejeitado por overcounting.
- Calcular o breakdown depois da execução: rejeitado porque deixaria de representar o contexto inicial do turno.

---

## Decision 11 — Sem persistência e sem alterações colaterais

**Decision**: As métricas existem apenas na resposta `200` do chat. Não há tabela, migração, endpoint novo, log de prompt ou alteração em arena, bench, CLIs ou MCP.

**Rationale**: A spec pede instrumentação da resposta, não observabilidade persistida. Manter o escopo pequeno evita migração e mantém a mudança reversível.

**Alternatives considered**:
- Persistir métricas por turno: rejeitado por exigir schema, retenção e política de privacidade não pedidas.
- Endpoint `/metrics`: rejeitado por ampliar o contrato HTTP além do solicitado.

---

## Decision 12 — Compatibilidade aditiva do contrato do chat

**Decision**: O topo da resposta `200` continua com `answer`, `trace`, `metrics` e `conversationId`. Dentro de `metrics`, os campos antigos permanecem e dois novos são adicionados: `promptTokens` e `contextBreakdown`. Respostas de erro não ganham métricas.

**Rationale**: Clientes que ignoram campos extras continuam funcionando. Testes existentes que comparam o objeto inteiro são atualizados para o novo contrato.

**Alternatives considered**:
- Criar um envelope `usage` separado: rejeitado porque a spec pede as métricas no `/chat` e a leitura fica menos direta.
- Substituir `metrics`: rejeitado por quebra de compatibilidade.
