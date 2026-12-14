# Feature Specification: Memória Semântica por Usuário

**Feature Branch**: `008-semantic-memory`

**Created**: 2026-12-09

**Status**: Draft

**Input**: User description: "Memória semântica: MemoryStore por userId - remember (dedup > 0.92), recall top-3 por produto escalar (min 0.3), forget; tabela memories, embedding all-MiniLM-L6-v2 local em BLOB; /chat ganha userId e injeta o recall no prompt; teste: recall acha fato sem palavra em comum. @huggingface/transformers com pooling: mean + normalize: true e lazy singleton src/memory/embeddings.ts e src/memory/memory-store.ts. As colunas de memories (id, user_id, fact, embedding, created_at)"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Lembrar fatos relevantes no chat (Priority: P1)

Como operador do plantão, quero que o copiloto considere fatos que já contei sobre mim ou sobre o ambiente, para receber respostas contextualizadas sem repetir essas informações a cada mensagem.

**Why this priority**: É o valor central da entrega: usar memória semântica para trazer fatos relevantes mesmo quando a mensagem atual não repete as mesmas palavras. Sem isso, a memória existe mas não melhora nenhuma resposta.

**Independent Test**: Com um provedor de embeddings determinístico e uma estratégia fake, registrar um fato para um usuário, enviar ao chat uma mensagem que não compartilha palavras com o fato e verificar que o prompt recebido pela estratégia contém o fato recuperado.

**Acceptance Scenarios**:

1. **Given** um usuário com fatos armazenados e uma mensagem semanticamente relacionada, **When** o cliente envia `POST /chat` com o `userId`, **Then** até 3 fatos com similaridade mínima de 0,3 são injetados no prompt antes do pedido atual.
2. **Given** uma mensagem que não compartilha nenhuma palavra com o fato armazenado, **When** o cliente envia `POST /chat` com o `userId`, **Then** o fato relevante ainda é recuperado e injetado no prompt.
3. **Given** uma requisição sem `userId`, **When** o cliente envia `POST /chat`, **Then** nenhuma memória é consultada e o prompt permanece igual ao comportamento atual.
4. **Given** um usuário sem memórias, **When** o cliente envia `POST /chat` com o `userId`, **Then** o prompt não recebe bloco de memórias e a resposta é bem-sucedida.
5. **Given** uma conversa com histórico e um usuário com memórias, **When** uma nova mensagem é executada, **Then** o prompt contém o histórico da conversa, depois o bloco de memórias e por fim o pedido atual.

---

### User Story 2 - Registrar fatos com deduplicação (Priority: P2)

Como desenvolvedor do agente, quero registrar fatos por usuário e evitar duplicatas semanticamente equivalentes, para manter a memória enxuta e evitar que o mesmo fato seja reinjetado várias vezes no prompt.

**Why this priority**: A qualidade do recall depende de uma base limpa. Duplicatas consomem as três vagas do recall e degradam o contexto.

**Independent Test**: Com um provedor de embeddings determinístico e um store em `":memory:"`, registrar o mesmo fato duas vezes e um fato semanticamente distinto, verificando que apenas duas linhas existem e que o segundo registro idêntico não cria nova linha.

**Acceptance Scenarios**:

1. **Given** um fato novo para um usuário, **When** `remember` é chamado, **Then** o fato é armazenado com identificador, usuário, texto, embedding e instante de criação, e o resultado indica que foi criado.
2. **Given** um fato já armazenado para o mesmo usuário, **When** `remember` recebe um texto com similaridade estritamente maior que 0,92, **Then** nenhuma nova linha é criada e o fato existente é devolvido.
3. **Given** um texto com similaridade exatamente igual a 0,92, **When** `remember` é chamado, **Then** o fato é considerado novo e armazenado.
4. **Given** dois usuários diferentes, **When** cada um registra o mesmo fato, **Then** cada usuário possui sua própria linha e nenhum deles deduplica contra o outro.
5. **Given** dois registros concorrentes do mesmo fato para o mesmo usuário, **When** ambos terminam, **Then** apenas uma linha existe para aquele fato.

---

### User Story 3 - Esquecer e isolar memórias (Priority: P3)

Como operador, quero esquecer um fato específico e ter garantia de que memórias de um usuário nunca aparecem para outro, para manter controle e privacidade sobre o que o copiloto lembra.

**Why this priority**: Memória sem controle de remoção e sem isolamento não é confiável nem segura; porém, é menos crítica que recuperar e registrar fatos.

**Independent Test**: Registrar fatos para dois usuários, esquecer um fato do primeiro e verificar que ele deixa de ser recuperado, que o outro fato permanece e que o segundo usuário continua com todas as suas memórias.

