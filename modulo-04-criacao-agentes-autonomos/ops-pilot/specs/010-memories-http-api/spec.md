# Feature Specification: API HTTP de Memórias

**Feature Branch**: `010-memories-http-api`

**Created**: 2026-12-11

**Status**: Draft

**Input**: User description: "API HTTP de gerenciamento manual de memórias: criar, listar e esquecer memórias por userId (POST/GET/DELETE /memories), complementando o aprendizado automático da feature 009."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Criar uma memória manualmente (Priority: P1)

Um cliente autorizado informa um `userId` e um fato que deseja registrar explicitamente. O sistema valida o fato, recusa conteúdo sensível e grava a memória para aquele usuário, de forma que ela passe a aparecer nas listagens e no recall dos próximos turnos de chat.

**Why this priority**: É o núcleo da API. Sem criação manual, os demais endpoints não têm dados para listar ou remover, e o cliente continua dependente apenas do aprendizado automático.

**Independent Test**: Enviar `POST /memories` com `userId` e um fato durável inédito; verificar que a resposta confirma a criação com um identificador e que uma listagem e um recall posteriores do mesmo usuário encontram o fato. Repetir com fato duplicado, segredo, fato multilinha e `userId` inválido e verificar que as regras são aplicadas.

**Acceptance Scenarios**:

1. **Given** um `userId` válido e um fato inédito, **When** o cliente envia `POST /memories`, **Then** a memória é gravada e a resposta informa `created: true` com `id`, `userId`, `fact` e `createdAt`.
2. **Given** um fato que já existe para o mesmo usuário, **When** o cliente envia `POST /memories` novamente, **Then** nenhuma linha nova é criada, a memória existente é retornada e a resposta informa `created: false`.
3. **Given** um fato que contém senha, token, chave, credencial, cookie de sessão, JWT, connection string com credencial ou cadeia de alta entropia, **When** o cliente envia `POST /memories`, **Then** nada é gravado e a resposta é um erro seguro, sem ecoar o conteúdo.
4. **Given** `userId` ausente, vazio, apenas espaços ou acima de 200 caracteres, **When** o cliente envia `POST /memories`, **Then** a requisição é rejeitada antes de qualquer acesso à memória.
5. **Given** um fato vazio, apenas espaços, com quebra de linha ou acima de 500 caracteres, **When** o cliente envia `POST /memories`, **Then** a requisição é rejeitada e nada é gravado.

---

### User Story 2 - Listar as memórias de um usuário (Priority: P2)

Um cliente informa um `userId` e recebe somente as memórias daquele usuário, em ordem determinística, sem embeddings, scores ou dados de terceiros. A listagem serve para auditoria e para que o cliente obtenha o identificador necessário ao esquecimento.

**Why this priority**: Dá transparência sobre o que está armazenado e habilita o fluxo de remoção por identificador. Depende de já existir ao menos uma memória criada pela API ou pelo aprendizado automático.

**Independent Test**: Semear memórias para `user-a` e `user-b` e chamar `GET /memories?userId=user-a`; verificar que apenas as memórias de `user-a` aparecem, ordenadas da mais recente para a mais antiga, com os campos públicos esperados. Repetir para usuário sem memórias e verificar a lista vazia.

**Acceptance Scenarios**:

1. **Given** `user-a` possui memórias, **When** o cliente chama `GET /memories?userId=user-a`, **Then** somente as memórias de `user-a` são retornadas, da mais recente para a mais antiga.
2. **Given** o usuário não possui memórias, **When** a listagem é solicitada, **Then** a resposta é `200` com uma lista vazia.
3. **Given** `limit` ausente, **Then** o padrão é aplicado; **Given** `limit` válido, **Then** no máximo essa quantidade é retornada.
4. **Given** `userId` ausente ou inválido, ou `limit` fora de `1..200`, **Then** a requisição é rejeitada com erro de validação e nenhuma memória é retornada.
5. **Given** memórias de outro usuário, **Then** elas nunca aparecem na resposta.

---

### User Story 3 - Esquecer uma memória por identificador (Priority: P3)

