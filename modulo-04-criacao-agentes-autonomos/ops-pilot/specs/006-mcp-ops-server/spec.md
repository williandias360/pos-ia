# Feature Specification: Servidor MCP do OpsPilot

**Feature Branch**: `006-mcp-ops-server`

**Created**: 2026-12-07

**Status**: Draft

**Input**: User description: "MCP server do OpsPilot: src/mcp/server.ts com @modelcontextprotocol/sdk, transport stdio, exponto list_alerts, open_incident e resolve_incident - reutilizando o mesmo OpsStore e os mesmos schemas zod das tools existentes (uma única fonte de verdade). Nome do server: opspilot. Script npm: mcp = \"tsx src/mcp/server.ts\" (se precisar de env, alterar o script e carregar elas antes). REGRA CRÍTICA: nenhum console.log no server - no stdio o stdout é o canal do protocolo; diagnóstico vai para o stderr. Test: sobre o server e valida o list de tools"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Descobrir as ferramentas operacionais pelo MCP (Priority: P1)

Como pessoa que opera o plantão com um cliente compatível com MCP, quero conectar o servidor `opspilot` e listar suas ferramentas, para saber exatamente quais ações operacionais estão disponíveis e com quais parâmetros chamá-las.

**Why this priority**: Sem descoberta de ferramentas o servidor não tem utilidade; listar corretamente o contrato é a base para qualquer cliente MCP invocar o plantão.

**Independent Test**: Iniciar o servidor em modo de teste, completar a inicialização MCP e solicitar a lista de ferramentas; verificar que aparecem exatamente `list_alerts`, `open_incident` e `resolve_incident`, com descrição e contrato de entrada utilizáveis por um cliente.

**Acceptance Scenarios**:

1. **Given** o servidor `opspilot` iniciado, **When** um cliente completa a inicialização e pede a lista de ferramentas, **Then** recebe exatamente três ferramentas: `list_alerts`, `open_incident` e `resolve_incident`.
2. **Given** a lista de ferramentas recebida, **When** o cliente inspeciona `list_alerts`, **Then** encontra o parâmetro obrigatório `status` com os valores `firing`, `resolved` e `all`.
3. **Given** a lista de ferramentas recebida, **When** o cliente inspeciona `open_incident`, **Then** encontra os parâmetros `title`, `service` e `severity`, com os valores de severidade `low`, `medium`, `high` e `critical`.
4. **Given** a lista de ferramentas recebida, **When** o cliente inspeciona `resolve_incident`, **Then** encontra o parâmetro obrigatório `id`.
5. **Given** a lista de ferramentas recebida, **When** o cliente procura ferramentas fora do escopo, **Then** não encontra `list_incidents`, `consultar_runbook` nem `check_provider_status`.

---

### User Story 2 - Executar o plantão com os mesmos dados e regras (Priority: P2)

Como plantonista, quero listar alertas, abrir incidentes e resolver incidentes pelo MCP, para operar o plantão a partir de um cliente externo sem duplicar regras nem divergir do que o agente já faz.

**Why this priority**: É o valor operacional do servidor: expor as ações reais do plantão com o mesmo comportamento, os mesmos dados e as mesmas validações das ferramentas existentes.

**Independent Test**: Com uma base de plantão conhecida, chamar cada uma das três ferramentas pelo MCP e comparar os resultados com os mesmos chamados feitos pelas ferramentas existentes do agente: mesmos filtros, mesmas mensagens de erro e mesmo estado resultante.

**Acceptance Scenarios**:

1. **Given** alertas em estados `firing` e `resolved`, **When** `list_alerts` é chamada com `status=firing`, `status=resolved` ou `status=all`, **Then** o resultado contém os alertas correspondentes ao filtro, exatamente como pela ferramenta existente.
2. **Given** um serviço existente, **When** `open_incident` é chamada com `title`, `service` e `severity` válidos, **Then** um incidente é aberto no mesmo armazenamento operacional usado pelo agente e o resultado informa o incidente criado.
3. **Given** um incidente aberto, **When** `resolve_incident` é chamada com o `id` correto, **Then** o incidente passa a `resolved` no mesmo armazenamento e o resultado informa o incidente resolvido.
4. **Given** um serviço inexistente, **When** `open_incident` é chamada, **Then** o resultado reporta o erro de serviço não encontrado, sem abrir incidente.
5. **Given** um incidente já resolvido, **When** `resolve_incident` é chamada novamente, **Then** o resultado reporta que o incidente já está resolvido, sem alterar o estado.
6. **Given** duas chamadas consecutivas no mesmo servidor, **When** a segunda depende do efeito da primeira, **Then** o estado atualizado é visível na segunda chamada.

---

### User Story 3 - Operar com segurança no canal de comunicação (Priority: P3)

Como responsável pela integração, quero que o servidor nunca escreva nada além do protocolo no canal de saída e que falhas de diagnóstico apareçam apenas no canal de erro, para que o cliente MCP não perca a conexão nem receba respostas corrompidas.

**Why this priority**: Um único texto indevido no canal de saída quebra o protocolo e derruba a sessão; a separação entre canal de protocolo e diagnóstico é uma condição de operação, não um detalhe.

