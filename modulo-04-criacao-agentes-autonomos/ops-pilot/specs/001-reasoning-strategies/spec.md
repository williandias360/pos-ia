# Feature Specification: Núcleo de Raciocínio e Arena de Estratégias

**Feature Branch**: `001-reasoning-strategies`

**Created**: 2026-11-30

**Status**: Draft

**Input**: User description: "Núcleo de raciocínio do OpsPilot: interface comum ReasoningStrategy; fábrica única de modelo; ferramentas mock sobre store pré-populado com 5 serviços e 6 alertas (3 firing, 3 resolved); estratégias ReAct e Plan-and-Execute; limite de iterações e contagem de chamadas de LLM; arena para comparar estratégias; testes determinísticos de store e formatação de trace."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Executar uma estratégia sobre o cenário de plantão (Priority: P1)

Um plantonista submete um objetivo operacional (por exemplo, priorizar alertas em disparo e abrir incidentes críticos) e recebe uma resposta recomendada, o trace completo do raciocínio e as métricas da execução. Com isso, consegue auditar por que o agente tomou cada decisão e comparar o custo da execução.

**Why this priority**: É o núcleo de valor da feature. Sem uma execução auditável e com métricas, nenhuma estratégia pode ser avaliada ou usada em produção.

**Independent Test**: Popular o store com o cenário de demonstração, executar uma estratégia com um modelo determinístico de teste e verificar que a resposta, o trace ordenado e as métricas são retornados, sem depender de rede.

**Acceptance Scenarios**:

1. **Given** um store pré-populado com 5 serviços e 6 alertas (3 em disparo e 3 resolvidos), **When** uma estratégia é executada com o objetivo de priorizar alertas em disparo, **Then** o resultado contém resposta, trace e métricas, e o trace inclui ao menos uma ação com ferramenta e argumentos seguida da observação correspondente.
2. **Given** um limite de iterações configurado, **When** a estratégia atinge esse limite, **Then** a execução encerra sem ultrapassá-lo e a resposta informa que o limite foi atingido.
3. **Given** uma chamada de ferramenta inválida (por exemplo, resolver incidente inexistente), **When** a ferramenta responde com erro de domínio, **Then** o erro aparece como observação no trace e a execução termina de forma controlada, sem quebrar o processo.
4. **Given** configuração de modelo ausente ou inválida, **When** uma execução é solicitada, **Then** o sistema falha antes de qualquer chamada ao modelo ou ferramenta, com mensagem acionável.
5. **Given** qualquer execução concluída, **When** o trace é inspecionado, **Then** todos os eventos pertencem aos tipos permitidos e toda ação carrega ferramenta e argumentos.
6. **Given** o mesmo cenário semeado e as mesmas respostas de modelo gravadas, **When** o trace é formatado duas vezes, **Then** a saída é idêntica caractere a caractere.

---

### User Story 2 - Planejar e executar com replanejamento (Priority: P2)

Um operador escolhe a estratégia de planejamento e execução para objetivos que exigem várias etapas. O sistema cria um plano, executa uma etapa por vez usando as ferramentas disponíveis e revisa o que resta após cada etapa, encerrando quando não há mais trabalho.

**Why this priority**: Objetivos operacionais complexos se beneficiam de um plano explícito e de replanejamento, mas a estratégia iterativa já entrega valor sozinha.

**Independent Test**: Executar a estratégia com um modelo determinístico que devolve um plano de duas etapas e verificar a ordem dos eventos, a execução de uma etapa por iteração, a revisão do restante e o encerramento sem etapas pendentes.

**Acceptance Scenarios**:

1. **Given** um objetivo que exige múltiplas etapas, **When** a estratégia inicia, **Then** o planejador produz uma lista ordenada de passos e o trace registra o plano.
2. **Given** um plano com etapas pendentes, **When** o executor roda uma iteração, **Then** exatamente uma etapa é executada com as ferramentas disponíveis e o trace registra ação e observação.
3. **Given** uma etapa concluída, **When** o replanejador revisa o restante, **Then** ele mantém, revisa, acrescenta ou encerra as etapas, e essa decisão aparece no trace.
4. **Given** que não restam etapas, **When** o replanejador conclui, **Then** a execução encerra sem executar uma etapa extra.
5. **Given** que a oitava etapa termina e ainda restam passos, **When** o limite máximo é atingido, **Then** a execução encerra e informa que o plano não foi concluído.
6. **Given** que o planejador devolve saída estruturada inválida, **When** o sistema tenta interpretá-la, **Then** a execução falha com erro de domínio claro, sem iniciar um laço ilimitado.

