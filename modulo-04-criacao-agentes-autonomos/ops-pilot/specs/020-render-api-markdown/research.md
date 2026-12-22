# Research — Renderizar respostas da API em Markdown

**Feature**: `020-render-api-markdown`
**Data**: 2026-12-21

## Decisões

### 1. Biblioteca de renderização

- **Decisão**: usar `markdown-it@^15.2.0` no pacote `web/` (dependência de runtime, ESM e tipos incluídos).
- **Motivo**: implementação consolidada de CommonMark/GFM, com opção `html: false` que escapa HTML bruto por padrão, suporte nativo a tabelas e listas aninhadas, extensível por regras de renderer para links, imagens e títulos. A versão 15.2.0 é a atual no npm, inclui declarações TypeScript e exporta build ESM compatível com Vite/Vitest.
- **Alternativas consideradas**:
  - `marked` + `DOMPurify`: exigiria duas dependências e sanitização separada, pois `marked` permite HTML bruto por padrão; mais superfície de configuração para o mesmo resultado.
  - Renderizador próprio com regex/parser caseiro: não cobriria CommonMark/GFM de forma confiável, teria risco elevado de XSS e de regressões em Markdown malformado.
  - Renderizar texto puro: não atende ao objetivo da feature.

### 2. Configuração segura do parser

- **Decisão**: instanciar `MarkdownIt` com `{ html: false, breaks: true, linkify: false, typographer: false }`.
- **Motivo**:
  - `html: false`: tags HTML na resposta da API são escapadas e exibidas como texto inerte, cumprindo FR-005 sem sanitizador adicional.
  - `breaks: true`: quebras de linha simples viram `<br>`, preservando a leitura de respostas simples e o comportamento atual de `white-space: pre-wrap`.
  - `linkify: false`: evita transformar URLs soltas em links automáticos fora do controle explícito de Markdown.
  - `typographer: false`: mantém o texto literal, sem substituições tipográficas inesperadas.
- **Alternativas consideradas**: `html: true` + sanitizador (mais complexo e arriscado); `breaks: false` (perderia quebras de linha simples, regressão em relação ao texto puro atual).

### 3. Política de links e proteção contra protocolos perigosos

- **Decisão**: substituir `validateLink` para aceitar somente URLs que comecem com `http://`, `https://` ou `mailto:` (case-insensitive, após remover espaços/controles nas pontas); no renderer de `link_open`, definir `target="_blank"` e `rel="noopener noreferrer"` para todos os links renderizados. Links cujo destino não passe na whitelist são exibidos como texto Markdown literal (sem `<a>`). Links sem texto visível recebem o destino como texto/nome acessível.
- **Motivo**: atende FR-006/FR-007 e SC-002; evita `javascript:`, `data:`, `vbscript:` e variações ofuscadas; links externos não recebem acesso à janela da aplicação. A whitelist é mais restritiva que a validação padrão e explícita no contrato.
- **Alternativas consideradas**: aceitar apenas a validação padrão do `markdown-it` (permite URLs relativas e `data:` de imagem em alguns casos; menos restritivo que a spec); abrir links na mesma aba (contraria o requisito de segurança de abrir externo em nova aba/janela); sanitizar HTML depois (desnecessário com whitelist).

### 4. Imagens remotas inertes

- **Decisão**: sobrescrever a regra de renderização de `image` para não emitir `<img>`. A referência é exibida como texto inerte e escapado com o texto alternativo e a URL (por exemplo, `[Imagem: alt] (url)`), sem requisição de rede.
- **Motivo**: FR-009 e edge case de imagens remotas; evita rastreamento/carregamento automático e mantém a informação legível. A spec explicitamente coloca imagens fora do carregamento automático.
- **Alternativas consideradas**: renderizar `<img>` com `loading="lazy"` (ainda faria requisição remota); remover a sintaxe silenciosamente (perderia informação).

### 5. Hierarquia de títulos

- **Decisão**: deslocar os títulos Markdown para baixo na hierarquia da página: `h1 → h3`, `h2 → h4`, `h3 → h5`, `h4/h5/h6 → h6`, tanto na abertura quanto no fechamento dos tokens de heading.
- **Motivo**: FR-012/SC-005; a página já tem `h1` (cabeçalho) e `h2` (região de conversa), então títulos da resposta devem começar em `h3` e nunca competir com a hierarquia global, preservando a ordem relativa até o limite de `h6`.
- **Alternativas consideradas**: deixar `h1`–`h6` originais (quebra a hierarquia e acessibilidade); converter todos em `<h3>` (perde a hierarquia relativa); remover marcação de títulos (perde semântica).

### 6. Componente e integração na UI

