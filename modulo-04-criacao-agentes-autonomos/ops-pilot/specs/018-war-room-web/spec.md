# Feature Specification: War room web do OpsPilot

**Feature Branch**: `018-war-room-web`

**Created**: 2026-12-17

**Status**: Draft

**Input**: User description: "War room web/ (Vite+VueJs3+TS) com as instruções de design: chat -> /chat, com \"ver raciocínio\" abrindo o trace tipado. 202 vira cartão aprovar/negar; engrenagem com URL da API; base /opspilot/; CORS"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Conversar com o copiloto na war room (Priority: P1)

Um operador de plantão abre a war room em `/opspilot/`, digita uma mensagem e a envia ao `POST /chat`. A interface mostra o estado de carregamento, exibe a resposta do copiloto no histórico da conversa e mantém o encadeamento da conversa nos turnos seguintes.

**Why this priority**: O chat é o propósito central da war room: sem ele não há como acionar o copiloto pela interface.

**Independent Test**: Abrir a war room, enviar uma mensagem com a API apontando para um servidor de teste e verificar que a requisição vai para `/chat`, que a resposta aparece no histórico e que o `conversationId` retornado é reutilizado no turno seguinte.

**Acceptance Scenarios**:

1. **Given** a war room aberta com a API configurada, **When** o operador envia uma mensagem não vazia, **Then** a interface exibe estado de carregamento e faz `POST` para `/chat` com a mensagem.
2. **Given** uma resposta de sucesso do `/chat`, **When** a resposta chega, **Then** a resposta do copiloto é exibida no histórico e o estado de carregamento cessa.
3. **Given** uma conversa em andamento com `conversationId` conhecido, **When** o operador envia um novo turno, **Then** o `conversationId` é incluído na nova requisição.
4. **Given** o operador inicia uma nova conversa, **When** envia a próxima mensagem, **Then** o histórico anterior deixa de ser usado e nenhum `conversationId` antigo é enviado.
5. **Given** o campo de mensagem vazio ou só com espaços, **When** o operador tenta enviar, **Then** nenhuma requisição é feita e o campo indica o problema.

---

### User Story 2 - Ver o raciocínio da resposta em trace tipado (Priority: P1)

Para cada resposta do copiloto, o operador aciona "Ver raciocínio" e abre o trace completo daquela requisição, com os eventos na ordem original e os campos próprios de cada tipo de evento (pensamento, ação, observação, plano, crítica, rota, fallback, resposta).

**Why this priority**: A war room existe para dar transparência ao raciocínio do agente; sem o trace tipado a resposta é uma caixa-preta.

**Independent Test**: Obter respostas com trace contendo vários tipos de evento (e um tipo desconhecido), acionar "Ver raciocínio" e verificar que todos os eventos aparecem em ordem com seus campos legíveis e que o botão controla a abertura/fechamento acessivelmente.

**Acceptance Scenarios**:

1. **Given** uma resposta de assistente com trace, **When** o operador aciona "Ver raciocínio", **Then** o trace daquela resposta é exibido na ordem original, cada evento com seu tipo e `node`.
2. **Given** eventos dos tipos `thought`, `action`, `observation`, `plan`, `critique`, `route`, `fallback` e `answer`, **When** o trace é exibido, **Then** cada evento mostra os campos específicos do seu tipo de forma legível.
3. **Given** um evento de tipo desconhecido no trace, **When** o trace é exibido, **Then** o evento é mostrado de forma genérica sem quebrar a renderização.
4. **Given** uma resposta sem eventos de trace, **When** o operador aciona "Ver raciocínio", **Then** é exibido um estado vazio explicativo, e não uma área em branco ou erro.
5. **Given** o trace aberto, **When** o operador aciona novamente o controle, **Then** o trace é recolhido sem apagar a conversa ou a resposta.

---

### User Story 3 - Aprovar ou negar ação pendente (202) (Priority: P1)

Quando o `POST /chat` responde `202` (ação aguardando decisão humana), a resposta vira um cartão no histórico com a descrição da ação pendente e os controles "Aprovar" e "Negar". A decisão é enviada à API e o cartão reflete o andamento, o sucesso ou a falha.