---

### User Story 3 - Comparar estratégias na arena (Priority: P3)

Um desenvolvedor ou pesquisador executa uma ou mais estratégias sobre o mesmo objetivo e compara traces e métricas lado a lado, escolhendo quais estratégias rodar e qual limite de iterações aplicar.

**Why this priority**: A comparação é o instrumento de avaliação da feature, mas depende das estratégias já existirem.

**Independent Test**: Executar a arena com duas estratégias e um limite de iterações, usando modelo determinístico, e verificar que ambas recebem o mesmo objetivo e que traces e métricas de cada uma são impressos.

**Acceptance Scenarios**:

1. **Given** duas estratégias registradas, **When** a arena é executada com `--strategies react,plan-and-execute` e `--max-iterations 8`, **Then** as duas rodam sobre o mesmo objetivo e cada uma imprime seu trace e suas métricas.
2. **Given** que o parâmetro de estratégias é omitido, **When** a arena é executada, **Then** todas as estratégias registradas são executadas.
3. **Given** um nome de estratégia desconhecido, **When** a arena é executada, **Then** ela falha antes de iniciar qualquer execução e lista os nomes válidos.
4. **Given** um limite de iterações informado, **When** a arena executa qualquer estratégia, **Then** o mesmo limite é aplicado a todas.
5. **Given** uma execução concluída, **When** a saída da arena é lida, **Then** é possível identificar estratégia, resposta, trace e métricas sem consultar o código-fonte.

---

### User Story 4 - Semear o cenário de demonstração (Priority: P2)

Um desenvolvedor executa um script de seed para preparar um cenário conhecido de plantão com 5 serviços e 6 alertas variados, permitindo demonstrar e comparar estratégias de forma reproduzível.

**Why this priority**: O cenário determinístico é pré-requisito para demonstrações e para os testes da arena, embora a execução de uma estratégia já possa ser testada com dados injetados.

**Independent Test**: Executar o script de seed e verificar as contagens e os estados dos registros criados.

**Acceptance Scenarios**:

1. **Given** um ambiente vazio, **When** o script de seed é executado, **Then** existem exatamente 5 serviços e 6 alertas, sendo 3 em disparo e 3 resolvidos, com severidades variadas e cada alerta associado a um serviço existente.
2. **Given** um ambiente já semeado, **When** o script é executado novamente, **Then** o cenário volta ao mesmo estado basal, sem duplicar registros.
3. **Given** uma execução do seed, **When** ela termina, **Then** o script imprime um resumo com as contagens de serviços e alertas por estado.
4. **Given** a entrega da feature, **When** o seed é executado, **Then** a saída comprova as contagens esperadas e o cenário fica disponível para a arena.

### Edge Cases