**Independent Test**: Capturar separadamente a saída padrão e a saída de erro do processo durante inicialização, listagem, chamadas bem-sucedidas, chamadas inválidas e falha de inicialização do armazenamento; verificar que a saída padrão contém apenas mensagens do protocolo e que todo diagnóstico aparece na saída de erro.

**Acceptance Scenarios**:

1. **Given** o servidor iniciando, **When** a saída padrão é inspecionada, **Then** ela contém apenas mensagens do protocolo MCP, nunca texto de diagnóstico, log ou aviso.
2. **Given** uma falha de inicialização do armazenamento, **When** o servidor não consegue operar, **Then** a falha é reportada na saída de erro e o processo encerra de forma não silenciosa, sem escrever diagnóstico na saída padrão.
3. **Given** uma chamada com argumentos inválidos, **When** a ferramenta é invocada, **Then** o erro é devolvido como resposta da ferramenta e o servidor continua atendendo novas chamadas.
4. **Given** uma ferramenta inexistente, **When** o cliente a solicita, **Then** o servidor responde com erro de ferramenta desconhecida, sem cair.
5. **Given** o servidor em execução, **When** o cliente encerra a conexão, **Then** o processo finaliza de forma limpa, sem erros não tratados na saída de erro.
6. **Given** o servidor iniciado pelo script de execução, **When** variáveis de ambiente são necessárias, **Then** elas são carregadas antes de o servidor abrir o armazenamento.

---

### Edge Cases

- Cliente pede a lista antes da inicialização: o servidor segue o protocolo e não responde fora de ordem.
- `list_alerts` sem `status`: a validação de fronteira rejeita a entrada, pois o parâmetro é obrigatório.
- `list_alerts` com `status` fora de `firing`, `resolved` e `all`: a entrada é rejeitada antes de consultar o armazenamento.
- `open_incident` com `title` vazio, muito longo, `service` inexistente ou `severity` fora do enum: a entrada é rejeitada com erro legível e nada é criado.
- `resolve_incident` com `id` vazio, inexistente ou já resolvido: o resultado reporta o erro correspondente, sem alterar o estado.
- Armazenamento indisponível ou caminho inválido: a inicialização falha com diagnóstico na saída de erro.
- Duas chamadas simultâneas: cada uma recebe sua própria resposta e o servidor não mistura resultados.
- Cliente fecha a conexão no meio de uma operação: o processo encerra sem deixar recursos pendentes.
- Texto de diagnóstico acidental: nunca vai para a saída padrão, apenas para a saída de erro.
- Nenhuma variável de ambiente definida: o servidor usa o comportamento padrão do armazenamento local, sem exigir segredo.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST oferecer um servidor MCP chamado `opspilot`, acessível por transporte de entrada e saída padrão (stdio).
- **FR-002**: O servidor MUST expor exatamente as ferramentas `list_alerts`, `open_incident` e `resolve_incident`; nenhuma outra ferramenta do agente MUST ser exposta nesta entrega.
- **FR-003**: A lista de ferramentas MUST ser descobrível por um cliente MCP após a inicialização, com nome, descrição e contrato de entrada de cada ferramenta.
- **FR-004**: O contrato de entrada de `list_alerts` MUST exigir `status` com os valores `firing`, `resolved` e `all`.
- **FR-005**: O contrato de entrada de `open_incident` MUST exigir `title`, `service` e `severity`, com `severity` limitada a `low`, `medium`, `high` e `critical`.
- **FR-006**: O contrato de entrada de `resolve_incident` MUST exigir `id`.
- **FR-007**: Os contratos de entrada expostos pelo servidor MUST ser os mesmos já usados pelas ferramentas existentes do agente, sem definição duplicada ou divergente.
- **FR-008**: As três ferramentas MUST operar sobre o mesmo armazenamento operacional do OpsPilot usado pelo agente, compartilhando estado e persistência.
- **FR-009**: Para o mesmo estado do armazenamento, cada ferramenta MUST produzir o mesmo resultado observável da ferramenta equivalente já existente, incluindo formato de sucesso e de erro.
- **FR-010**: Entradas inválidas MUST ser rejeitadas na fronteira antes de qualquer acesso ao armazenamento, e o erro MUST ser devolvido como resposta da ferramenta.
- **FR-011**: Falhas previsíveis de domínio MUST ser traduzidas em resultados de erro estáveis, sem encerrar o servidor.
- **FR-012**: O servidor MUST NOT escrever qualquer texto de diagnóstico, log ou aviso na saída padrão; toda saída padrão MUST conter apenas mensagens do protocolo MCP.
- **FR-013**: Todo diagnóstico, aviso ou erro de inicialização MUST ser escrito na saída de erro.
- **FR-014**: Uma falha de inicialização do armazenamento MUST ser reportada na saída de erro e MUST resultar em encerramento não silencioso do processo.
- **FR-015**: O servidor MUST atender chamadas repetidas e simultâneas no mesmo processo, sem misturar respostas nem reutilizar estado indevidamente.
- **FR-016**: O encerramento da conexão pelo cliente MUST finalizar o processo de forma limpa, sem erros não tratados.
- **FR-017**: O projeto MUST oferecer um comando de execução `npm run mcp` que inicia o servidor MCP.
- **FR-018**: O comando de execução MUST carregar as variáveis de ambiente necessárias antes de iniciar o servidor, incluindo as do arquivo local quando existir, sem imprimir seu conteúdo.
- **FR-019**: O servidor MUST funcionar sem exigir autenticação ou segredo adicional além da configuração já usada pelo armazenamento operacional.
- **FR-020**: A suíte de testes MUST validar a inicialização do servidor e a lista de ferramentas exposta, incluindo nomes, quantidade e contratos de entrada, sem depender de um cliente externo real.
- **FR-021**: Os testes MUST validar que a saída padrão permanece livre de diagnóstico durante inicialização e chamadas.
- **FR-022**: O servidor MUST NOT ler nem expor segredos; a configuração de ambiente é carregada apenas em tempo de execução.

