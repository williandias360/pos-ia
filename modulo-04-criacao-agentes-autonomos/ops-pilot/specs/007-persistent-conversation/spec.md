# Feature Specification: Conversa Persistente com Histórico

**Feature Branch**: `007-persistent-conversation`

**Created**: 2026-12-08

**Status**: Draft

**Input**: User description: "Conversa persistente: ConversationStore (append/lastMessages/create) + tabela messages como no SqliteOpsStore; /chat: conversationId opcional, devolvido na resposta; 12 últimas mensagens no prompt via composição; métrica historyMessages; testes ':memory:' + fake"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Manter a conversa entre requisições (Priority: P1)

Como operador do plantão, quero continuar uma conversa em requisições HTTP separadas, para que o copiloto lembre o que já foi dito sem eu repetir o contexto a cada mensagem.

**Why this priority**: É o valor central da entrega: transformar chamadas isoladas em uma conversa com memória persistente, sem alterar o formato de sucesso já consumido pelos clientes.

**Independent Test**: Enviar uma mensagem sem `conversationId`, receber um identificador na resposta e enviar uma segunda mensagem usando esse identificador com uma estratégia fake; verificar que a segunda execução recebeu as mensagens anteriores da conversa e que a resposta devolve o mesmo identificador.

**Acceptance Scenarios**:

1. **Given** uma requisição sem `conversationId`, **When** o cliente envia `POST /chat`, **Then** uma nova conversa é criada, a resposta `200` contém `conversationId` e o par usuário/assistente fica gravado nessa conversa.
2. **Given** uma conversa existente e o `conversationId` correspondente, **When** o cliente envia uma nova mensagem, **Then** o histórico da conversa é incluído no prompt e a resposta devolve o mesmo `conversationId`.
3. **Given** duas conversas distintas, **When** mensagens são enviadas para cada uma, **Then** o histórico de uma nunca aparece no prompt da outra.
4. **Given** uma conversa encerrada e o processo reiniciado, **When** o cliente continua a conversa pelo mesmo `conversationId`, **Then** o histórico anterior continua disponível e o prompt da nova execução o inclui.

---

### User Story 2 - Limitar e observar o histórico enviado (Priority: P2)

Como desenvolvedor do agente, quero que apenas as 12 mensagens mais recentes entrem no prompt e que a resposta informe quantas foram usadas, para controlar custo, latência e qualidade do contexto.

**Why this priority**: Evita crescimento ilimitado do prompt e torna o uso do histórico auditável pela métrica já devolvida no chat.

**Independent Test**: Criar uma conversa com mais de 12 mensagens via store em `":memory:"`, executar o chat com estratégia fake e verificar que o prompt contém exatamente as 12 mais recentes, em ordem cronológica, e que `metrics.historyMessages` é igual a 12.

**Acceptance Scenarios**:

1. **Given** uma conversa nova, **When** a primeira mensagem é executada, **Then** `metrics.historyMessages` é `0` e o prompt não contém mensagens anteriores.
2. **Given** uma conversa com 2 mensagens prévias, **When** uma nova mensagem é executada, **Then** `metrics.historyMessages` é `2` e ambas aparecem no prompt.
3. **Given** uma conversa com exatamente 12 mensagens prévias, **When** uma nova mensagem é executada, **Then** todas as 12 entram no prompt e `metrics.historyMessages` é `12`.
4. **Given** uma conversa com 13 ou mais mensagens prévias, **When** uma nova mensagem é executada, **Then** apenas as 12 mais recentes entram no prompt, a mais antiga é descartada e `metrics.historyMessages` é `12`.
5. **Given** `reflect: true`, **When** a estratégia é executada e refletida, **Then** `metrics.historyMessages` continua refletindo o número de mensagens injetadas uma única vez, sem duplicar por tentativa de reflexão.

---

### User Story 3 - Falhar de forma clara e não corromper a conversa (Priority: P3)

Como operador, quero que conversas inexistentes e falhas de execução sejam tratadas sem gravar histórico parcial ou misturar dados, para confiar no que o copiloto lembra.