**Acceptance Scenarios**:

1. **Given** um fato existente de um usuário, **When** `forget` é chamado com o identificador do fato, **Then** o fato é removido e a operação indica sucesso.
2. **Given** um identificador inexistente, **When** `forget` é chamado, **Then** nada é removido e a operação indica que não havia o que esquecer.
3. **Given** um fato pertencente a outro usuário, **When** `forget` é chamado com o usuário errado, **Then** o fato não é removido.
4. **Given** dois usuários com fatos parecidos, **When** um deles consulta o recall, **Then** apenas os próprios fatos são retornados.
5. **Given** o processo reiniciado, **When** o mesmo usuário consulta novamente, **Then** os fatos e seus embeddings continuam disponíveis.

---

### Edge Cases

- Requisição sem `userId`: nenhum acesso ao store de memórias e nenhum bloco de memória no prompt.
- `userId` vazio ou apenas com espaços: rejeitado com `400` e problema de validação no campo `userId`.
- Usuário sem memórias: recall devolve lista vazia sem carregar o modelo de embeddings, e o prompt não muda.
- Menos de 3 fatos acima do mínimo: recall devolve apenas os que atendem, sem preencher vagas com fatos abaixo de 0,3.
- Nenhum fato acima de 0,3: nenhum fato é injetado.
- Fato vazio ou apenas com espaços: rejeitado pelo store e nunca persistido.
- Fato duplicado com similaridade estritamente maior que 0,92: não cria nova linha; devolve o fato existente mais similar.
- Fato com similaridade exatamente 0,92: é tratado como novo, pois a deduplicação exige valor estritamente maior.
- Dois usuários com fatos semanticamente idênticos: cada um mantém sua própria memória, sem deduplicação cruzada.
- `forget` com fato de outro usuário ou identificador inexistente: retorna falso e não altera dados.
- Query de recall vazia ou apenas com espaços: rejeitada antes de gerar embedding.
- Falha ao carregar o modelo de embeddings: inicialização falha de forma tipada, a falha não é memorizada para sempre e uma nova tentativa pode ter sucesso.
- Falha de recall durante o chat com `userId`: a requisição termina com erro de servidor sem detalhes internos, a estratégia não é executada e nenhum turno é gravado.
- Banco existente sem a tabela `memories`: a inicialização cria a tabela de forma idempotente, sem apagar serviços, alertas, incidentes ou conversas.
- Linha de memória com embedding corrompido ou com dimensão diferente de 384: a leitura falha como erro de integridade, em vez de ignorar silenciosamente o fato.
- Conversa com histórico, memórias e reflexão ativada: o recall é injetado uma única vez e as tentativas de reflexão reutilizam o mesmo prompt.
- Mesmo fato registrado duas vezes em paralelo: a verificação de duplicidade e a inserção são atômicas, resultando em uma única linha.
- Memórias não são limitadas por conversa: o mesmo usuário recupera seus fatos em qualquer conversa, nova ou existente.

## Requirements *(mandatory)*

### Functional Requirements

**Store de memórias**

- **FR-001**: O sistema MUST expor um `MemoryStore` com as operações `remember`, `recall` e `forget`.
- **FR-002**: `remember` MUST receber um `userId` e um fato textual, remover espaços nas extremidades e rejeitar fato ou usuário vazio.
- **FR-003**: `remember` MUST gerar o embedding do fato por meio de um provedor de embeddings injetável.
- **FR-004**: `remember` MUST comparar o novo fato com todos os fatos existentes do mesmo usuário usando similaridade por produto escalar sobre vetores normalizados.
- **FR-005**: Quando a maior similaridade com um fato existente do mesmo usuário for estritamente maior que 0,92, `remember` MUST NOT inserir nova linha e MUST devolver o fato existente mais similar.
- **FR-006**: Quando a maior similaridade for menor ou igual a 0,92, `remember` MUST inserir o fato como uma nova memória.
- **FR-007**: A deduplicação MUST ser restrita ao mesmo `userId`; fatos de outros usuários nunca participam da comparação.
- **FR-008**: `remember` MUST persistir identificador único, usuário, texto do fato, embedding e instante de criação.
- **FR-009**: A verificação de duplicidade e a inserção de `remember` MUST ser atômicas, de modo que registros concorrentes do mesmo fato resultem em uma única linha.
- **FR-010**: `recall` MUST receber um `userId` e uma consulta textual não vazia, gerar o embedding da consulta e comparar com os fatos do usuário por produto escalar.
- **FR-011**: `recall` MUST retornar no máximo os 3 fatos com similaridade maior ou igual a 0,3, ordenados da maior para a menor similaridade.
- **FR-012**: `recall` MUST NOT retornar fatos de outro usuário nem preencher o limite de 3 com fatos abaixo do mínimo.
- **FR-013**: Quando o usuário não tiver memórias, `recall` MUST retornar lista vazia sem gerar embedding.
- **FR-014**: `recall` MUST usar ordenação determinística: similaridade decrescente e, em empate, instante de criação e identificador crescentes.
- **FR-015**: `forget` MUST remover uma memória pelo identificador, restrita ao `userId` informado, e retornar verdadeiro somente quando uma linha foi removida.
- **FR-016**: `forget` MUST NOT remover memória de outro usuário nem falhar quando o identificador não existir.
- **FR-017**: As funções de similaridade, ordenação e deduplicação MUST ser puras, sem IO e sem mutação das entradas.

