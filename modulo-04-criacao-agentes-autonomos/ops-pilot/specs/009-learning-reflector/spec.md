# Feature Specification: Reflector de Aprendizado

**Feature Branch**: `009-learning-reflector`

**Created**: 2026-12-09

**Status**: Draft

**Input**: User description: "Reflector de aprendizado: após cada resposta, um withStructuredOutput({hasLearning, fact}) lê a ultima mensagem do usuário e destila fatos duráveis (nunca pedido pontual, nunca segredo) -> memories.remember assíncrono; tool forget_preference"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Aprender fatos duráveis após a resposta (Priority: P1)

Um usuário identificado por `userId` informa uma preferência durável, seu time, seu papel ou uma restrição recorrente. Depois que o assistente responde, o sistema aprende esse fato em segundo plano, para que conversas futuras possam recuperá-lo sem que o usuário precise repetir.

**Why this priority**: É o núcleo da feature. Sem o aprendizado automático não existe memória de longo prazo alimentada pela conversa; o valor principal é transformar declarações estáveis em contexto reutilizável.

**Independent Test**: Com um classificador de aprendizado controlado devolvendo `hasLearning: true` e um fato, enviar uma mensagem com `userId` e verificar que a resposta do chat permanece inalterada e retorna antes da conclusão do aprendizado; em seguida, verificar que exatamente uma memória foi gravada para aquele usuário. Repetir sem `userId` e verificar que nenhuma avaliação ou gravação acontece.

**Acceptance Scenarios**:

1. **Given** uma requisição de chat bem-sucedida com `userId` e uma mensagem com fato durável, **When** a resposta é produzida, **Then** exatamente uma avaliação de aprendizado lê a última mensagem do usuário e o fato é registrado de forma assíncrona.
2. **Given** um fato que já existe na memória do mesmo usuário, **When** o aprendizado tenta registrá-lo novamente, **Then** a deduplicação existente impede uma nova linha e o fato anterior permanece.
3. **Given** uma requisição sem `userId`, **When** o chat é concluído com sucesso, **Then** nenhuma avaliação de aprendizado é executada e nenhuma memória é gravada.
4. **Given** uma requisição que falha, expira ou é abortada, **Then** nenhum aprendizado é executado.
5. **Given** um fato aprendido em um turno, **When** um turno posterior recupera memórias relevantes, **Then** o fato pode ser injetado no prompt conforme as regras de recall já existentes.

---

### User Story 2 - Não aprender pedidos pontuais nem segredos (Priority: P2)

Um usuário faz um pedido pontual ou inclui acidentalmente uma senha, token ou chave. O sistema não deve transformar isso em memória permanente, nem permitir que esse conteúdo apareça em logs ou mensagens de erro.

**Why this priority**: Aprendizado permanente de contexto temporário ou de segredos causa dano direto à privacidade e à confiança. A feature não deve ser liberada sem essa proteção, mesmo que o caminho feliz já funcione.

**Independent Test**: Executar a avaliação de aprendizado com saídas controladas que representem um pedido pontual, um segredo, um fato vazio, um fato acima do limite e uma saída inválida; verificar que nada é gravado e que a resposta do chat e a conversa permanecem intactas. Simular falha do classificador e da memória e verificar que o chat continua respondendo normalmente.

**Acceptance Scenarios**:

1. **Given** uma mensagem classificada como não durável (`hasLearning: false`), **When** a avaliação termina, **Then** nenhuma memória é gravada.
2. **Given** uma mensagem com pedido pontual que o classificador marcou incorretamente como durável, **Then** as regras de classificação e os exemplos fornecidos ao avaliador devem priorizar a rejeição de pedidos, perguntas, comandos, consultas de status e instruções temporárias.
3. **Given** um fato candidato que contém senha, token, chave de API, chave privada, cookie de sessão, credencial ou string de conexão com credencial, **When** a avaliação tenta registrá-lo, **Then** uma barreira determinística rejeita o fato mesmo que o classificador tenha dito `hasLearning: true`.
4. **Given** `hasLearning: true` com fato vazio, apenas espaços, com múltiplas linhas ou acima de 500 caracteres, **Then** nada é gravado.
5. **Given** uma saída estruturada inválida, incompleta ou uma falha do avaliador, **Then** nada é gravado, o chat não falha e nenhuma rejeição não tratada é produzida.
6. **Given** uma falha ao gravar a memória, **Then** a resposta do chat e o turno persistido permanecem inalterados.
7. **Given** um turno em que o assistente atendeu a um pedido explícito de esquecimento, **Then** nenhum novo fato é aprendido a partir desse turno.

---

### User Story 3 - Esquecer uma preferência aprendida (Priority: P3)

Um usuário pede explicitamente para esquecer uma preferência. O assistente usa a ferramenta `forget_preference` para remover o fato correspondente da memória daquele usuário, sem afetar memórias de outros usuários.

