# Research: Memória Semântica por Usuário

**Feature**: `008-semantic-memory` | **Date**: 2026-12-09

Este documento resolve as decisões técnicas necessárias para implementar a spec sem `NEEDS CLARIFICATION`.

## D-001 — Modelo de embeddings

- **Decision**: usar `all-MiniLM-L6-v2` na versão ONNX `onnx-community/all-MiniLM-L6-v2-ONNX`, com 384 dimensões, pooling por média e normalização.
- **Rationale**: é o modelo citado na spec e o exemplo oficial atual da documentação do Transformers.js para `feature-extraction` com `{ pooling: "mean", normalize: true }`. Vetores normalizados permitem usar produto escalar como similaridade de cosseno, exatamente como pedido.
- **Alternatives considered**: `Xenova/all-MiniLM-L6-v2` (funciona, mas a documentação atual aponta para `onnx-community`); modelos maiores (mais lentos e sem ganho claro para fatos curtos); API remota de embeddings (quebra o requisito local e exige segredo).

## D-002 — Biblioteca e versão

- **Decision**: adicionar `@huggingface/transformers` `^4.3.2` às dependências e importar dinamicamente apenas no primeiro uso.
- **Rationale**: é a biblioteca pedida pelo usuário, é ESM (compatível com o projeto), inclui tipos TypeScript e roda em Node 24. A versão 4.3.2 é a `latest` no registro npm na data desta pesquisa. O import dinâmico evita carregar ONNX Runtime em testes e processos que nunca usam memória.
- **Alternatives considered**: `@xenova/transformers` (nome antigo); biblioteca Python sidecar (quebra o runtime Node único); `onnxruntime-node` direto (exigiria tokenização e pós-processamento manuais).

## D-003 — Lazy singleton e testabilidade

- **Decision**: `getLocalEmbeddingProvider()` devolve um provider singleton cujo `embed` faz o primeiro carregamento sob demanda. O pipeline fica em uma promise em cache; se o carregamento falhar, a promise é descartada para permitir nova tentativa. A criação recebe um loader injetável (`createLazyEmbeddingProvider(loader)`) para testes.
- **Rationale**: cumpre o singleton lazy pedido, evita carregar o modelo em testes e permite verificar carregamento único, normalização e reset sem rede. O import dinâmico dentro do loader mantém o pacote fora do grafo de módulos até o primeiro uso real.
- **Alternatives considered**: instância no module scope (carrega cedo demais); singleton global de banco (proibido pela constituição); cachear falhas para sempre (impede recuperação de erro transitório).

## D-004 — Formato do embedding em BLOB

- **Decision**: serializar `Float32Array(384)` em little-endian, 1536 bytes, e persistir como BLOB. Na leitura, validar comprimento exato e valores finitos antes de converter de volta.
- **Rationale**: representação compacta, determinística e suficiente para produto escalar; evita JSON verboso e perda de precisão. O `CHECK (length(embedding) = 1536)` no SQLite protege a integridade na fronteira do banco.
- **Alternatives considered**: JSON de números (maior, mais lento); BLOB de `Float64` (desperdício sem ganho); quantização binária (mudaria o limiar e a precisão exigidos).

## D-005 — Similaridade, deduplicação e recall

- **Decision**: funções puras em `src/memory/vector.ts`: `dotProduct`, `findMostSimilar`, `rankMemories` e `serializeEmbedding`/`deserializeEmbedding`. Dedup usa similaridade `> 0.92` estrita; recall filtra `>= 0.3`, ordena por score decrescente e desempata por `createdAt` e `id` crescentes, limitando a 3.
- **Rationale**: os limiares e a ordem vêm da spec; vetores normalizados tornam produto escalar equivalente a cosseno; a ordenação determinística evita respostas instáveis. Manter a matemática pura cumpre o princípio 8 da constituição.
- **Alternatives considered**: similaridade de cosseno com norma recalculada (desnecessária e mais lenta para vetores já normalizados); dedup por igualdade textual (não pega paráfrases); ordenação apenas por score (empates instáveis).

## D-006 — Deduplicação atômica

- **Decision**: gerar o embedding antes da transação; depois `BEGIN IMMEDIATE`, carregar os embeddings do usuário, decidir duplicidade, inserir ou devolver o existente, e `COMMIT`/`ROLLBACK`.
- **Rationale**: a geração é assíncrona e não deve segurar a transação; a comparação e a inserção precisam ser serializadas para que dois `remember` concorrentes do mesmo fato resultem em uma linha. `BEGIN IMMEDIATE` evita corrida de escrita.
- **Alternatives considered**: checar e inserir sem transação (duplica sob concorrência); segurar a transação durante o embedding (bloqueia o banco por tempo imprevisível); `UNIQUE(fact)` (não captura paráfrases).

## D-007 — Recall com curto-circuito

- **Decision**: antes de gerar o embedding da consulta, `recall` verifica se o usuário possui ao menos uma memória; se não, devolve `[]` sem tocar no modelo.
- **Rationale**: evita carregar o modelo para usuários novos e mantém o chat funcional mesmo quando o modelo ainda não está disponível. Também reduz latência no caminho mais comum de primeira conversa.
- **Alternatives considered**: sempre gerar embedding e comparar com lista vazia (custo e falha desnecessários); carregar o modelo na inicialização do servidor (quebra lazy singleton e atrasa o boot).

## D-008 — Esquecimento

- **Decision**: `forget(userId, memoryId): Promise<boolean>` executa `DELETE FROM memories WHERE id = ? AND user_id = ?` com prepared statement e retorna `changes > 0`.
- **Rationale**: cobre remoção individual pedida na spec, respeita o isolamento por usuário e não trata ausência como erro de domínio.
- **Alternatives considered**: `forget(userId)` apagando tudo (perda acidental e escopo maior); lançar `NotFound` para id inexistente (operações idempotentes são mais simples).