Um cliente informa um `userId` e o identificador de uma memória daquele usuário e remove o fato. A operação não afeta outros usuários, não expõe a existência de memórias alheias e passa a valer para os próximos recalls.

**Why this priority**: Fecha o ciclo de gerenciamento manual e dá ao cliente uma alternativa explícita ao esquecimento por texto disponível no chat. Depende do fluxo de listagem para obtenção do identificador.

**Independent Test**: Criar memórias para `user-a` e `user-b`, remover uma memória de `user-a` pelo identificador e verificar que apenas ela foi removida, que a listagem de `user-a` não a mostra mais e que a memória de `user-b` permanece. Repetir com identificador desconhecido, de outro usuário e já removido.

**Acceptance Scenarios**:

1. **Given** uma memória existente de `user-a`, **When** o cliente chama `DELETE /memories/:memoryId?userId=user-a`, **Then** a memória é removida e a resposta confirma `removed: true`.
2. **Given** a memória pertence a `user-b`, **When** o cliente tenta removê-la com `userId=user-a`, **Then** nada é removido e a resposta é `404`, idêntica à de um identificador inexistente.
3. **Given** o identificador não existe ou já foi removido, **Then** a resposta é `404` e nada é removido.
4. **Given** `userId` ou `memoryId` ausente, vazio, apenas espaços ou acima do limite, **Then** a requisição é rejeitada com erro de validação antes de acessar a memória.
5. **Given** uma remoção bem-sucedida, **When** um turno posterior faz recall para o mesmo usuário, **Then** o fato removido não é mais injetado.

---

### Edge Cases

- O corpo da requisição não é JSON válido ou excede o tamanho máximo: `400` com o envelope de erro existente.
- O fato contém uma preferência e um segredo no mesmo texto: nada é gravado, pois o conteúdo sensível prevalece.
- O fato contém apenas um bullet ou pontuação após o trim: rejeitado como vazio.
- O mesmo fato é enviado duas vezes em requisições concorrentes: a deduplicação do store evita linha nova; ambas as respostas são seguras.
- O fato é semanticamente equivalente a uma memória existente, mas com texto diferente: a deduplicação existente é aplicada e nenhuma linha nova é criada.
- O fato é gravado pela API e depois aparece no bloco `[Memórias relevantes do usuário]` do chat, conforme as regras de recall já existentes.
- A memória é removida pela API e deixa de aparecer em recalls futuros; conversas já persistidas não são alteradas.
- O store de memória está indisponível: a resposta é `500` com mensagem genérica, sem fato, `userId`, SQL ou detalhe interno.
- A listagem contém memórias criadas pelo aprendizado automático e pela API, sem distinção de origem.
- `limit` é zero, negativo, fracionário, acima de 200 ou não numérico: `400`.
- A resposta nunca inclui embedding, score, similaridade, origem ou qualquer dado de outro usuário.
- Um `userId` válido com caracteres Unicode é aceito e tratado como identificador opaco.
- O cliente tenta remover uma memória usando o identificador de outro usuário: `404`, sem revelar que o identificador existe.

## Requirements *(mandatory)*

### Functional Requirements

**Contrato geral**

- **FR-001**: O sistema MUST expor exatamente três operações HTTP: `POST /memories`, `GET /memories` e `DELETE /memories/:memoryId`.
- **FR-002**: Sucessos MUST usar JSON; erros MUST reutilizar o envelope `{ code, message, issues? }` já usado pelo chat.
- **FR-003**: Todo acesso MUST exigir `userId`, validado com trim e comprimento entre 1 e 200 caracteres.
- **FR-004**: O `userId` MUST ser tratado como identificador opaco e MUST delimitar todas as leituras e remoções.
- **FR-005**: Nenhuma resposta MUST expor embedding, score, similaridade, dados internos do store ou memórias de outro usuário.
- **FR-006**: A API MUST NOT alterar o contrato do chat, adicionar métricas ao chat ou disparar aprendizado automático.
- **FR-007**: A implementação MUST ficar restrita à camada HTTP e ao store de memória; arena, bench, CLIs e MCP MUST NOT ser alterados.
- **FR-008**: Erros de validação MUST ser traduzidos na borda para `400`; erros de conteúdo sensível para `422`; memória não encontrada para `404`; falhas internas do store para `500`.