**Persistência e embeddings**

- **FR-018**: O sistema MUST persistir memórias em SQLite via `node:sqlite` (`DatabaseSync`), usando o mesmo banco e o mesmo resolvedor de caminho do `SqliteOpsStore` (`OPSPILOT_DB`, default `./data/opspilot.db`, `":memory:"` aceito).
- **FR-019**: A tabela `memories` MUST conter exatamente as colunas `id`, `user_id`, `fact`, `embedding` e `created_at`.
- **FR-020**: O sistema MUST criar a tabela `memories` de forma idempotente na inicialização, preservando dados operacionais e conversas existentes.
- **FR-021**: O embedding MUST ser armazenado como BLOB de 384 números de ponto flutuante de 32 bits e MUST ser lido de volta com a mesma dimensão e valores utilizáveis para similaridade.
- **FR-022**: O sistema MUST impor `CHECK` de conteúdo não vazio para `user_id` e `fact`, e toda query MUST usar prepared statements, sem SQL montado por concatenação de valores.
- **FR-023**: O sistema MUST usar o modelo local `all-MiniLM-L6-v2` com pooling por média e normalização, carregado por um singleton lazy a partir de `src/memory/embeddings.ts`.
- **FR-024**: O modelo MUST ser carregado no máximo uma vez por processo, somente na primeira operação que realmente precise de embedding, e uma falha de inicialização MUST NOT impedir uma nova tentativa posterior.
- **FR-025**: O provedor de embeddings MUST ser injetável, e os testes MUST usar um provedor fake determinístico, sem download de modelo, sem rede e sem dependência de variáveis de modelo.
- **FR-026**: As memórias MUST permanecer disponíveis após reiniciar o processo, com embeddings persistidos e reutilizáveis.

**Integração com o chat**

- **FR-027**: O endpoint `POST /chat` MUST aceitar `userId` opcional, textual, com espaços removidos nas extremidades, e rejeitar valor vazio com `400` e problema de validação no campo `userId`.
- **FR-028**: Quando `userId` for omitido, o sistema MUST NOT consultar memórias e MUST manter o prompt e a resposta exatamente como no comportamento atual.
- **FR-029**: Quando `userId` for informado, o sistema MUST executar o recall usando a mensagem atual como consulta antes de executar a estratégia.
- **FR-030**: Os fatos recuperados MUST ser compostos em um bloco de memórias posicionado após o histórico da conversa e antes do pedido atual; sem fatos, o bloco MUST ser omitido e o prompt MUST permanecer equivalente ao atual.
- **FR-031**: A composição de histórico, memórias e pedido atual MUST ser uma função pura, sem mutação das entradas, e MUST preservar a ordem dos fatos retornados pelo recall.
- **FR-032**: O recall MUST ser injetado uma única vez por turno, inclusive quando a reflexão estiver ativada.
- **FR-033**: Quando o recall falhar durante o chat, o sistema MUST responder erro de servidor sem expor detalhes internos, sem executar a estratégia e sem gravar turno na conversa.
- **FR-034**: A resposta `200` do chat MUST manter o contrato atual com `answer`, `trace`, `metrics` e `conversationId`, sem alterar a contagem existente de histórico.
- **FR-035**: O runtime MUST injetar o `MemoryStore` na composição do chat, sem singleton global de banco, e os testes MUST usar `":memory:"` ou um store fake quando o foco não for persistência.

**Qualidade**

- **FR-036**: O sistema MUST incluir teste automatizado em que o recall encontra um fato semanticamente relacionado sem compartilhar palavras com a consulta.
- **FR-037**: O sistema MUST incluir testes com `":memory:"` cobrindo criação, deduplicação, recall com limite e mínimo, isolamento entre usuários, esquecimento e persistência em arquivo.
- **FR-038**: O sistema MUST incluir testes de integração do `POST /chat` com estratégia e embeddings fake, cobrindo injeção de memórias, ausência de `userId`, `userId` inválido, composição com histórico e falha de recall.
- **FR-039**: O sistema MUST manter `npm run typecheck` e `npm test` verdes.
- **FR-040**: O sistema MUST NOT gravar segredos nas memórias, nos logs ou nas mensagens de erro.