**Why this priority**: A memória persistente só é útil se for íntegra; erros silenciosos criariam contexto enganoso nas próximas respostas.

**Independent Test**: Enviar um `conversationId` inexistente, um `conversationId` vazio e uma mensagem cuja estratégia lança erro; verificar os status e que nenhuma mensagem foi gravada nesses casos.

**Acceptance Scenarios**:

1. **Given** um `conversationId` que não existe, **When** o cliente envia `POST /chat`, **Then** recebe `404` com código `CONVERSATION_NOT_FOUND` e nenhuma estratégia é executada.
2. **Given** `conversationId` presente como texto vazio ou apenas espaços, **When** o cliente envia `POST /chat`, **Then** recebe `400` com problema de validação no campo `conversationId`.
3. **Given** uma estratégia que falha durante a execução, **When** o cliente envia `POST /chat`, **Then** recebe erro sem detalhes internos e nem a mensagem do usuário nem uma resposta parcial são gravadas na conversa.
4. **Given** uma falha ao gravar o par usuário/assistente, **When** a execução termina, **Then** a conversa não fica com apenas uma das duas mensagens e o cliente recebe erro de servidor sem dados parciais.

---

### Edge Cases

- Requisição sem `conversationId`: cria uma conversa nova e devolve o identificador; nunca reutiliza uma conversa anterior.
- `conversationId` desconhecido: responde `404 CONVERSATION_NOT_FOUND` sem executar a estratégia e sem criar conversa.
- `conversationId` com espaços nas extremidades: normalizado antes da busca, como já ocorre com `message`.
- Conversa existente sem mensagens: é um estado válido; o prompt não recebe histórico e `historyMessages` é `0`.
- Conversa com exatamente o limite de 12 mensagens: todas entram no prompt.
- Conversa com 13 ou mais mensagens: somente as 12 mais recentes entram, em ordem cronológica da mais antiga para a mais recente.
- Mensagens de papéis diferentes de usuário e assistente: rejeitadas na gravação pela restrição do domínio fechado.
- Conteúdo de mensagem vazio ou apenas com espaços: não é gravado; a validação da fronteira já rejeita a mensagem atual, e o store também recusa registros inválidos.
- Execução que estoura o timeout de 180 segundos: nenhuma mensagem é gravada e a conversa permanece como estava.
- Duas requisições concorrentes na mesma conversa: cada par usuário/assistente é gravado de forma atômica; a ordem entre pares concorrentes pode variar, mas nenhum par fica pela metade.
- Falha na gravação após uma resposta bem-sucedida: o cliente recebe erro de servidor e a conversa não expõe um turno incompleto em uma leitura posterior.
- Banco existente criado antes desta feature, sem a estrutura de conversas: a inicialização adiciona a estrutura de forma idempotente, sem apagar serviços, alertas, incidentes ou runbooks.
- Duas instâncias de store em `":memory:"` no mesmo processo: cada uma tem seu próprio banco e nenhuma conversa vaza entre elas.
- Reflexão ativada: o histórico é injetado uma única vez por turno; as tentativas de reflexão reutilizam o mesmo contexto e não incrementam `historyMessages`.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST expor um `ConversationStore` com as operações `create`, `append` e `lastMessages`.
- **FR-002**: `create` MUST criar uma conversa com identificador único, instante de criação e instante de atualização, retornando a conversa criada.
- **FR-003**: `append` MUST gravar um ou mais pares de mensagens (`user` e `assistant`) em uma conversa existente, de forma atômica, e atualizar o instante de atualização da conversa.
- **FR-004**: `lastMessages` MUST retornar as mensagens mais recentes de uma conversa em ordem cronológica, aceitando um limite e usando 12 como padrão.
- **FR-005**: `lastMessages` MUST retornar no máximo 12 mensagens por padrão, nunca retornando mensagens de outra conversa.
- **FR-006**: O sistema MUST persistir conversas e mensagens em SQLite via `node:sqlite` (`DatabaseSync`), usando o mesmo banco e o mesmo resolvedor de caminho do `SqliteOpsStore` (`OPSPILOT_DB`, default `./data/opspilot.db`, `":memory:"` aceito).
- **FR-007**: O sistema MUST criar as tabelas `conversations` e `messages` de forma idempotente na inicialização, preservando os dados operacionais existentes.
- **FR-008**: A tabela `messages` MUST conter identificador, conversa, papel (`user | assistant`), conteúdo, sequência e instante de criação; a tabela `conversations` MUST conter identificador, instante de criação e instante de atualização.
- **FR-009**: O sistema MUST impor `CHECK` para o papel da mensagem (`user | assistant`) e integridade referencial entre mensagem e conversa.
- **FR-010**: O sistema MUST impedir mensagens com conteúdo vazio ou apenas com espaços.
- **FR-011**: Toda query MUST usar prepared statements, sem SQL montado por concatenação de valores.
- **FR-012**: O sistema MUST ordenar as mensagens de uma conversa por uma sequência monotônica, garantindo que `lastMessages` devolva a janela mais recente na ordem correta.
- **FR-013**: O endpoint `POST /chat` MUST aceitar `conversationId` opcional, textual, com espaços removidos nas extremidades, e rejeitar valor vazio com `400`.
- **FR-014**: Quando `conversationId` for omitido, o sistema MUST criar uma nova conversa e devolver o identificador na resposta `200`.
- **FR-015**: Quando `conversationId` for informado e existir, o sistema MUST continuar a conversa e devolver o mesmo identificador na resposta `200`.
- **FR-016**: Quando `conversationId` for informado e não existir, o sistema MUST responder `404` com código `CONVERSATION_NOT_FOUND`, sem executar a estratégia e sem criar conversa.
- **FR-017**: A resposta `200` do chat MUST incluir `conversationId`, além de `answer`, `trace` e `metrics`.
- **FR-018**: Antes de executar a estratégia, o sistema MUST carregar as 12 mensagens mais recentes da conversa e compor um bloco de histórico textual por uma função pura.
- **FR-019**: O bloco de histórico MUST ser posicionado antes do objetivo atual no prompt, preservando a ordem cronológica e identificando o papel de cada mensagem.
- **FR-020**: A composição MUST ser uma função pura: não deve mutar as mensagens carregadas nem o objetivo recebido, e deve devolver o objetivo inalterado quando não houver histórico.
- **FR-021**: O sistema MUST expor a métrica `historyMessages` em `metrics`, com o número de mensagens de histórico efetivamente injetadas no prompt (0 a 12).
- **FR-022**: `historyMessages` MUST ser contabilizado uma única vez por turno, mesmo com reflexão ou múltiplas chamadas ao modelo.
- **FR-023**: As métricas existentes `llmCalls` e `latencyMs` MUST continuar disponíveis e significativas; `historyMessages` é um campo adicional.
- **FR-024**: O sistema MUST gravar a mensagem do usuário e a resposta do assistente somente após a execução bem-sucedida, em uma única operação atômica.
- **FR-025**: Quando a execução falhar ou exceder o timeout, o sistema MUST NOT gravar mensagens parciais na conversa.
- **FR-026**: Quando a gravação falhar, o sistema MUST responder erro de servidor sem expor detalhes internos e sem deixar turno incompleto legível.
- **FR-027**: O runtime MUST injetar o `ConversationStore` na composição do chat, sem singleton global de banco; testes MUST usar `":memory:"` e uma implementação fake quando o foco não for persistência.
- **FR-028**: O sistema MUST incluir testes com `":memory:"` cobrindo criação, append, leitura das últimas mensagens, janela de 12, isolamento entre conversas e restrições de domínio.
- **FR-029**: O sistema MUST incluir testes de integração do `POST /chat` com estratégia fake determinística, sem rede, cobrindo criação e retomada de conversa, `conversationId` desconhecido, limite de histórico e `historyMessages`.
- **FR-030**: O sistema MUST manter `npm run typecheck` e `npm test` verdes.
- **FR-031**: O sistema MUST NOT gravar segredos nas conversas, nos logs ou nas mensagens de erro.