**Criação manual (`POST /memories`)**

- **FR-009**: O corpo MUST aceitar `{ userId: string, fact: string }` e nada mais ser obrigatório.
- **FR-010**: `fact` MUST ser validado com trim, comprimento entre 1 e 500 caracteres e MUST conter uma única linha.
- **FR-011**: O sistema MUST aplicar a mesma barreira determinística de segredos usada no aprendizado antes de gravar.
- **FR-012**: Quando a barreira detectar segredo, o sistema MUST NOT gravar e MUST responder `422` com mensagem genérica que não reproduza o fato ou o segredo.
- **FR-013**: O fato persistido MUST ser o texto trimado informado, preservando caixa, acentos, espaços internos e idioma.
- **FR-014**: A criação MUST reutilizar `MemoryStore.remember`, incluindo deduplicação e geração de embedding.
- **FR-015**: Quando o fato for novo, a resposta MUST ser `201` com `{ memory, created: true }`; quando for duplicado, MUST ser `200` com a memória existente e `created: false`.
- **FR-016**: `id` e `createdAt` MUST ser gerados pelo servidor e nunca aceitos do cliente.
- **FR-017**: Falhas do store MUST virar `500` com mensagem genérica, sem vazar o fato, o `userId` ou detalhes internos.

**Listagem (`GET /memories`)**

- **FR-018**: A listagem MUST aceitar `userId` obrigatório na query e `limit` opcional.
- **FR-019**: `limit` MUST ser um inteiro entre 1 e 200; quando ausente, MUST valer 50.
- **FR-020**: A listagem MUST retornar somente memórias do `userId` informado.
- **FR-021**: A ordem MUST ser `createdAt` decrescente, com desempate determinístico por `id` crescente.
- **FR-022**: Cada item MUST conter apenas `id`, `userId`, `fact` e `createdAt`.
- **FR-023**: A resposta MUST ser `{ memories: Memory[] }`, inclusive quando a lista estiver vazia.
- **FR-024**: A listagem MUST ser puramente textual e determinística; MUST NOT usar busca semântica, embeddings ou score.
- **FR-025**: `userId` inválido ou `limit` inválido MUST resultar em `400` antes de acessar o store.
- **FR-026**: Falhas do store MUST resultar em `500` genérico.

**Esquecimento (`DELETE /memories/:memoryId`)**

- **FR-027**: A remoção MUST aceitar `memoryId` no caminho e `userId` obrigatório na query.
- **FR-028**: `memoryId` MUST ser validado com trim e comprimento entre 1 e 200 caracteres.
- **FR-029**: A remoção MUST atingir somente a memória cujo `id` e `userId` correspondam exatamente.
- **FR-030**: Em sucesso, a resposta MUST ser `200` com `{ removed: true }`.
- **FR-031**: Identificador inexistente, já removido ou pertencente a outro usuário MUST resultar em `404` com o mesmo payload, sem revelar a existência da memória.
- **FR-032**: Entrada inválida MUST resultar em `400` antes de acessar o store.
- **FR-033**: Falhas do store MUST resultar em `500` genérico.
- **FR-034**: A remoção MUST ser idempotente no efeito: repetir a operação nunca remove memória de outro usuário nem cria estado inconsistente.

**Persistência e consistência**

- **FR-035**: `MemoryStore` MUST ganhar uma operação de listagem por usuário com limite e ordem determinística.
- **FR-036**: A listagem SQLite MUST usar prepared statements, filtrar por `user_id`, ordenar por `created_at DESC, id ASC` e aplicar `LIMIT`.
- **FR-037**: Nenhuma migração de schema MUST ser necessária; a tabela `memories` existente MUST ser reutilizada.
- **FR-038**: Memórias criadas pela API MUST participar do recall normal do chat.
- **FR-039**: Memórias removidas pela API MUST deixar de participar de recalls futuros.
- **FR-040**: A criação manual MUST NOT agendar avaliação de aprendizado nem alterar o turno de chat.