- Filtro de status de alerta diferente de `firing` ou `resolved` deve ser rejeitado na fronteira, sem consultar o store.
- Não existir nenhum alerta em disparo: a estratégia deve concluir com resposta explícita, sem inventar alertas.
- Tentar resolver um incidente inexistente ou já resolvido: a ferramenta devolve erro de domínio observável no trace.
- Abrir incidente com serviço inexistente ou severidade fora do domínio: a ferramenta rejeita a entrada e registra a observação de erro.
- Modelo devolver plano vazio, passos duplicados ou JSON malformado: tratar como erro de domínio, sem executar passos inventados.
- Modelo devolver uma chamada de ferramenta repetida indefinidamente: o limite de iterações encerra a execução.
- Limite de iterações zero ou negativo: rejeitar na fronteira com mensagem clara.
- Falha de rede ou timeout do provedor de modelo: encerrar com erro controlado, preservando o trace do que já ocorreu.
- Trace vazio ou evento com conteúdo multilinha: a formatação deve continuar determinística e legível.
- Execuções concorrentes da arena não fazem parte do escopo desta versão.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST expor um contrato único de estratégia de raciocínio com nome e uma operação que recebe um objetivo e devolve resposta, trace e métricas.
- **FR-002**: O trace MUST ser uma sequência ordenada de eventos tipados como pensamento, ação, observação, plano, crítica e resposta; eventos de ação MUST carregar a ferramenta e os argumentos utilizados.
- **FR-003**: As métricas de toda execução MUST incluir a quantidade de chamadas ao modelo e a latência total em milissegundos.
- **FR-004**: O sistema MUST usar um único caminho compartilhado de configuração do modelo; nenhuma estratégia pode criar seu próprio cliente nem ler credenciais diretamente. A configuração MUST permitir trocar provedor/modelo por ambiente sem alterar código e MUST fixar amostragem determinística.
- **FR-005**: O sistema MUST oferecer exatamente três ferramentas de domínio: listar alertas por status, abrir incidente com título, serviço e severidade, e resolver incidente por identificador. Toda entrada de ferramenta MUST ser validada na fronteira e falhas previsíveis MUST virar erros de domínio observáveis no trace.
- **FR-006**: As ferramentas MUST operar sobre um store em memória pré-populado, e o mesmo conjunto de entidades MUST ter persistência relacional para o seed e para inspeção, sem que os testes de unidade dependam do banco.
- **FR-007**: A estratégia iterativa MUST usar o agente ReAct pré-construído sobre as ferramentas e MUST capturar o trace completo de pensamentos, ações e observações.
- **FR-008**: A estratégia de planejamento e execução MUST ser um grafo com planejador que produz passos estruturados, executor que roda um passo por iteração com as ferramentas e replanejador que revisa o restante após cada passo, encerrando quando não resta nada.
- **FR-009**: Toda estratégia MUST respeitar o limite de iterações configurado e MUST encerrar de forma controlada ao atingi-lo, informando que o limite foi alcançado.
- **FR-010**: Toda estratégia MUST contar cada chamada de modelo, incluindo as chamadas do planejador, do executor e do replanejador.
- **FR-011**: A estratégia de planejamento e execução MUST ter no máximo 8 passos, mesmo que o replanejador proponha mais.
- **FR-012**: A arena MUST executar uma ou mais estratégias sobre o mesmo objetivo, aceitar as opções de seleção de estratégias e limite de iterações, e imprimir o trace e as métricas de cada execução.
- **FR-013**: A arena MUST falhar rapidamente, antes de qualquer execução, quando receber estratégia desconhecida ou limite de iterações inválido, listando as opções válidas.
- **FR-014**: O seed MUST criar exatamente 5 serviços e 6 alertas, sendo 3 em disparo e 3 resolvidos, com severidades variadas e relacionamentos válidos.
- **FR-015**: O seed MUST ser determinístico e idempotente, restaurando o mesmo estado basal a cada execução, e MUST imprimir um resumo verificável das contagens.
- **FR-016**: O sistema MUST incluir testes determinísticos e sem rede para o store e para a formatação de trace.
- **FR-017**: A formatação de trace MUST ser estável, legível e capaz de lidar com trace vazio, eventos multilinha e argumentos estruturados.
- **FR-018**: O sistema MUST falhar antes de qualquer chamada ao modelo quando a configuração obrigatória estiver ausente ou inválida, com mensagem que indique o que corrigir.
- **FR-019**: O sistema MUST manter a lógica de domínio pura e concentrar entrada/saída nas bordas, sem que o núcleo de raciocínio dependa de HTTP ou CLI.
- **FR-020**: O sistema MUST NOT commitar segredos nem ler arquivos de ambiente durante a execução de testes ou comandos internos.

### Key Entities *(include if feature involves data)*

