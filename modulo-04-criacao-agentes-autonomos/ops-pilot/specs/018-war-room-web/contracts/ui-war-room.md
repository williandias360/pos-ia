# Contrato de UI — War room web (`/opspilot/`)

**Feature**: `018-war-room-web`
**Data**: 2026-12-17
**Regras de design obrigatórias**: `web/AGENTS.md`

## 1. Entrada e publicação

- URL de entrada: `/opspilot/` (build Vite com `base: "/opspilot/"`).
- Todos os assets do app (`/opspilot/assets/...`) e o próprio app resolvem sob o prefixo; nenhum recurso do app é buscado na raiz `/`.
- Tela única, em português (pt-BR), sem rolagem horizontal a partir de 360 px de largura.
- Layout: `header` com título, ação "Nova conversa" e engrenagem; `main` com histórico e compositor; diálogo modal de configurações quando aberto.

## 2. Componentes e estados

### 2.1 Header (`AppHeader.vue`)

- Título visível "OpsPilot — War room" (ou equivalente claro).
- Botão "Nova conversa": desabilitado enquanto há requisição de chat em andamento; limpa histórico e `conversationId`.
- Botão de engrenagem (ícone SVG decorativo com `aria-hidden="true"`): nome acessível "Configurar URL da API", `aria-haspopup="dialog"`, `aria-expanded` refletindo o diálogo; ao abrir o diálogo, foco vai para o campo; ao fechar, retorna à engrenagem.

### 2.2 Chat (`ChatPanel.vue`, `MessageItem.vue`, `ChatComposer.vue`)

- **Vazio**: mensagem explicativa ("Envie uma mensagem para conversar com o copiloto do plantão.") e nenhuma área em branco.
- **Carregando**: indicador visível + `role="status"`/`aria-busy="true"` no painel; layout estável; compositor bloqueado contra envio duplicado.
- **Mensagens**: lista cronológica; mensagem do operador e resposta do assistente distinguíveis por posição/estrutura e rótulo acessível (não só por cor).
- **Compositor**: `<form>` com `<label>` associado ao campo de mensagem, `textarea`/`input` e botão "Enviar"; envio vazio/só espaços não dispara requisição e exibe erro junto ao campo (`aria-invalid="true"`, `aria-describedby` apontando para a mensagem); Enter com modificador ou botão envia (definir comportamento sem capturar Shift+Enter).
- **Erro de chat**: região `role="alert"` com mensagem amigável (nunca stack trace) e botão "Tentar novamente"; rascunho preservado no campo; erro some ao iniciar novo envio com sucesso.
- **Nova conversa** remove histórico e não reutiliza `conversationId` anterior.

### 2.3 "Ver raciocínio" e trace (`TracePanel.vue`, `TraceEventItem.vue`)

- Todo item de assistente (resposta `200` e resultado de decisão com `answer`) tem botão "Ver raciocínio" com `aria-expanded` e `aria-controls` apontando para o painel correspondente.
- O painel exibe os eventos do trace na ordem original em lista ordenada (`<ol>`), cada item com tipo, `node` e campos próprios do tipo (ver `data-model.md`, seção 1).
- Tipos desconhecidos são exibidos genericamente (tipo, `node`, campos textuais/JSON seguro) sem quebrar o restante.
- Trace vazio/ausente exibe estado vazio explicativo ("Nenhum evento de raciocínio registrado para esta resposta.").
- Abrir/fechar é operável por teclado e não descarta a conversa; todo conteúdo é texto (sem `v-html`/`innerHTML`).

### 2.4 Cartão de aprovação (`ApprovalCard.vue`, para `202`)

- Renderizado no histórico como `article` com rótulo/heading "Ação aguardando aprovação" e a `description` recebida em texto.
- Estado pendente: botões "Aprovar" (ação primária) e "Negar" (secundária/destrutiva), com hierarquia visual distinta e nomes acessíveis.
- Estado enviando: ambos os botões `disabled` + indicador/"Enviando…" em região viva; cliques repetidos ignorados.
- Estado final: rótulo visível "Aprovado" ou "Negado" (não apenas cor); botões removidos/desabilitados; se houver `answer`, nova mensagem de assistente é exibida com "Ver raciocínio".
- Estado de erro: `role="alert"` com mensagem clara e botão "Tentar novamente" que reenvia a mesma decisão; não marca como concluído.
- `202` malformado não cria cartão acionável: exibe erro tratado na conversa.

### 2.5 Configurações (`SettingsDialog.vue`)

- Aberto pela engrenagem; estrutura de diálogo modal acessível (`role="dialog"`, `aria-modal="true"`, `aria-labelledby`).
- Campo rotulado "URL da API" exibindo a URL ativa; botões "Salvar", "Cancelar"/"Fechar" e "Restaurar padrão".
- Validação inline com `aria-invalid`/`aria-describedby`; URL inválida não é salva e o valor ativo permanece.
- Salvar URL válida aplica imediatamente às próximas chamadas, persiste em `localStorage` e fecha o diálogo; recarregar mantém a URL.
- Cancelar/Fechar/Escape descarta a edição e mantém a URL ativa; foco preso dentro do diálogo enquanto aberto e devolvido à engrenagem ao fechar; Tab percorre os controles em ordem visível.

## 3. Design e acessibilidade (`web/AGENTS.md`)

- **Hierarquia**: uma ação primária por contexto (Enviar no compositor, Aprovar no cartão, Salvar no diálogo); no máximo 3 níveis tipográficos por bloco; agrupamento por espaço; ordem do DOM = ordem visual/leitura.
- **Espaçamento em escala**: apenas tokens `--space-1..8` (4, 8, 12, 16, 24, 32, 48, 64 px); preferir `gap` em flex/grid; sem valores mágicos/margens negativas.
- **Dark mode**: tokens semânticos definidos para claro e escuro via `@media (prefers-color-scheme: dark)`; sem cores fixas em componentes; contraste AA (4,5:1 texto normal, 3:1 texto grande/ícones/controles).
- **Estados**: todo componente de dados cobre loading/vazio/erro/sucesso; loading preserva layout (`aria-busy`); erro nunca expõe detalhes internos.
- **Acessibilidade**: HTML semântico (`button`, `label`, `form`, `main`, `header`, `ol`); `:focus-visible` em todos os interativos; foco gerenciado no diálogo; ícones decorativos `aria-hidden` e ícones clicáveis com `aria-label`; status/erros em regiões vivas (`role="status"`/`role="alert"`); cor nunca é único indicador; `prefers-reduced-motion` respeitado; alvos de toque ≥ 44×44 px; teclado cobre todos os fluxos.

## 4. Persistência e segurança no navegador

- Único dado persistido: URL da API em `localStorage` (`opspilot.war-room.api-url`), sem tokens, cookies ou credenciais.
- Conteúdo da API (resposta, trace, descrição) nunca é interpretado como HTML.
- Falha de `localStorage` não deve impedir o uso em memória; mensagem discreta pode informar que a preferência não foi persistida.
