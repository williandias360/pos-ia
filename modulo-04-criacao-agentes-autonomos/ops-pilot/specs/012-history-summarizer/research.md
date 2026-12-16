# Research: Sumarização de Histórico (Pruning)

**Feature**: `012-history-summarizer` | **Date**: 2026-12-14

Nenhum `[NEEDS CLARIFICATION]` permaneceu; a spec fixou o gatilho ("8 mensagens saem da janela"), a semântica de mesclagem, a prioridade do resumo e o formato do evento "summarize". As decisões abaixo registram como implementar dentro dos padrões já existentes no OpsPilot.

---

## Decision 1 — Síncrono vs. assíncrono para geração do resumo

**Decision**: A sumarização é executada **sincronamente** durante o processamento do turno, **antes** da chamada ao modelo. Ela detecta overflow da janela, gera e persiste o resumo, emite o evento, e só então compõe o prompt com o resumo + janela ativa. Se a sumarização falhar, segue sem ela (FR-010).

**Rationale**: O usuário especificou "resumo entra no contexto" — o próximo turno deve *ver* o resumo assim que pelo menos 8 mensagens novas saírem da janela. Executar em background criaria uma janela temporária onde o contexto ainda está cru. A operação é limitada a mensagens deslocadas e falha sem bloquear o chat.

**Alternatives considered**:
- Async/after-turn: mais resiliente à falha do modelo, mas deixa o histórico cru no próximo turno e viola FR-007 ("incluir o resumo consolidado no prompt").
- Scheduled cron: adiciona complexidade operacional desnecessária para um feature que opera por demanda de conversa.

---

## Decision 2 — Detecção por watermark de sequência persistido

**Decision**: Não há coluna explícita na tabela `conversations`. Em vez disso, a existência de uma linha em `conversation_summaries` para um `conversationId` serve como marcador de "último ponto de sumarização". Durante `runChat`:
1. Conta as mensagens e define `displacedThrough = totalMessages - HISTORY_WINDOW`.
2. Lê o resumo anterior e seu `throughSequence` (watermark da última mensagem resumida).
3. Só executa quando `displacedThrough - throughSequence >= 8`.
4. Resume todas as mensagens não resumidas até `displacedThrough`, atualizando o watermark somente após persistência bem-sucedida.

O campo `createdAt` não é usado como watermark; timestamps não contam mensagens de forma confiável. `throughSequence` permite detectar quantas mensagens novas saíram da janela e evita recalcular a cada request.

**Rationale**: Mantém o state minimalista — uma linha extra em `conversation_summaries` já indica "já resumimos este ponto". Nenhuma contagem adicional nem flag booleana necessária. O store já tem `sequence`, que pode ser usado como referência de quantas mensagens foram appendadas.

**Alternatives considered**:
- Coluna `messagesSinceLastSummary` em `conversations`: rejeitado pela constituição (nunca modificar linhas da tabela existente — Assumption da spec).
- Contador em memória entre requests: rejeitado porque o servidor pode reiniciar; estado deve ser persistente.

---

## Decision 3 — Gerador de resumo: LLM interno, prompt determinístico

**Decision**: Usar o mesmo LLM que alimenta o chat, injetado no serviço, com o `SUMMARIZER_PROMPT` fornecido pelo usuário. O prompt pede até 150 tokens em tópicos telegráficos e preserva decisões, fatos (nomes, datas, prazos e preferências), incidentes abertos/resolvidos e pendências; descarta cumprimentos/conversa social e incorpora o resumo anterior. O modelo é chamado uma vez por lote.

Prompt mínimo:

```
Comprima o trecho de conversa a seguir em no máximo 150 tokens, preservando obrigatoriamente: decisões tomadas, fatos estabelecidos (nomes, datas, prazos, preferências), incidentes abertos/resolvidos e pendências abertas. Descarte cumprimentos e conversa social. Se houver resumo anterior, incorpore-o ao resumo atual. Responda só com o resumo em tópicos telegráficos.
```

Os argumentos de `createAgentRegistry` já trazem o LLM e tools necessárias (embora as tools não sejam usadas na sumarização). O modelo recebe apenas as mensagens a condensar, sem instruções internas do sistema.

**Rationale**: Já temos o LLM acessível via registry; reutilizar evita dependência de outro provedor de API. O prompt é puro e determinístico (mesmas entradas → mesma saída), consistente com FR-011. Nenhum tool call necessário — somente geração textual.

**Alternatives consideradas**:
- Resumo baseado em regras (extração heurística): rejeitado por produzir resultados inconsistentes e perder nuances (decisões implícitas, pendências relacionais).
- Modelo dedicado de embedding: rejeitado por ser mais lento e não gerar texto condenseado natural.

---

## Decision 4 — Mesclagem com resumo prévio em uma passagem

**Decision**: Fazer uma chamada para cada lote de mensagens deslocadas. O prompt inclui o resumo anterior, se houver, e o lote novo; a resposta substitui o conteúdo anterior já mesclado e fica limitada a aproximadamente 150 tokens (`chars/4` como verificação aproximada). O watermark avança até a última mensagem deslocada incluída.

**Rationale**: Segue diretamente o prompt do usuário e reduz chamadas, latência e custo. O modelo recebe o texto anterior e o lote como contexto separado, condensando-os em tópicos telegráficos.

**Alternatives consideradas**:
- Duas passadas (resumo do lote e depois merge): rejeitada por duplicar chamadas sem benefício necessário para o lote.

---

## Decision 5 — Tabela `conversation_summaries` com chave composta `conversationId`

**Decision**: Nova tabela SQLite `conversation_summaries`:

```sql
CREATE TABLE IF NOT EXISTS conversation_summaries (
  conversationId TEXT PRIMARY KEY,
  text TEXT NOT NULL CHECK(length(text) <= 2000),
  createdAt TEXT NOT NULL,
  tokenEstimate INTEGER NOT NULL CHECK(tokenEstimate >= 0),
  throughSequence INTEGER NOT NULL CHECK(throughSequence >= 0)
);
```

- `conversationId` é chave primária: um único resumo por conversa.
- Novo resumo mesclado atualiza a linha da conversa e seu watermark de sequência.
- Nunca modifica linhas da tabela `conversations` (constituição, Assumption da spec).
- `tokenEstimate` usa `ceil(chars/4)` igual ao módulo de tokens da feature anterior.

**Rationale**: Chave simples, acesso O(1) por conversação, nenhuma migração complexa. `text <= 2000` é safeguard contra geração mal comportada (muito além de 150 tokens). CREATE TABLE IF EXISTS é idempotente conforme constituição.

**Alternatives consideradas**:
- JSON array dentro de `conversations.summary`: rejeitado por violar Assumption ("nunca modificar rows da conversations") e dificultar queries independentes.

---

## Decision 6 — Injeção do resumo no prompt via `composePrompt`

**Decision**: Estender `composePrompt` em `src/agents/history.ts` para receber opcionalmente `summary?: string`. Quando presente, pré-pende antes das mensagens ativas:

```
[Resumo da conversa anterior]
<texto do resumo>

[Histórico recente da conversa]
Usuário: ...
Assistente: ...

[Pedido atual]
...
```

O `chat-service` calcula o resumo antes de chamar `composePrompt`, passando-o como argumento. Se a sumarização falhou, passa `undefined` e o comportamento é idêntico ao atual.

**Rationale**: Centraliza a composição no mesmo lugar de sempre, mantém `composePrompt` puro, e evita espalhar lógica de prefixo de contexto por toda a stack. O resumo nunca contém raw content, apenas condensation textual.

**Alternatives consideradas**:
- Adicionar bloco manualmente em `runChat`: rejeitado por duplicar a responsabilidade de composição; `composePrompt` já centraliza isso.

---

## Decision 7 — Evento "summarize": JSON Lines + callback fake

**Decision**: Criar `SummarizeEvent` em `src/types/summarize-events.ts` e emitir uma linha JSON no stdout após persistir com sucesso. O serviço aceita `onEmit?: (event: SummarizeEvent) => void` para testes fake e consumidores internos. O payload contém apenas metadados; não cria tabela de eventos neste escopo.

**Rationale**: Mantém o evento simples e observável por consumidores de stdout, e permite verificação determinística via callback sem adicionar persistência, retenção ou DDL além da tabela de resumo.

**Alternatives consideradas**:
- Tabela obrigatória `event_log`: rejeitada por adicionar armazenamento e retenção não especificados.
- Apenas `console.log`: rejeitado porque stdout JSON Lines tem formato consumível e determinístico.

---

## Decision 8 — Tratamento de edge cases: mensagens curtas, single-author, falha

**Decision**:
- Mensagens curtas (< 10 chars): o prompt orienta preservar fatos e decisões mesmo em conversas concisas.
- Single-author (apenas perguntas): não há tratamento especial no prompt — ele descreve naturalmente o padrão.
- Falha de modelo: captura no serviço; o chat segue com o resumo anterior e a janela ativa. Um watermark de tentativa em memória evita retry em toda requisição; uma nova tentativa só ocorre após mais oito mensagens saírem da janela.

**Rationale**: Consistente com FR-010 ("fallback safe"). O resumo é um *benefício*, não um bloqueio. Se falha, o turno continua com o resumo anterior, se existir, e com as mensagens ativas.

**Alternatives consideradas**:
- Retry automático de sumarização: rejeitado por risco de loop infinito e latência aumentada; melhor alertar e continuar.

---

## Decision 9 — Número da janela: 8 vs. 12 existente

**Decision**: Ajustar `HISTORY_WINDOW` de 12 para **8** em `src/store/conversation-store.ts` e atualizar os testes que assumiam 12 mensagens.

**Rationale**: A spec define explicitamente 8 mensagens na janela ativa; manter 12 quebraria o contrato. O primeiro resumo ocorre quando pelo menos 8 mensagens saíram da janela, normalmente após 16 mensagens já persistidas.

**Alternatives consideradas**:
- Constante separada `SUMMARIZATION_THRESHOLD = 8`: rejeitado porque duplica a lógica de window e desalinha "mensagens recentes" exibidas vs. threshold de sumarização; o operador espera que a mesma janela seja usada para exibição e pruning.

---

## Decision 10 — Testes fake e determinísticos

**Decision**:
- Testes unitários do gerador de resumo com `ScriptedChatModel` fake e respostas determinísticas, sem rede.
- Teste de integração usando `FakeConversationStore` com seed de 20+ mensagens, invocando `runChat` múltiplas vezes e verificando:
  - Linha em `conversation_summaries` criada quando pelo menos 8 mensagens foram deslocadas
  - Texto do resumo nos argumentos de `composePrompt`
  - Conteúdo do resumo preservando fatos/pendências
  - Não há nova sumarização até mais 8 mensagens saírem da janela
  - Evento emitido com payload correto
- Script testable similar ao da feature anterior: servidor fake em porta efêmera.

**Rationale**: Seguindo a convenção do projeto e a Spec (com teste fake). Nenhum teste acessa rede externa, modelo real ou `.env`.

**Alternatives consideradas**:
- Testar contra OpenRouter: rejeitado por rede, custo e segredo.