- **Serviço**: sistema monitorado, com identificador, nome e criticidade; é referenciado por alertas e incidentes.
- **Alerta**: sinal de monitoramento com identificador, serviço associado, título, severidade, estado (em disparo ou resolvido) e instante de criação/resolução.
- **Incidente**: ocorrência operacional aberta a partir de um alerta ou decisão do agente, com identificador, título, serviço, severidade, estado e instantes de abertura/resolução.
- **Objetivo de raciocínio**: entrada textual do operador que descreve o que deve ser alcançado, opcionalmente acompanhada de contexto operacional.
- **Evento de trace**: item ordenado do raciocínio, com tipo, conteúdo e, para ações, ferramenta e argumentos.
- **Métricas de execução**: quantidade de chamadas ao modelo e latência total.
- **Resultado de estratégia**: combinação de resposta final, trace e métricas.
- **Estratégia de raciocínio**: implementação nomeada do contrato comum, selecionável pela arena.
- **Cenário de seed**: conjunto determinístico de 5 serviços e 6 alertas usado para demonstração e comparação.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% das execuções concluídas retornam resposta, trace e métricas em uma única chamada ao contrato de estratégia.
- **SC-002**: 100% das execuções respeitam o limite de iterações configurado, sem nenhuma execução que o ultrapasse.
- **SC-003**: A estratégia de planejamento e execução nunca ultrapassa 8 passos em nenhuma execução, inclusive quando o replanejador propõe mais trabalho.
- **SC-004**: Toda execução do seed produz exatamente 5 serviços e 6 alertas, com 3 em disparo e 3 resolvidos, verificável pela saída do script.
- **SC-005**: Um único comando da arena compara duas ou mais estratégias sobre o mesmo objetivo e exibe trace e métricas de todas elas.
- **SC-006**: A suíte de testes de store e formatação de trace passa sem qualquer chamada de rede e produz o mesmo resultado em 10 execuções consecutivas.
- **SC-007**: 100% das ações registradas no trace possuem ferramenta, argumentos e uma observação correspondente.
- **SC-008**: A contagem de chamadas ao modelo coincide com as chamadas efetivamente realizadas em 100% dos testes com modelo instrumentado.
- **SC-009**: Configuração ausente, estratégia desconhecida ou limite inválido falham antes de qualquer chamada ao modelo, com mensagem que permite corrigir o problema.
- **SC-010**: Um leitor consegue identificar, na saída da arena, qual estratégia produziu cada resposta, trace e conjunto de métricas, sem consultar o código.
- **SC-011**: Reexecutar o seed restaura exatamente as mesmas contagens e identificadores do estado basal.

## Assumptions

- A stack obrigatória da constituição é usada na implementação: Node.js 24 LTS, TypeScript ESM estrito, zod, node:test via tsx, Express, Sequelize com Postgres, LangChain, LangGraph e o cliente OpenAI compatível.
- O provedor de modelo é o OpenRouter, configurado por `OPENROUTER_API_KEY` e `OPENROUTER_MODEL`, com temperatura 0 e URL base do OpenRouter. A ausência dessas variáveis impede execuções reais, mas não os testes determinísticos.
- O store em memória é a fonte usada pelas ferramentas e pela arena; o Postgres via Sequelize é a camada de persistência das mesmas entidades e recebe o seed. Os testes de unidade usam o store em memória e não exigem banco.
- "6 alertas variados - 3 firing, resolved" é interpretado como 3 alertas em disparo e 3 alertas resolvidos, com severidades variadas.
- O limite padrão de iterações é 8 e pode ser sobrescrito pela opção da arena; o limite máximo de passos do planejamento e execução é sempre 8.
- As estratégias disponíveis nesta versão são `react` e `plan-and-execute`; a arena executa todas quando nenhuma é selecionada.
- A entrada das estratégias é um objetivo em linguagem natural, sem necessidade de formulário estruturado.
- As execuções são de processo único; concorrência entre arenas e isolamento multi-tenant ficam fora do escopo desta versão.
- A resposta do modelo pode variar entre execuções reais; a comparabilidade determinística é garantida nos testes por modelo instrumentado e no seed por dados fixos.
- O script de seed é criado e executado na fase de implementação, conforme o fluxo da constituição (spec antes de código); esta especificação não executa código de produção.

## Dependencies

- Conta e chave do OpenRouter para execuções reais da arena; a suíte de testes não depende disso.
- Instância Postgres disponível para persistência e seed; o store em memória mantém a arena e os testes independentes do banco.
- Pacotes de LangChain/LangGraph e cliente compatível com OpenAI já previstos na stack obrigatória.