## D-009 — Contrato e arquivos do módulo

- **Decision**: `src/memory/memory-store.ts` contém tipos, interface e constantes; `sqlite-memory-store.ts` contém a implementação; `embeddings.ts` o provider; `vector.ts` a matemática pura; `errors.ts` os erros; `runtime.ts` a fábrica de runtime.
- **Rationale**: segue o padrão já existente de `ConversationStore`/`SqliteConversationStore`, separa IO de domínio puro e mantém o arquivo `memory-store.ts` citado pelo usuário como o contrato do store.
- **Alternatives considered**: tudo em um arquivo (mistura IO e matemática, dificulta testes); colocar o store em `src/store/` (o usuário pediu `src/memory/`); usar o mesmo `OpsStore` (violaria a separação de responsabilidades).

## D-010 — Integração com o chat

- **Decision**: `chatRequestSchema` ganha `userId` opcional (trim, 1..200). `runChat` recebe `memoryStore`; com `userId`, chama `recall` antes de selecionar a estratégia, compõe o prompt e executa. Sem `userId`, não acessa memória. Resposta `200` permanece com `answer`, `trace`, `metrics` e `conversationId`.
- **Rationale**: preserva compatibilidade com clientes existentes e o contrato da feature 007; recall antes da execução garante que falha de memória não gasta chamada de modelo. Não adicionar métrica evita mudança de contrato não pedida.
- **Alternatives considered**: `userId` obrigatório (quebra clientes e testes existentes); adicionar `memoryHits` às métricas (escopo não pedido); recall dentro de cada estratégia (acopla raciocínio à memória e duplica na reflexão).

## D-011 — Composição do prompt

- **Decision**: `composePrompt({ history, memories, objective })` puro em `src/agents/history.ts`, com ordem `[Histórico recente da conversa]`, `[Memórias relevantes do usuário]` (bullets) e `[Pedido atual]`, omitindo blocos vazios. `composeHistory` delega para ele.
- **Rationale**: mantém a composição em um único ponto puro, preserva os testes e o comportamento atual quando não há memória, e garante que histórico e memória não se dupliquem.
- **Alternatives considered**: concatenar strings no serviço (perde pureza e testabilidade); colocar memória antes do histórico (não há ganho e mudaria o formato atual); injetar memória dentro do bloco de histórico (mistura conceitos).

## D-012 — Falha de memória

- **Decision**: erros de embedding, integridade ou persistência sobem para o controller e resultam em `500 INTERNAL_ERROR` sem detalhes; a estratégia não executa e nenhum turno é gravado.
- **Rationale**: evita respostas silenciosamente sem memória quando o usuário pediu memória e mantém o padrão de erro seguro já usado no chat. A ordem `recall` antes da estratégia e do append garante ausência de efeitos parciais.
- **Alternatives considered**: degradar para resposta sem memória (silencioso e enganoso); `503` dedicado (mais superfície de contrato sem pedido); tentar novamente automaticamente (latência imprevisível).

## D-013 — Estratégia de testes

- **Decision**: `startTestServer`/`createApp` recebem `FakeMemoryStore`; o store SQLite é testado em `":memory:"` com um `EmbeddingProvider` fake determinístico; a matemática é testada pura; o lazy singleton é testado com loader fake. O caso "sem palavra em comum" é coberto no store (vetores fake com alta similaridade para textos sem tokens compartilhados) e no chat (fato injetado no prompt).
- **Rationale**: cumpre a spec sem rede nem download de modelo, mantém os testes rápidos e determinísticos e prova o comportamento semântico no nível certo.
- **Alternatives considered**: usar o modelo real nos testes (lento, não determinístico e dependente de rede); mockar apenas o store no teste semântico (não provaria recall); usar `:memory:` com o modelo real (mesmo problema).

## D-014 — Cache e versionamento

- **Decision**: usar o cache local default do Transformers.js (`.cache/`) e adicionar `.cache/` ao `.gitignore`; nenhum peso de modelo é versionado.
- **Rationale**: cumpre o requisito local e evita artefatos grandes/instáveis no repositório. Em runtime a primeira execução pode baixar os pesos; em CI/testes o caminho nunca é exercitado.
- **Alternatives considered**: commitar o modelo (inviável em tamanho e licença); cache global do usuário (menos previsível no projeto); variável de ambiente obrigatória (mais configuração sem necessidade).

## D-015 — Escala e busca vetorial

- **Decision**: carregar todas as memórias do usuário e comparar em JS; índice SQLite em `(user_id, created_at)`; sem `sqlite-vec` nesta iteração.
- **Rationale**: o volume por usuário é assumido pequeno (centenas de fatos) e o produto escalar em 384 dimensões é barato. Evita dependência nativa extra e mantém o store simples e testável.
- **Alternatives considered**: extensão vetorial SQLite (complexidade e portabilidade); ANN em memória (overkill); paginação (não pedida e prejudicaria o top-3 global).

## D-016 — `userId` e privacidade

- **Decision**: `userId` é opcional e livre (texto não vazio, até 200 caracteres), sem autenticação nem tabela de usuários; o isolamento é garantido por `WHERE user_id = ?` em todas as operações.
- **Rationale**: preserva compatibilidade e deixa autenticação fora do escopo declarado. O limite evita entradas abusivas na fronteira.
- **Alternatives considered**: exigir usuário cadastrado (fora de escopo); derivar de header de autenticação (não existe auth); normalizar case (não especificado e pode quebrar IDs sensíveis).
