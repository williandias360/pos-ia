# Feature Specification: Renderizar respostas da API em Markdown na war room

**Feature Branch**: `020-render-api-markdown`

**Created**: 2026-12-21

**Status**: Draft

**Input**: User description: "Renderize o retorno da API para que a visualização seja em markdown"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Visualizar respostas do copiloto como Markdown formatado (Priority: P1)

Ao receber uma resposta bem-sucedida da API na war room, o operador vê o conteúdo renderizado como Markdown — títulos, ênfase, listas, links, código, citações e tabelas — em vez da sintaxe Markdown crua. O mesmo vale para a resposta final exibida após a decisão em um cartão de aprovação.

**Why this priority**: É o objetivo central da entrega: tornar legíveis as respostas do copiloto que já chegam estruturadas em Markdown, sem exigir que o operador interprete delimitadores como `**`, `#`, `-` ou crases.

**Independent Test**: Enviar uma mensagem com uma API simulada que retorna um texto Markdown com os principais elementos e verificar que a mensagem do assistente é exibida com a formatação correspondente; repetir o fluxo de aprovação com uma resposta Markdown e confirmar o mesmo resultado.

**Acceptance Scenarios**:

1. **Given** a war room com uma conversa vazia, **When** o operador envia uma mensagem e a API retorna uma resposta com títulos, ênfase, listas, links, código inline, bloco de código, citação e tabela, **Then** a resposta do copiloto é exibida com os elementos formatados correspondentes e os delimitadores Markdown não aparecem como texto comum fora de blocos de código.
2. **Given** um cartão de ação aguardando aprovação, **When** o operador aprova ou nega e a API retorna uma resposta final em Markdown, **Then** a nova mensagem do copiloto é exibida com a mesma renderização Markdown.
3. **Given** uma resposta da API que mistura texto corrido e blocos Markdown, **When** ela é exibida, **Then** o conteúdo mantém a ordem original, com parágrafos e quebras de linha legíveis.
4. **Given** que o operador digitou uma mensagem contendo sintaxe Markdown, **When** a mensagem do operador é exibida, **Then** o texto aparece literalmente como digitado, sem ser interpretado como Markdown.

---

### User Story 2 - Renderizar conteúdo não confiável com segurança (Priority: P1)

O conteúdo das respostas vem de uma API/LLM e não deve ser confiado: ao renderizá-lo como Markdown, o operador continua protegido contra execução de scripts, HTML ativo e links maliciosos, sem perder o restante da resposta.

**Why this priority**: antes da feature o texto era exibido literalmente; transformar esse conteúdo em elementos visuais e clicáveis não pode introduzir execução de código nem navegação perigosa. Segurança é parte obrigatória do MVP.

**Independent Test**: Submeter respostas simuladas com HTML bruto, scripts, manipuladores de evento, links `javascript:`/`data:` e Markdown malformado e verificar que nada é executado, que nenhum link perigoso fica ativo e que o texto restante permanece visível e legível.

**Acceptance Scenarios**:

1. **Given** uma resposta contendo tags HTML, scripts ou atributos de evento, **When** ela é renderizada, **Then** nenhum script ou manipulador de evento é executado e o conteúdo permanece inerte e legível, sem comprometer o restante da mensagem.
2. **Given** uma resposta com links usando protocolos não seguros como `javascript:`, `data:` ou `vbscript:`, **When** o operador visualiza ou tenta acionar o link, **Then** nenhuma navegação ou execução ocorre; o conteúdo permanece inerte.
3. **Given** uma resposta com link `http`, `https` ou `mailto` válido, **When** o operador aciona o link, **Then** o destino correto é aberto; links externos abrem em nova aba/janela sem acesso à janela da aplicação.
4. **Given** uma resposta com Markdown malformado, cerca de código não fechada ou sequência muito longa sem espaços, **When** ela é renderizada, **Then** o conteúdo restante continua legível, sem erro visível, área em branco ou overflow horizontal da página.
5. **Given** uma resposta contendo sintaxe de imagem remota, **When** ela é renderizada, **Then** nenhum recurso remoto é carregado automaticamente e a referência permanece inerte ou legível como texto/link seguro.