**Why this priority**: Ações sensíveis não podem ser executadas sem decisão explícita do operador; o cartão é o ponto de controle humano na war room.

**Independent Test**: Simular um `202` no servidor de `/chat`, verificar o cartão com "Aprovar"/"Negar", acionar cada decisão, confirmar o envio único à API e os estados de sucesso e de erro com nova tentativa.

**Acceptance Scenarios**:

1. **Given** o `POST /chat` responde `202` com ação pendente, **When** a resposta chega, **Then** a war room exibe um cartão de aprovação com a descrição legível da ação e os botões "Aprovar" e "Negar".
2. **Given** o cartão pendente, **When** o operador escolhe "Aprovar", **Then** a decisão correspondente é enviada à API, os dois botões ficam indisponíveis durante o envio e o cartão exibe estado de processamento.
3. **Given** o cartão pendente, **When** o operador escolhe "Negar", **Then** a decisão correspondente é enviada e o cartão mostra o desfecho "Negado" quando concluída.
4. **Given** uma decisão concluída com sucesso que devolve resposta/trace, **When** o resultado chega, **Then** o cartão passa ao estado final e a resposta/trace é exibida no histórico com "Ver raciocínio" disponível.
5. **Given** uma falha no envio da decisão, **When** o erro retorna, **Then** o cartão mostra uma mensagem clara e permite tentar novamente, sem registrar a decisão como concluída.
6. **Given** um envio em andamento, **When** o operador clica repetidamente, **Then** apenas uma decisão é enviada para aquela aprovação.
7. **Given** uma resposta `202` malformada ou sem identificador/descrição de aprovação, **When** ela é recebida, **Then** a interface exibe um erro tratado sem travar a conversa.

---

### User Story 4 - Abrir a war room em `/opspilot/` com API cross-origin (Priority: P1)

A war room é publicada sob o prefixo `/opspilot/` e consegue chamar a API mesmo quando ela está em outra origem, com o backend autorizando as origens configuradas.

**Why this priority**: Sem o prefixo correto os assets não carregam e sem CORS a interface não consegue falar com a API em outra origem.

**Independent Test**: Servir o build em `/opspilot/`, abrir a página e verificar que todos os assets carregam sob o prefixo; no servidor HTTP, verificar preflight e requisições reais de origens permitidas e negadas.

**Acceptance Scenarios**:

1. **Given** o build publicado sob `/opspilot/`, **When** o navegador abre `/opspilot/`, **Then** a aplicação carrega com todos os assets referenciados sob `/opspilot/`, sem requisições 404 para recursos do app.
2. **Given** o frontend em uma origem diferente da API, **When** uma chamada `POST /chat` com `Content-Type: application/json` é feita a partir de uma origem permitida, **Then** o preflight `OPTIONS` e a resposta incluem os cabeçalhos CORS adequados.
3. **Given** uma origem não autorizada, **When** ela tenta chamar a API, **Then** a resposta não inclui `Access-Control-Allow-Origin` para aquela origem.
4. **Given** uma resposta de erro da API (ex.: `400`, `500`), **When** a origem é permitida, **Then** a resposta de erro também inclui os cabeçalhos CORS para que a interface possa lê-la.

---

### User Story 5 - Configurar a URL da API pela engrenagem (Priority: P2)

O operador aciona a engrenagem no cabeçalho, informa a URL base da API em um painel de configurações e passa a usar esse endereço nas próximas chamadas. A preferência sobrevive à recarga da página.

**Why this priority**: Permite apontar a war room para diferentes ambientes (local, homologação) sem recompilar o frontend, embora o app funcione com a URL padrão.

**Independent Test**: Abrir a engrenagem, salvar uma URL válida, recarregar a página e verificar que as requisições seguintes usam a nova URL; tentar salvar uma URL inválida e verificar que não é aceita.

**Acceptance Scenarios**:

