# Contrato — Integração e apresentação na war room

**Feature**: `020-render-api-markdown`
**Componentes**: `web/src/components/MarkdownContent.vue`, `web/src/components/MessageItem.vue`

## `MarkdownContent.vue`

- **Props**: `content: string` (obrigatória).
- **Renderização**: calcula `renderMarkdown(props.content)` de forma derivada (sem mutar a prop) e aplica o HTML seguro em um contêiner com `class="markdown-content"` usando `v-html`.
- **Ponto único de `v-html`**: o componente é o único lugar da war room autorizado a usar `v-html`, e somente com a saída de `renderMarkdown`.
- **Conteúdo vazio**: quando `renderMarkdown` retorna `""`, o contêiner não deve exibir placeholder, texto de erro ou bloco visual quebrado.
- **Sem eventos/estado**: não emite eventos, não acessa API, storage ou estado global.
- **Estilos (scoped com `:deep`)**:
  - Layout em coluna com `gap` usando tokens de espaçamento (`--space-*`), `min-width: 0` e `overflow-wrap: anywhere`.
  - Títulos (`h3`–`h6`) com hierarquia visual distinta usando tokens de tipografia; parágrafos e listas com espaçamento em escala.
  - Links usando `--color-accent` e foco global visível (`:focus-visible`), sem depender apenas de cor para identificar links (sublinhado ou equivalente).
  - `code` com `--font-family-mono`, fundo/borda por tokens (`--color-surface-muted`, `--color-border`), contraste AA.
  - `pre` com `overflow-x: auto` e `max-width: 100%`, sem quebrar o layout.
  - `blockquote` com borda/realce usando tokens semânticos.
  - Tabela dentro de `.markdown-content__table-scroll` com `overflow-x: auto` e `max-width: 100%`; tabela com bordas/padding em tokens, sem overflow da página.
  - Nenhuma cor `hex`/`rgb` fixa; nenhuma animação nova.
- **Acessibilidade**: HTML semântico (títulos, listas, tabelas, links, código); foco visível; contraste AA em claro/escuro; nenhum `aria-hidden` em conteúdo informativo; links com nome acessível.

## `MessageItem.vue`

- **Mensagem do operador (`role === "user"`)**: continua em `<p class="message__content">{{ user.content }}</p>` com `white-space: pre-wrap`; sintaxe Markdown não é interpretada.
- **Mensagem do assistente (`role === "assistant"`)**: o conteúdo é exibido via `<MarkdownContent :content="assistant.content" />` (dentro do bloco de conteúdo da mensagem), preservando o `article` com `aria-label="Resposta do copiloto"`, botão "Ver raciocínio"/"Ocultar raciocínio" e `TracePanel`.
- **Resposta após aprovação/negação**: como `chat-state.ts` adiciona um `AssistantChatItem` com `response.answer`, a renderização Markdown ocorre automaticamente pelo mesmo caminho; nenhuma alteração em `chat-state.ts` ou em `ApprovalCard.vue`.
- **Erros, avisos, carregamento, cartão de aprovação e trace**: permanecem em texto puro/apresentação atual; não usam `MarkdownContent`.

## Fluxo de dados

```text
API (answer string)
  → api-client/zod (inalterado)
  → chat-state: AssistantChatItem.content (inalterado)
  → MessageItem (assistant)
  → MarkdownContent(content)
  → renderMarkdown(content)
  → div.markdown-content[v-html] (HTML seguro)
```

## Critérios de aceitação da integração

1. Dada uma resposta de chat com Markdown, o DOM da mensagem do assistente contém os elementos formatados (`h3`–`h6`, `strong`, `ul`/`ol`, `a`, `code`, `pre`, `blockquote`, tabela) e não contém os delimitadores crus fora de código.
2. Dada uma resposta de aprovação com Markdown, a nova mensagem do assistente é renderizada com os mesmos elementos.
3. Dada uma mensagem do operador com `**negrito**` e `# título`, o texto aparece literalmente em `<p>` (sem `<strong>`/`<h3>`).
4. Dada uma resposta com `<script>`/`onerror`/`javascript:`, o DOM não contém `script`, atributos `on*` nem `a[href^="javascript:"]`; o restante do texto permanece visível.
5. Dada uma resposta com `![alt](https://exemplo.com/x.png)`, não existe `<img>` no DOM.
6. Dado conteúdo vazio/só espaços, o componente não gera HTML de conteúdo; a mensagem continua sem erro ou placeholder indevido.
7. Erros de API, avisos, status de carregamento e painel de raciocínio permanecem com o texto e classes atuais.
8. O conteúdo bruto em `AssistantChatItem.content` continua idêntico ao retornado pela API; nenhum estado novo é persistido.