- **Decisão**: criar `web/src/components/MarkdownContent.vue` com prop `content: string`, `computed(() => renderMarkdown(props.content))` e `<div class="markdown-content" v-html="renderedHtml" />`. Em `MessageItem.vue`, usar `<MarkdownContent>` somente para `assistant.content`; manter `<p class="message__content">{{ user.content }}</p>` para o operador. A resposta de aprovação já vira `AssistantChatItem` em `chat-state.ts` e é renderizada pelo mesmo componente, sem mudança de estado.
- **Motivo**: isola o único ponto de `v-html` em um componente com contrato de saída segura; mantém mensagens do operador e demais áreas em texto puro (FR-004/FR-014); não duplica lógica no fluxo de aprovação. `chat-state.ts`, `api-schemas.ts` e backend permanecem intocados.
- **Alternativas consideradas**: renderizar Markdown dentro de `MessageItem` diretamente (mistura apresentação e regras de segurança); aplicar Markdown a todas as mensagens (contraria FR-004); renderizar no `chat-state` (misturaria domínio/estado com apresentação e guardaria HTML em estado).

### 7. Estilos, responsividade e acessibilidade

- **Decisão**: estilizar `.markdown-content` com `:deep()` em `MarkdownContent.vue` usando exclusivamente tokens existentes (`--space-*`, `--font-family-mono`, `--font-size-*`, `--color-*`, `--radius-*`). Layout em coluna com `gap: var(--space-3)`; `min-width: 0` e `overflow-wrap: anywhere`; `pre` e tabelas com contêiner de rolagem horizontal (`overflow-x: auto`); links herdam `--color-accent` e `:focus-visible` global; sem cores fixas. Envolver tabelas em um contêiner de rolagem no renderer (`table_open`/`table_close`) para evitar overflow da página.
- **Motivo**: atende FR-010/FR-011 e `web/AGENTS.md`; reutiliza tokens já validados em claro/escuro (contraste AA), mantém acessibilidade de tabelas (`table`, `thead`, `tbody`, `th`, `td` preservados) e evita overflow em viewports estreitos. Nenhuma animação nova, portanto `prefers-reduced-motion` permanece atendido.
- **Alternativas consideradas**: `display: block` em `table` (pode prejudicar semântica/leitores de tela); cores hardcoded (violaria dark mode/AGENTS); estilos globais em `base.css` (menos isolados e com maior risco de colisão).

### 8. Testes e validação

- **Decisão**: criar `web/src/tests/markdown.test.ts` para `renderMarkdown` (sintaxe suportada, HTML bruto inerte, protocolos bloqueados, links seguros/protegidos, imagens inertes, títulos deslocados, vazio, malformado, texto longo, determinismo) e `web/src/tests/markdown-content.test.ts` montando `MessageItem`/App com fixtures para resposta direta, resposta após aprovação, mensagem do operador literal, conteúdo vazio e ausência de elementos ativos no DOM. Validar com `typecheck`, `test` do web e da raiz, `build` web e inspeção manual de `quickstart.md` em claro/escuro e viewport estreito.
- **Motivo**: cobre FRs e SCs de forma offline, sem rede/backend real; testes de renderer puro localizam falhas de segurança/sintaxe e testes de componente confirmam a integração e a não regressão do fluxo de chat/aprovação.
- **Alternativas consideradas**: apenas testes E2E manuais (não protegem contra regressão de XSS/link); testes dependentes de API real (instáveis e fora do padrão offline do projeto); adicionar biblioteca de sanitização/testes de snapshot (desnecessário para o escopo).

### 9. Compatibilidade com deploy e build

- **Decisão**: adicionar `markdown-it` em `dependencies` de `web/package.json` e atualizar `web/package-lock.json`; manter `web/vite.config.ts` e o workflow `.github/workflows/deploy-web.yml` inalterados. O build do Pages já roda `npm ci` no pacote `web/`, que instalará a nova dependência a partir do lockfile.
- **Motivo**: garante build reproduzível no CI e no Pages sem alterar base `/opspilot/` nem permissões do workflow. O bundle estático continua apenas em `web/dist`.
- **Alternativas consideradas**: carregar Markdown via CDN (quebra CSP/offline, adiciona dependência de rede e risco de supply chain); vendorizar código no repositório (difícil manutenção/atualização).

## Riscos e mitigação

- **XSS via HTML bruto ou link malicioso** → `html: false`, whitelist de protocolos, testes com `<script>`, atributos de evento, `javascript:`, `data:`, `vbscript:` e variações de caixa/espaços.
- **Imagens remotas carregando automaticamente** → renderer de `image` customizado sem `<img>`; teste verifica ausência de `<img>` e de requisição.
- **Perda de legibilidade de texto simples/quebras de linha** → `breaks: true`; teste de texto com linhas simples.
- **Tabelas/código causando overflow em telas estreitas** → contêiner de rolagem horizontal e `min-width: 0`; validação manual no quickstart e classes testáveis.
- **Títulos da resposta competindo com a página** → deslocamento para `h3`–`h6`; teste garante ausência de `h1`/`h2` no HTML da resposta.
- **Regressão no fluxo de aprovação ou mensagens do operador** → testes de integração com `MessageItem`/App e fixture de decisão de aprovação; `chat-state.ts` não é alterado.
- **Dependência desatualizada ou lockfile divergente** → `npm install` no pacote `web/` atualiza `package-lock.json`; CI usa `npm ci` e falha se divergente.