**Why this priority**: Dá controle ao usuário sobre o que foi aprendido e fecha o ciclo de privacidade. Depende de já existir uma preferência armazenada, por isso vem depois do aprendizado e das barreiras de segurança.

**Independent Test**: Semear a mesma preferência para `user-a` e `user-b`. Enviar um pedido explícito de esquecimento com `user-a` e uma ferramenta controlada recebendo o texto exato do fato; verificar que apenas a memória de `user-a` é removida, que a de `user-b` permanece e que a resposta `200` mantém o contrato atual. Repetir com fato inexistente e verificar que nada é removido.

**Acceptance Scenarios**:

1. **Given** `user-a` tem uma preferência armazenada e pede explicitamente para esquecê-la, **When** o assistente chama a ferramenta com o texto exato do fato, **Then** a memória é removida e a resposta confirma o esquecimento.
2. **Given** o mesmo fato também está armazenado para `user-b`, **Then** a memória de `user-b` permanece intacta.
3. **Given** o fato não existe para o usuário ou o texto não corresponde exatamente após normalização de espaços, hífen de bullet e caixa, **Then** nada é removido e a ferramenta informa que não encontrou a preferência.
4. **Given** uma requisição sem `userId`, **Then** a ferramenta não remove nada e informa que não encontrou a preferência.
5. **Given** duas chamadas seguidas para o mesmo fato, **Then** a segunda é idempotente e informa que nada foi removido.
6. **Given** um turno que usou a ferramenta de esquecimento, **Then** o aprendizado não volta a gravar a mesma preferência.

---

### Edge Cases

- A mensagem contém uma preferência durável e um pedido pontual no mesmo texto: somente a parte durável pode virar fato; se não for possível separar com segurança, nada é gravado.
- A mensagem contém uma preferência junto com um segredo inseparável: nada é gravado.
- `hasLearning: true` com fato vazio, apenas espaços, múltiplas linhas ou acima de 500 caracteres: nada é gravado.
- A saída do avaliador vem com campo ausente, tipo errado, `hasLearning` como texto ou `fact` ausente: saída inválida, nada é gravado.
- O provedor do modelo está indisponível: o aprendizado é ignorado, o chat continua funcionando e nenhuma exceção não tratada é gerada.
- A memória está indisponível no momento da gravação: o aprendizado é contido e a resposta já entregue não muda.
- Duas conversas do mesmo usuário terminam ao mesmo tempo: ambas podem avaliar, mas a deduplicação e a serialização da memória evitam linhas duplicadas.
- O mesmo fato é aprendido repetidamente: a memória existente é preservada e nenhuma linha nova é criada.
- O texto de esquecimento difere por espaços, caixa ou prefixo de bullet: a normalização encontra a memória correspondente.
- O texto de esquecimento é semanticamente parecido, mas não é o mesmo fato: nada é removido, pois o esquecimento não usa aproximação semântica.
- O usuário pede para esquecer uma preferência que não está no bloco de memórias do turno: a ferramenta informa que não encontrou e nada é removido.
- Duas contas têm o mesmo fato: o esquecimento de uma nunca afeta a outra.
- O `userId` está vazio, contém apenas espaços ou excede 200 caracteres: a requisição é rejeitada antes de qualquer avaliação de aprendizado.
- A mensagem pede explicitamente para não lembrar ou não aprender algo: nenhum fato é gravado.
- Chat com estratégia refletida ou plano-e-execução: o aprendizado ocorre após a resposta final e a ferramenta fica disponível em todas as estratégias.
- Chat sem `userId`, com erro, com timeout ou com falha de estratégia: nenhum aprendizado acontece.
- Um fato aprendido não atinge o mínimo de similaridade em um turno posterior: ele permanece armazenado, mas não é injetado, conforme o comportamento já existente.

## Requirements *(mandatory)*

### Functional Requirements

**Disparo e execução do aprendizado**

- **FR-001**: O sistema MUST executar exatamente uma avaliação de aprendizado após cada turno de chat bem-sucedido que tenha `userId`.
- **FR-002**: A avaliação MUST usar somente a última mensagem do usuário naquele turno como entrada; histórico, resposta do assistente, saída de ferramentas e prompt de sistema MUST NOT ser usados para extrair fatos.
- **FR-003**: Requisições sem `userId` MUST NOT executar avaliação nem gravar memórias.
- **FR-004**: Turnos que terminam em erro, timeout ou aborto MUST NOT executar aprendizado.
- **FR-005**: O aprendizado MUST acontecer depois que a resposta estiver pronta e MUST NOT atrasar, bloquear ou alterar `answer`, `trace`, `metrics`, `conversationId` ou o turno persistido.
- **FR-006**: O sistema MUST produzir no máximo uma decisão estruturada por turno, com um campo booleano `hasLearning` e um campo textual `fact`.
- **FR-007**: O aprendizado MUST ser registrado para o mesmo `userId` da requisição e nunca para outro usuário.