**Privacidade e resiliência**

- **FR-041**: O sistema MUST NOT registrar o fato, o `userId`, o segredo ou detalhes do store em logs de erro.
- **FR-042**: O sistema MUST NOT aceitar `userId` no corpo da remoção nem permitir que o cliente escolha outro usuário por outro canal.
- **FR-043**: Corpo malformado, tipo errado, campo desconhecido obrigatório ou payload acima do limite MUST ser rejeitado com o envelope de erro existente.
- **FR-044**: Nenhuma operação MUST produzir rejeição não tratada; falhas previsíveis MUST ser traduzidas na borda.

### Key Entities *(include if data involved)*

- **Memory**: memória persistida de um usuário; campos públicos `id`, `userId`, `fact` e `createdAt`. O embedding permanece interno e nunca é exposto.
- **CreateMemoryInput**: entrada de criação com `userId` e `fact`.
- **ListMemoriesQuery**: entrada de listagem com `userId` e `limit` opcional.
- **DeleteMemoryQuery**: entrada de remoção com `memoryId` no caminho e `userId` na query.
- **MemoryApiError**: envelope público com `code`, `message` e, quando aplicável, `issues`.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% das criações válidas de fatos inéditos retornam `201`, gravam exatamente uma linha e aparecem na listagem e no recall do mesmo usuário.
- **SC-002**: 100% das criações duplicadas retornam `200`, não criam linha nova e retornam a memória existente.
- **SC-003**: Em um conjunto rotulado de 20 fatos com segredos, 0 são gravados, 0 aparecem em respostas de erro e 0 aparecem em logs.
- **SC-004**: 100% das listagens retornam somente memórias do `userId` solicitado, na ordem definida, sem embeddings, scores ou dados de terceiros.
- **SC-005**: 100% das remoções válidas removem exatamente a memória do usuário informado; 100% das tentativas com identificador desconhecido ou de outro usuário retornam `404` e removem 0 linhas.
- **SC-006**: 100% das entradas inválidas retornam `400` antes de acessar o store; 100% das falhas internas retornam `500` genérico.
- **SC-007**: `npm run typecheck` e `npm test` permanecem verdes, sem novos arquivos em `data/` durante a suíte.
- **SC-008**: Nenhuma alteração é feita no contrato `200` do chat, em `answer`, `trace`, `metrics` ou `conversationId`.

## Assumptions

- Não há autenticação nem autorização nesta iteração: o `userId` é confiado ao chamador, como nas features 008 e 009. O isolamento depende do valor informado.
- A API é somente JSON e não serve HTML, formulários ou upload de arquivos.
- Não há endpoint de atualização, renomeação ou edição de memória; para alterar, o cliente remove e cria outra.
- Não há remoção em massa nem paginação por `offset`; `limit` é o único controle de volume.
- O esquecimento por texto continua sendo responsabilidade da ferramenta `forget_preference` no chat; a API remove apenas por identificador.
- A criação manual usa o mesmo store, deduplicação e embeddings do aprendizado automático; não há tabela ou origem separada.
- A barreira de segredos é a mesma da feature 009 e trata casos ambíguos de forma conservadora, recusando o fato.
- A listagem retorna o texto do fato ao dono do `userId`; não há mascaramento, pois o cliente já conhece o `userId`.
- `limit` padrão 50 e máximo 200 são defaults de segurança e podem ser ajustados em iteração futura.
- O embedding pode não estar pronto ou o modelo pode ser baixado na primeira criação, como já ocorre no aprendizado automático; execuções seguintes reutilizam o cache.
- Falhas do store não são repetidas automaticamente; o cliente pode tentar novamente.
- Não há rate limiting, auditoria ou métrica de uso da API nesta iteração.
- A tabela `memories` existente é reutilizada sem migração de schema.
- A API não dispara aprendizado automático, não altera conversas persistidas e não muda o comportamento de arena, bench, CLIs ou MCP.