### Key Entities

- **Servidor MCP `opspilot`**: processo que fala o protocolo MCP por stdio e expõe as ferramentas operacionais do plantão.
- **Cliente MCP**: aplicação externa que inicia o servidor, descobre ferramentas e invoca operações.
- **Ferramenta exposta**: contrato composto por nome, descrição, parâmetros de entrada e comportamento de saída; nesta entrega existem exatamente três.
- **Armazenamento operacional**: fonte única de serviços, alertas, incidentes e runbooks compartilhada com o agente existente.
- **Alerta**: registro de monitoramento com estado `firing` ou `resolved`.
- **Incidente**: registro operacional com estado `open` ou `resolved`, severidade e serviço associado.
- **Resposta da ferramenta**: resultado de sucesso com o dado operacional ou resultado de erro com código e mensagem estáveis.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Um cliente MCP compatível consegue iniciar o servidor e obter a lista completa de ferramentas em menos de 5 segundos em condições normais.
- **SC-002**: 100% das listagens de ferramentas retornam exatamente três ferramentas, com os nomes `list_alerts`, `open_incident` e `resolve_incident`.
- **SC-003**: 100% dos contratos de entrada expostos são idênticos aos das ferramentas existentes do agente, sem divergência de campos, obrigatoriedade ou valores permitidos.
- **SC-004**: 100% das chamadas equivalentes produzem o mesmo resultado observável das ferramentas existentes para o mesmo estado do armazenamento.
- **SC-005**: Zero bytes de diagnóstico, log ou aviso aparecem na saída padrão durante inicialização, listagem, chamadas válidas e chamadas inválidas.
- **SC-006**: 100% dos diagnósticos e falhas de inicialização aparecem na saída de erro.
- **SC-007**: 100% das entradas inválidas testadas resultam em erro de ferramenta legível, sem encerrar o servidor e sem alterar o armazenamento.
- **SC-008**: 100% dos testes do servidor passam sem exigir cliente MCP externo, rede ou banco tradicional.
- **SC-009**: O comando `npm run mcp` inicia o servidor e permite completar a inicialização do protocolo sem passo manual adicional.

## Assumptions

- O cliente MCP é responsável por iniciar o processo do servidor e gerenciar o ciclo de vida da conexão stdio.
- As ferramentas expostas são exatamente as três pedidas; `list_incidents`, `consultar_runbook` e `check_provider_status` ficam fora desta entrega.
- O servidor reutiliza a mesma fábrica de armazenamento do restante do OpsPilot e, portanto, o mesmo banco SQLite local configurado por `OPSPILOT_DB`.
- "Mesma fonte de verdade" significa que os schemas de entrada são importados das definições já usadas pelas ferramentas do agente, e não reescritos no servidor.
- Os resultados das ferramentas seguem o mesmo formato observável das ferramentas existentes, incluindo o envelope de sucesso e de erro.
- As descrições das ferramentas seguem o português e o estilo já usados no projeto, preservando a orientação de quando usar e quando não usar.
- O transporte suportado nesta entrega é apenas stdio; transporte HTTP, SSE ou WebSocket fica fora de escopo.
- O servidor é local ao processo que o inicia; não há autenticação, autorização por usuário nem exposição de rede.
- As variáveis de ambiente necessárias já existem para o restante do projeto e são carregadas em tempo de execução, nunca lidas ou impressas pelos testes.
- O SDK de MCP ainda não faz parte das dependências do projeto e será adicionado na fase de planejamento.
- A suíte de testes usa um armazenamento determinístico e um transporte em memória ou equivalente, sem abrir um cliente externo real.

## Out of Scope

- Expor `list_incidents`, `consultar_runbook` ou `check_provider_status` pelo MCP.
- Transportes remotos (HTTP, SSE, WebSocket) ou exposição do servidor na rede.
- Autenticação, autorização por usuário, multiusuário ou auditoria de chamadas.
- Interface gráfica, painel web ou CLI interativa para o servidor MCP.
- Alteração das regras de negócio, schemas ou armazenamento existentes.
- Cache, histórico de chamadas ou métricas de uso do servidor.
- Notificações, alertas automáticos ou abertura automática de incidentes a partir do MCP.