**Classificação de fatos**

- **FR-008**: Quando `hasLearning` for falso, o sistema MUST NOT gravar memória, mesmo que `fact` contenha texto.
- **FR-009**: Quando `hasLearning` for verdadeiro, o sistema MUST normalizar `fact` removendo espaços nas extremidades; se o resultado for vazio, o fato MUST ser descartado.
- **FR-010**: O fato aceito MUST ter no máximo 500 caracteres e MUST ser reduzido a uma única linha; fatos acima do limite ou com quebras de linha MUST ser descartados.
- **FR-011**: O sistema MUST considerar duráveis apenas preferências, papel ou time do usuário, contexto estável e restrições recorrentes.
- **FR-012**: O sistema MUST rejeitar como não duráveis pedidos pontuais, perguntas, comandos, consultas de status, instruções sobre um incidente específico e contexto temporário.
- **FR-013**: A avaliação MUST receber regras e exemplos explícitos de fatos duráveis, pedidos pontuais e segredos.
- **FR-014**: O sistema MUST rejeitar fatos que contenham ou reproduzam senhas, tokens, chaves de API, chaves privadas, cookies de sessão, credenciais, strings de conexão com credenciais ou cadeias longas de alta entropia semelhantes a segredos.
- **FR-015**: A rejeição de segredos MUST incluir uma barreira determinística que atua sobre o fato candidato, independentemente da decisão do avaliador.
- **FR-016**: Fatos duplicados MUST seguir a deduplicação já existente da memória por usuário, sem criar linha nova.
- **FR-017**: Cada turno MUST gerar no máximo uma memória nova.

**Resiliência e privacidade do aprendizado**

- **FR-018**: Saída estruturada inválida, incompleta ou com tipos errados MUST resultar em nenhuma gravação, sem erro visível ao usuário.
- **FR-019**: Falhas do avaliador, de validação ou da memória MUST ser contidas; o chat MUST permanecer bem-sucedido e nenhuma rejeição não tratada MUST escapar.
- **FR-020**: O sistema MUST NOT incluir a mensagem original, o fato candidato, segredos ou detalhes internos em logs, erros ou respostas do chat.
- **FR-021**: O aprendizado MUST NOT alterar a resposta do turno corrente nem injetar o fato recém-aprendido nesse mesmo turno.

**Ferramenta de esquecimento**

- **FR-022**: O sistema MUST disponibilizar a ferramenta `forget_preference` para as estratégias de chat.
- **FR-023**: A ferramenta MUST receber o texto do fato a esquecer e MUST operar somente sobre as memórias do `userId` do turno corrente.
- **FR-024**: A ferramenta MUST normalizar o texto recebido removendo espaços nas extremidades, um eventual prefixo de bullet e diferenças de caixa.
- **FR-025**: A ferramenta MUST remover somente memórias cujo fato corresponda exatamente ao texto normalizado; aproximação semântica MUST NOT ser usada para decidir remoções.
- **FR-026**: Quando mais de uma memória do mesmo usuário corresponder exatamente ao texto, a ferramenta MUST remover todas as correspondências e informar a quantidade.
- **FR-027**: A ferramenta MUST retornar um resultado estruturado com `removed` (booleano) e `removedCount` (inteiro), sem expor identificadores, embeddings ou dados de outros usuários.
- **FR-028**: Quando não houver correspondência, o sistema MUST NOT remover nada e MUST retornar `removed: false` com `removedCount: 0`.
- **FR-029**: Sem `userId`, a ferramenta MUST NOT remover nada e MUST retornar `removed: false` com `removedCount: 0`.
- **FR-030**: Chamadas repetidas para o mesmo fato MUST ser idempotentes.
- **FR-031**: A descrição da ferramenta MUST orientar o assistente a usá-la somente quando o usuário pedir explicitamente para esquecer uma preferência e a copiar o texto exato do fato exibido no bloco de memórias.
- **FR-032**: Quando a ferramenta for usada em um turno, o aprendizado MUST NOT gravar um novo fato a partir desse turno.
- **FR-033**: Falhas da memória durante o esquecimento MUST produzir um resultado de erro seguro, sem derrubar o chat nem expor detalhes internos.

**Contrato e escopo**