1. **Given** a war room aberta, **When** o operador aciona a engrenagem, **Then** um painel de configurações acessível abre mostrando a URL da API atual.
2. **Given** uma URL base válida (`http`/`https`), **When** o operador salva, **Then** a URL é normalizada, persistida no navegador e usada nas próximas requisições sem recarregar a página.
3. **Given** uma URL inválida, vazia ou com formato não suportado, **When** o operador tenta salvar, **Then** a configuração não é alterada e o campo exibe o erro com `aria-invalid` e descrição associada.
4. **Given** o operador fecha ou cancela o painel sem salvar, **When** volta ao chat, **Then** a URL anterior permanece ativa.
5. **Given** a URL salva em uma sessão anterior, **When** a página é recarregada, **Then** a URL persistida continua sendo a ativa.
6. **Given** o operador escolhe restaurar o padrão, **When** confirma, **Then** a URL padrão volta a ser usada e persistida.

---

### Edge Cases

- Falha de rede, API indisponível, timeout de chat ou resposta sem JSON: mostrar erro compreensível, manter o texto digitado para reenvio e não exibir detalhes internos/stack trace.
- Erros de validação do `/chat` (`400` com issues), estratégia inválida (`422`), conversa inexistente (`404`), timeout (`504`), modelo indisponível (`503`) e erro interno (`500`): mapear para mensagens claras em português; quando a mensagem do servidor for segura, exibi-la.
- Envio duplo de mensagem: impedir novos envios enquanto uma requisição de chat está em andamento.
- Trace muito grande: o painel deve rolar/expandir sem quebrar o layout nem empurrar a conversa de forma incontrolável.
- Conteúdo da resposta/trace com HTML ou scripts: renderizar como texto, nunca executar marcação recebida da API.
- `202` sem dados mínimos ou com campos inesperados: mostrar erro tratado no cartão, sem travar a conversa; decisão não é enviada sem identificador de aprovação.
- Clique duplo, dupla aba ou decisão repetida: uma única decisão por cartão; após o estado final, os controles não reenviam.
- Decisão para aprovação já resolvida/expirada: mostrar o erro retornado e indicar que a ação não está mais pendente.
- URL da API com barras finais, espaços acidentais: normalizar; URL sem protocolo, `javascript:`, `file:` ou vazia: rejeitar.
- Mudança da URL da API com requisição em andamento: a requisição em voo mantém o endereço com que foi iniciada; as próximas usam o novo valor.
- Recarregar a página em `/opspilot/` (incluindo recursos com caminho): assets e aplicação continuam resolvendo sob o prefixo.
- Origem não permitida, preflight negado ou credenciais não suportadas: a interface mostra erro de comunicação tratado, sem expor detalhes de CORS ao operador.
- Tema claro/escuro do sistema, zoom, navegação apenas por teclado, leitor de tela e `prefers-reduced-motion`: todas as funções continuam operáveis e legíveis.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: A war room MUST ser uma aplicação web em `web/` usando Vite, Vue 3 e TypeScript, obedecendo às regras de interface de `web/AGENTS.md` (hierarquia, espaçamento em escala, estados, dark mode e acessibilidade).
- **FR-002**: A aplicação MUST ser publicada sob o caminho base `/opspilot/`, com todos os assets e referências do app resolvidos sob esse prefixo; abrir `/opspilot/` MUST carregar o app sem recursos 404.
- **FR-003**: A interface de chat MUST enviar a mensagem do operador via `POST <url-da-api>/chat` com JSON contendo `message` e, nos turnos seguintes da mesma conversa, o `conversationId` retornado pela API; MUST exibir as mensagens no histórico e permitir iniciar uma nova conversa.
- **FR-004**: A interface MUST impedir o envio de mensagem vazia ou só com espaços e MUST bloquear novo envio enquanto houver requisição de chat em andamento.
- **FR-005**: Durante o envio MUST ser exibido estado de carregamento acessível (`aria-busy`, texto/indicador visível) sem tela em branco nem salto de layout, preservando o texto digitado em caso de erro.
- **FR-006**: Falhas de comunicação, timeout ou respostas de erro da API MUST ser exibidas como mensagem clara em português, sem stack trace, dados internos ou segredos; falhas transitórias MUST oferecer nova tentativa.
- **FR-007**: Cada resposta de assistente MUST oferecer o controle "Ver raciocínio", que abre e fecha o trace tipado daquela requisição, preservando a ordem original dos eventos e a conversa.
- **FR-008**: O trace MUST ser modelado como união tipada dos eventos suportados — `thought` (`content`), `action` (`tool`, `args`, `content`), `observation` (`content`, `tool`), `plan` (`steps`, `content`), `critique` (`content`), `route` (`route`, `reason`, `source`), `fallback` (`from`, `to`) e `answer` (`content`) — sempre exibindo `node` e os campos do tipo; tipos desconhecidos MUST ser exibidos genericamente sem quebrar a tela.
- **FR-009**: Trace ausente ou vazio MUST exibir um estado vazio explicativo; conteúdo de resposta, trace, argumentos e descrições MUST ser renderizado como texto, nunca como HTML executável.
- **FR-010**: Quando `POST /chat` responder `202`, a interface MUST criar um cartão de aprovação no histórico com a descrição legível da ação pendente e os controles "Aprovar" e "Negar"; respostas `202` sem os dados mínimos de aprovação MUST virar erro tratado sem travar a conversa.
- **FR-011**: "Aprovar" e "Negar" MUST enviar a decisão correspondente à API segundo o contrato de aprovação, desabilitar ambos os controles enquanto o envio está em andamento, impedir envios duplicados e exibir o desfecho "Aprovado"/"Negado" no cartão.
- **FR-012**: Se o envio da decisão falhar, o cartão MUST exibir erro claro, permitir nova tentativa e não marcar a decisão como concluída; após o estado final, o cartão não MUST reenviar decisão.
- **FR-013**: Quando a decisão concluída devolver resposta/trace da ação, a interface MUST exibi-los no histórico com o mesmo controle "Ver raciocínio" das respostas normais.
- **FR-014**: A engrenagem no cabeçalho MUST abrir um painel de configurações acessível com a URL da API atual, campo editável, salvar, cancelar/fechar e restaurar padrão.
- **FR-015**: A URL da API MUST ser validada como URL absoluta `http` ou `https`, normalizada (espaços removidos, sem barra final sobrando); entrada inválida MUST ser rejeitada com erro inline associado ao campo (`aria-invalid`, `aria-describedby`) e sem alterar a configuração ativa.
- **FR-016**: A URL da API salva MUST ser persistida no navegador, sobreviver à recarga e ser usada nas próximas chamadas sem recarregar a página; fechar/cancelar sem salvar MUST manter a URL anterior.
- **FR-017**: O backend HTTP MUST aplicar CORS para as origens configuradas por ambiente, respondendo ao preflight `OPTIONS` (`204`) e autorizando os métodos e cabeçalhos usados pela war room (`Content-Type`, `X-Request-Id`), inclusive nas respostas de erro; origens fora da lista MUST NOT receber `Access-Control-Allow-Origin`.
- **FR-018**: A interface MUST usar sempre a URL da API configurada nas chamadas de chat e de aprovação, tratando falhas de CORS/rede como erros de comunicação legíveis.
- **FR-019**: Todos os componentes de dados da war room MUST prever estados de carregamento, vazio, erro e sucesso; a interface MUST suportar tema claro/escuro (`prefers-color-scheme`) com contraste AA, HTML semântico, operação apenas por teclado, foco visível, nomes acessíveis, regiões vivas para status/erros, `prefers-reduced-motion`, alvos de toque adequados e layout utilizável a partir de 360 px sem rolagem horizontal.
- **FR-020**: Painéis/diálogos (configurações, abertura de raciocínio) MUST gerenciar foco de forma acessível (entrar ao abrir, retornar ao gatilho ao fechar; `Escape` fecha o painel) e o controle "Ver raciocínio" MUST expor estado expandido/recolhido ao leitor de tela.