### Key Entities *(include if feature involves data)*

- **Conversation**: conversa persistente; identificador único, instante de criação e instante de atualização. Agrupa uma sequência ordenada de mensagens.
- **Message**: turno de uma conversa; identificador, `conversationId`, papel (`user` ou `assistant`), conteúdo textual, sequência monotônica e instante de criação.
- **ConversationStore**: contrato de persistência de conversas; `create`, `append` e `lastMessages`, com janela padrão de 12 mensagens.
- **ChatRequest**: pedido de chat; passa a aceitar `conversationId` opcional além de `message`, `strategy` e `reflect`.
- **ChatResponse**: resposta bem-sucedida; passa a incluir `conversationId` além de `answer`, `trace` e `metrics`.
- **ChatMetrics**: métricas da execução; passa a incluir `historyMessages` (0 a 12) além de `llmCalls` e `latencyMs`.
- **HistoryComposition**: resultado puro da composição das últimas mensagens com o objetivo atual, pronto para ser enviado à estratégia.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% das requisições sem `conversationId` recebem um identificador novo e 100% das requisições com identificador válido recebem o mesmo identificador.
- **SC-002**: Em 100% dos turnos de continuação, o prompt contém as mensagens anteriores da conversa, até o limite de 12.
- **SC-003**: `historyMessages` é igual ao número de mensagens injetadas em 100% das execuções, permanece entre 0 e 12 e não é duplicado pela reflexão.
- **SC-004**: Conversas com mais de 12 mensagens usam exatamente as 12 mais recentes, comprovado por teste automatizado.
- **SC-005**: 100% das conversas são isoladas: nenhuma mensagem de uma conversa aparece em outra.
- **SC-006**: 100% das requisições com `conversationId` inexistente recebem `404` antes de qualquer execução de estratégia.
- **SC-007**: Nenhuma falha de execução, timeout ou gravação deixa turno parcial visível na conversa.
- **SC-008**: 100% dos testes de persistência executam em `":memory:"` sem criar arquivos e sem vazar estado entre casos.
- **SC-009**: O histórico permanece disponível após reiniciar o processo, com a mesma janela de 12 mensagens.
- **SC-010**: `npm run typecheck` e `npm test` passam integralmente, incluindo os testes anteriores do chat ajustados para o novo campo da resposta.