- **FR-034**: A resposta `200` do chat MUST manter exatamente os campos `answer`, `trace`, `metrics` e `conversationId`.
- **FR-035**: Nenhum campo novo de requisição MUST ser obrigatório; o aprendizado é habilitado pelo `userId` já existente.
- **FR-036**: Nenhuma métrica nova MUST ser adicionada ao chat; chamadas do avaliador não entram em `llmCalls` nem em `historyMessages`.
- **FR-037**: O escopo MUST ser o chat HTTP; arena, bench e CLIs MUST NOT ser alterados por esta feature.
- **FR-038**: Fatos aprendidos MUST seguir as regras de recall já existentes, incluindo top-3 e similaridade mínima de 0,3.
- **FR-039**: O sistema MUST NOT fazer aprendizado retroativo a partir de conversas ou mensagens já existentes.
- **FR-040**: O sistema MUST NOT criar endpoints HTTP novos para listar, criar ou esquecer memórias nesta iteração.

### Key Entities *(include if data involved)*

- **LearningDecision**: decisão de aprendizado de um turno; contém `hasLearning` (booleano) e `fact` (texto candidato). No máximo uma por turno.
- **LearnedFact**: fato durável associado a um `userId`, com o texto normalizado e o instante de criação; é persistido como uma memória do usuário.
- **ForgetPreferenceInput**: texto do fato que o usuário pediu para esquecer, normalizado antes da comparação.
- **ForgetPreferenceResult**: resultado do esquecimento; contém `removed` e `removedCount`, restrito ao usuário corrente.
- **ChatTurn**: contexto do turno que dispara o aprendizado; contém o `userId`, a última mensagem do usuário, o desfecho do turno e a indicação de que a ferramenta de esquecimento foi usada.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% dos turnos de chat bem-sucedidos com `userId` disparam exatamente uma avaliação de aprendizado; 0% dos turnos sem `userId` disparam avaliação.
- **SC-002**: Em um conjunto rotulado de 20 mensagens contendo segredos, 0 segredos são gravados e 0 aparecem em respostas ou erros.
- **SC-003**: Em um conjunto rotulado de 20 declarações duráveis e 20 pedidos pontuais, pelo menos 90% das declarações duráveis são gravadas e no máximo 10% dos pedidos pontuais são gravados.
- **SC-004**: 100% das respostas de chat são entregues antes da conclusão do aprendizado; o aprendizado não altera o tempo de resposta percebido pelo usuário.
- **SC-005**: 100% dos pedidos explícitos de esquecimento de um fato existente removem somente a memória daquele usuário; 100% dos pedidos de fato inexistente ou de outro usuário não removem nada.
- **SC-006**: 0 acessos cruzados entre usuários em aprendizado, recall ou esquecimento.
- **SC-007**: 0 campos novos obrigatórios e 0 métricas novas no contrato do chat; todas as requisições existentes continuam funcionando sem `userId`.
- **SC-008**: 100% das falhas de aprendizado deixam a resposta e o turno persistido inalterados e não geram rejeição não tratada.
- **SC-009**: Em um teste controlado, 100% dos fatos aprendidos com similaridade maior ou igual a 0,3 são recuperáveis em um turno posterior.

## Assumptions

- O aprendizado só existe quando há `userId`; não há memória anônima ou compartilhada.
- Cada turno pode gerar no máximo um fato; mensagens com múltiplas preferências podem perder as demais nesta iteração.
- A avaliação lê apenas a última mensagem do usuário. Mensagens curtas dependentes de contexto anterior, como "sim" ou "esse", podem não gerar fato.
- "Segredo" significa material de credencial, como senha, token, chave, cookie ou string de conexão com credencial. Dados pessoais que não sejam segredos não são tratados por esta feature.
- O limite de 500 caracteres e a restrição a uma linha são defaults de segurança e podem ser ajustados em iteração futura.
- O esquecimento usa correspondência exata normalizada do texto do fato, não busca semântica; isso evita remoções acidentais.
- O assistente copia o texto do fato a partir do bloco de memórias já injetado no prompt; nenhum identificador de memória é exposto.
- A ferramenta fica disponível em todas as estratégias de chat existentes, inclusive refletidas.
- O aprendizado é best-effort: falhas são silenciosas para o usuário e não geram métrica ou alerta nesta iteração. Se o processo encerrar antes da gravação assíncrona, o fato pode ser perdido.
- A barreira determinística de segredos cobre padrões conhecidos de credencial e cadeias de alta entropia; casos ambíguos são tratados como não aprendizes, priorizando privacidade.
- O mesmo provedor de modelo já configurado para o chat é usado na avaliação de aprendizado.
- A feature não cria endpoints de gerenciamento de memória nem altera o contrato HTTP existente.
- Arena, bench e CLIs não participam do aprendizado nem da ferramenta de esquecimento.
- Não há autenticação de `userId`; o isolamento depende do valor informado pelo chamador, como na feature 008.
- O idioma do fato é preservado como o usuário expressou; não há tradução ou normalização linguística.
- Fatos aprendidos entram no recall existente e podem não ser injetados em turnos com similaridade abaixo de 0,3.