### Key Entities *(include if feature involves data)*

- **Mensagem da conversa**: item do histórico local com papel (operador/assistente), conteúdo, estado (enviando, sucesso, erro, pendente de aprovação, decisão em andamento, resolvida) e vínculo ao `requestId`.
- **Evento de trace tipado**: evento do trace de uma resposta, com `node`, tipo e campos específicos do tipo; mantém a ordem original e admite tipos futuros desconhecidos.
- **Aprovação pendente**: ação retornada em um `202`, com identificador, descrição legível, decisão possível (aprovar/negar) e estado (pendente, enviando, aprovada, negada, erro).
- **Configuração da API**: URL base ativa, valor padrão, origem da preferência (salva no navegador) e estado de validação.
- **Resposta de `/chat`**: resultado de sucesso (`answer`, `trace`, `metrics`, `conversationId`, `requestId`), pendência de aprovação (`202`) ou erro com status/código/mensagem.
- **Origem CORS permitida**: origem autorizada por configuração de ambiente a chamar a API cross-origin.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% das mensagens válidas enviadas pelo chat disparam `POST` para o `/chat` da URL configurada e resultam em resposta exibida, cartão de aprovação ou erro tratado, sem tela travada.
- **SC-002**: 100% das respostas com trace exibem, ao acionar "Ver raciocínio", todos os eventos na ordem original com os campos do tipo e suporte a tipos desconhecidos.
- **SC-003**: 100% das respostas `202` com dados de aprovação renderizam cartão com "Aprovar" e "Negar"; cada decisão é enviada no máximo uma vez por acionamento e o desfecho (ou erro com nova tentativa) é refletido no cartão.
- **SC-004**: 100% das URLs válidas salvas persistem após recarga e passam a ser usadas na chamada seguinte; 100% das URLs inválidas são rejeitadas sem alterar a configuração ativa.
- **SC-005**: 100% dos assets da war room carregam sob `/opspilot/` sem requisições 404 de recursos do app.
- **SC-006**: 100% das requisições e preflights de origens permitidas recebem cabeçalhos CORS adequados, inclusive em respostas de erro; 100% das origens fora da lista não recebem `Access-Control-Allow-Origin`.
- **SC-007**: Os fluxos principais (enviar mensagem, ver/ocultar raciocínio, aprovar, negar, abrir/salvar/cancelar configuração) são 100% operáveis apenas por teclado, com nomes acessíveis, foco visível e contraste AA (4,5:1 texto normal / 3:1 texto grande e controles) nos temas claro e escuro.
- **SC-008**: 0% de execução de HTML/script recebido em respostas, traces ou descrições de aprovação; 100% desse conteúdo é exibido como texto.
- **SC-009**: A interface não apresenta rolagem horizontal em largura de 360 px e mantém todos os estados de carregamento/vazio/erro/sucesso visíveis nos componentes de dados.