## Assumptions

- A janela de histórico é fixa em 12 mensagens nesta iteração; não há configuração por requisição nem por ambiente.
- Apenas os papéis `user` e `assistant` são persistidos nesta iteração; mensagens de sistema e ferramentas não entram no histórico do prompt.
- `conversationId` desconhecido é tratado como recurso inexistente (`404`), em vez de criar uma conversa silenciosamente, para expor erros de cliente.
- A conversa é criada no início da requisição quando `conversationId` é omitido; se a execução falhar, a conversa pode permanecer vazia, mas nunca com turno parcial.
- O histórico é injetado como bloco textual antes do objetivo atual; o feedback de reflexão continua sendo anexado depois, preservando o comportamento existente.
- `historyMessages` conta somente mensagens anteriores da conversa; a mensagem atual do usuário e a resposta gerada não entram na contagem desse turno.
- Conversas, mensagens e dados operacionais compartilham o mesmo banco SQLite e o mesmo caminho resolvido por `OPSPILOT_DB`; `":memory:"` é o modo obrigatório da suíte de testes.
- O cliente é responsável por guardar e reenviar o `conversationId`; não há endpoint separado de listagem de conversas nesta iteração.
- Autenticação, autorização e expiração de conversas estão fora do escopo desta iteração.
- Estratégias, reflexão, trace e demais métricas são reutilizados sem alteração de contrato além do campo `historyMessages`.
- Testes de integração usam estratégia fake determinística e stores em `":memory:"`, sem rede e sem dependência de variáveis de modelo.