---

### User Story 3 - Manter legibilidade e acessibilidade nos temas claro e escuro (Priority: P2)

Os blocos Markdown renderizados — especialmente listas, tabelas, citações e blocos de código — continuam legíveis, navegáveis por teclado e compatíveis com leitores de tela nos temas claro e escuro da war room.

**Why this priority**: a formatação só entrega valor se não quebrar layout, contraste ou acessibilidade; é uma camada de qualidade incremental sobre o conteúdo já renderizado.

**Independent Test**: Renderizar respostas com blocos de código extensos, tabelas largas e links; verificar contraste AA nos dois temas, foco visível nos links, semântica adequada e ausência de overflow da página em larguras estreitas e largas.

**Acceptance Scenarios**:

1. **Given** uma resposta renderizada nos temas claro e escuro, **When** o operador visualiza texto, links, código, citações e tabelas, **Then** o contraste atende AA e nenhum estado é comunicado apenas por cor.
2. **Given** uma resposta com títulos, listas, links e código, **When** ela é percorrida por teclado ou leitor de tela, **Then** os elementos são semânticos, os links são focáveis com foco visível e a hierarquia de títulos permanece subordinada ao contexto da página.
3. **Given** uma resposta com bloco de código longo ou tabela larga, **When** exibida em viewport estreito, **Then** o bloco rola horizontalmente ou se ajusta sem provocar overflow horizontal da página, e palavras longas quebram de forma legível.

---

### Edge Cases

- Resposta da API vazia ou apenas com espaços em branco: não deve gerar bloco visual quebrado, placeholder indevido ou erro.
- Resposta apenas com texto simples, sem sintaxe Markdown: deve continuar tão legível quanto antes, com quebras de linha preservadas.
- HTML bruto misturado a Markdown válido: o HTML deve permanecer inerte sem impedir a renderização do restante do Markdown.
- Código inline ou bloco de código contendo caracteres Markdown ou tags HTML: deve ser exibido literalmente dentro do bloco de código, sem ser interpretado.
- Listas aninhadas, tabelas largas, citações com múltiplos parágrafos e blocos de código com rolagem horizontal.
- Markdown malformado (cercas de código abertas, tabelas incompletas, ênfase sem fechamento): degradar para texto legível, sem travar ou ocultar conteúdo.
- Links com protocolos perigosos, links relativos, URLs longas e links sem texto significativo.
- Imagens remotas e outros recursos externos embutidos: não carregar automaticamente.
- Múltiplas mensagens do assistente na mesma conversa, incluindo respostas após aprovação: cada mensagem deve renderizar de forma independente, sem vazar formatação para as demais.
- Mensagens do operador, erros de API, avisos, estados de carregamento e o painel de raciocínio não devem ser convertidos para Markdown.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: A war room MUST exibir as respostas bem-sucedidas da API como Markdown renderizado, em vez de mostrar a sintaxe crua como texto comum.
- **FR-002**: A renderização MUST ser aplicada tanto à resposta direta do chat quanto à resposta final retornada após uma decisão de aprovação ou negação.
- **FR-003**: O renderizador MUST suportar, no mínimo, parágrafos e quebras de linha, títulos, ênfase, listas ordenadas e não ordenadas (incluindo aninhadas), links, código inline, blocos de código, citações, linhas horizontais e tabelas.
- **FR-004**: Mensagens do operador MUST permanecer em texto puro, exibindo qualquer sintaxe Markdown literalmente como digitada.
- **FR-005**: Conteúdo HTML bruto presente na resposta da API MUST ser tratado como inerte e não interpretado como elementos ativos da página; scripts e manipuladores de evento MUST NOT ser executados.
- **FR-006**: Links MUST ser ativados somente para protocolos seguros (no mínimo `http`, `https` e `mailto`); protocolos como `javascript:`, `data:` e `vbscript:` MUST NOT permitir navegação ou execução.
- **FR-007**: Links externos seguros MUST abrir em nova aba/janela sem conceder acesso à janela da aplicação e MUST ter nome acessível.
- **FR-008**: Markdown malformado ou não suportado MUST degradar para texto legível, sem erro não tratado, bloqueio da conversa ou perda do restante do conteúdo.
- **FR-009**: Imagens e recursos remotos referenciados na resposta MUST NOT ser carregados automaticamente.
- **FR-010**: O conteúdo renderizado MUST respeitar o layout da war room: texto longo deve quebrar, blocos de código e tabelas largas devem rolar ou se adaptar sem causar overflow horizontal da página.
- **FR-011**: A renderização MUST usar estrutura semântica e acessível, com contraste AA nos temas claro e escuro, foco visível em links e sem comunicar informações apenas por cor.
- **FR-012**: Títulos produzidos dentro de uma resposta MUST permanecer hierarquicamente subordinados ao título principal da página, sem competir com a hierarquia global.
- **FR-013**: O conteúdo bruto da resposta MUST permanecer inalterado na conversa; a renderização é apenas uma camada de apresentação e não modifica o texto retornado pela API.
- **FR-014**: Erros de API, avisos, estados de carregamento, mensagens do operador e o painel de raciocínio MUST manter sua apresentação atual em texto puro.
- **FR-015**: A feature MUST NOT alterar o contrato de resposta da API nem exigir mudanças no backend; o payload e o fluxo de conversa atuais permanecem compatíveis.