## Assumptions

- As regras de design obrigatórias para `web/**` estão em `web/AGENTS.md` e valem para todos os componentes da war room; os textos da interface são em português (pt-BR).
- A war room é uma aplicação de página única publicada em `/opspilot/` (build Vite com `base: "/opspilot/"`), sem roteamento além do prefixo; o ambiente de produção serve o build nesse caminho.
- A URL padrão da API pode ser definida no build por variável de ambiente (`VITE_API_URL`, com fallback local `http://localhost:3000`); a sobreposição feita pela engrenagem fica somente no navegador, sem tokens/segredos nem autenticação.
- A conversa ativa é mantida em memória na página (recarregar limpa o histórico local); a continuidade no servidor usa `conversationId` devolvido pelo `/chat`. Ofertas de estratégia/reflexão e `userId` não fazem parte desta interface; o chat envia `message` e `conversationId`.
- Contrato assumido para aprovação: o `POST /chat` responde `202` com `requestId` e `approval: { id, description }` (opcionalmente `trace`/`metrics`); a decisão é enviada em `POST <url-da-api>/approvals/:id` com `{ "decision": "approve" | "deny" }`. O gatilho de negócio que exige aprovação e a continuidade da ação após a decisão pertencem ao backend e ficam fora desta feature; a war room MUST tratar o `202` quando ele for emitido.
- CORS no backend usa lista de origens permitidas configurável por ambiente (`OPSPILOT_CORS_ORIGINS`), com padrões locais de desenvolvimento (`http://localhost:5173`, `http://127.0.0.1:5173` e portas de preview equivalentes); sem cookies/credenciais e sem `Access-Control-Allow-Origin: *` quando credenciais estiverem em uso.
- Os tipos de evento do trace espelham a união `TraceEvent` atual do domínio (`thought`, `action`, `observation`, `plan`, `critique`, `route`, `fallback`, `answer`) e a interface é tolerante a novos tipos/campos.
- O servidor de desenvolvimento do frontend e a API podem estar em origens diferentes; o preflight de `OPTIONS` e os cabeçalhos de requisição usados pela interface são respondidos pela API.