### Key Entities *(include if feature involves data)*

- **Memory**: fato lembrado sobre um usuário; identificador único, `userId`, texto do fato, embedding numérico e instante de criação.
- **MemoryStore**: contrato de memória semântica por usuário; `remember`, `recall` e `forget`, com deduplicação em 0,92, recall top-3 e similaridade mínima de 0,3.
- **EmbeddingProvider**: provedor de vetores normalizados de 384 dimensões para um texto; implementação local com `all-MiniLM-L6-v2` e possibilidade de implementação fake em testes.
- **RecallMatch**: par formado por uma memória e sua similaridade com a consulta, usado para ordenar e limitar os resultados.
- **ChatRequest**: pedido de chat; passa a aceitar `userId` opcional além de `message`, `conversationId`, `strategy` e `reflect`.
- **MemoryComposition**: resultado puro da combinação de histórico, memórias recuperadas e pedido atual, pronto para a estratégia.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% das consultas de recall retornam no máximo 3 fatos, todos com similaridade maior ou igual a 0,3.
- **SC-002**: Em 100% dos casos de teste semântico, um fato relevante é recuperado mesmo quando consulta e fato não compartilham nenhuma palavra.
- **SC-003**: 100% dos fatos com similaridade estritamente maior que 0,92 em relação a um fato existente do mesmo usuário não geram nova linha; fatos com similaridade menor ou igual a 0,92 geram.
- **SC-004**: Nenhuma memória de um usuário é retornada para outro em 100% dos testes de isolamento.
- **SC-005**: 100% das operações de esquecimento removem apenas a memória alvo do usuário informado e informam corretamente se houve remoção.
- **SC-006**: Em 100% das requisições com `userId` e fatos relevantes, o prompt contém o bloco de memórias; em requisições sem `userId`, o prompt não contém memórias.
- **SC-007**: Memórias e embeddings permanecem recuperáveis após reiniciar o processo, com a mesma similaridade e ordenação.
- **SC-008**: 100% dos testes de memória executam sem baixar modelo e sem acesso à rede.
- **SC-009**: O contrato de sucesso do chat permanece com os mesmos campos e nenhuma resposta existente sem `userId` muda de comportamento.
- **SC-010**: `npm run typecheck` e `npm test` passam integralmente.

## Assumptions

- Nesta iteração, o `/chat` apenas recupera e injeta memórias; não extrai nem grava fatos automaticamente. `remember` e `forget` são operações do store usadas por chamadores, testes e ferramentas futuras.
- `userId` é opcional no chat para preservar compatibilidade; quando ausente, a memória é ignorada.
- Não há autenticação nem tabela de usuários: qualquer `userId` textual não vazio, com até 200 caracteres, é aceito, e o isolamento depende do valor informado pelo chamador.
- A similaridade usada na deduplicação e no recall é o produto escalar de vetores normalizados, equivalente à similaridade de cosseno.
- O limiar de deduplicação é estritamente maior que 0,92; o valor exato de 0,92 conta como fato novo.
- O recall usa no máximo 3 fatos e similaridade mínima inclusiva de 0,3; ambos são fixos nesta iteração, sem configuração por requisição.
- O modelo de embeddings é fixo em `all-MiniLM-L6-v2` com 384 dimensões, pooling por média e normalização; não há seleção por ambiente.
- O embedding é persistido como BLOB de `Float32Array` em ordem de bytes little-endian.
- A primeira execução do modelo em um ambiente novo pode baixar os pesos; os testes nunca exercitam esse caminho e usam provedor fake.
- Falha de recall com `userId` aborta a requisição com erro de servidor; não há degradação silenciosa para uma resposta sem memórias.
- O bloco de memórias é posicionado após o histórico da conversa e antes do pedido atual, com os fatos em texto puro, sem escores.
- Memórias são globais por usuário, não por conversa: o mesmo fato pode ser recuperado em qualquer conversa daquele usuário.
- Não há endpoints HTTP para `remember` ou `forget` nesta iteração.
- Nenhuma métrica nova é adicionada ao chat; a injeção de memórias é observável pelo prompt e pelos testes de integração.
- O banco e o caminho resolvido por `OPSPILOT_DB` são compartilhados com operações e conversas; `":memory:"` é o modo obrigatório da suíte.
- Testes de integração usam estratégia e embeddings fake determinísticos, sem rede e sem variáveis de modelo.