### Key Entities *(include if feature involves data)*

- **Resposta Markdown da API**: conteúdo textual retornado pelo copiloto em uma resposta bem-sucedida do chat ou como resultado de uma decisão de aprovação; é tratado como conteúdo não confiável e não é alterado pela renderização.
- **Mensagem do assistente renderizada**: representação visual da resposta da API na conversa, composta pelos elementos Markdown suportados, links seguros e blocos acessíveis; deriva da resposta original sem substituir seu conteúdo bruto.
- **Mensagem do operador**: texto digitado pelo operador na war room; permanece em texto puro e fora do escopo de renderização Markdown.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% das respostas de validação com os elementos Markdown suportados são exibidas com a formatação correspondente, sem delimitadores Markdown visíveis como texto comum fora de blocos de código.
- **SC-002**: 100% dos casos de teste com HTML ativo, scripts, manipuladores de evento ou links de protocolo inseguro resultam em zero execução de código e zero navegação perigosa.
- **SC-003**: 100% das mensagens do operador contendo sintaxe Markdown continuam sendo exibidas literalmente; erros, avisos e painel de raciocínio permanecem inalterados.
- **SC-004**: Respostas vazias, malformadas ou muito longas não causam erro não tratado, área em branco indevida nem overflow horizontal da página em larguras suportadas.
- **SC-005**: Todos os blocos renderizados passam nas verificações de acessibilidade da war room: contraste AA nos temas claro e escuro, foco visível em links, estrutura semântica e hierarquia de títulos subordinada à página.
- **SC-006**: 100% do conteúdo bruto das respostas permanece preservado na conversa, sem alteração do payload da API ou do fluxo de aprovação.

## Assumptions

- As respostas do copiloto podem conter Markdown gerado pelo modelo/API e devem ser tratadas como conteúdo não confiável.
- O escopo cobre Markdown textual, incluindo tabelas; HTML embutido não é suportado como marcação ativa e imagens remotas não são carregadas automaticamente.
- A renderização se aplica somente às respostas do assistente vindas da API; mensagens do operador, erros, avisos, carregamento e raciocínio continuam em texto puro.
- Não há streaming de respostas nesta feature: o Markdown é renderizado quando a resposta completa chega.
- Não há mudança no backend, no contrato da API, no formato do payload ou na persistência da conversa.
- As regras de UI da war room — temas claro/escuro, espaçamento em escala, acessibilidade e estados — continuam valendo para os elementos Markdown renderizados.
- Links externos seguros podem abrir em nova aba/janela; a ausência de acesso à janela da aplicação é um requisito de segurança, não uma preferência visual.
