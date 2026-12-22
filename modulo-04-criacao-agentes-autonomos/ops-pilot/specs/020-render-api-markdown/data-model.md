# Data Model — Renderizar respostas da API em Markdown

**Feature**: `020-render-api-markdown`
**Data**: 2026-12-21

Esta feature não adiciona persistência, entidades de banco ou novos campos na API. As entidades abaixo descrevem o dado existente e a transformação pura aplicada para exibição.

## 1. `MarkdownResponse` (resposta bruta da API)

Conteúdo textual retornado pelo copiloto e armazenado na mensagem do assistente.

| Campo | Tipo | Regras |
|-------|------|--------|
| `content` | string | Texto bruto de `ChatSuccess.answer` ou `ApprovalDecisionResponse.answer`; pode conter Markdown, texto simples ou conteúdo malformado; nunca é alterado pela renderização |
| `origin` | enum | `chat-success` (resposta direta do chat) ou `approval-result` (resposta final após aprovar/negar); ambos usam o mesmo renderizador |
| `trust` | constante | `untrusted`: conteúdo externo/gerado por LLM, sujeito a escaping e whitelist |
| `messageId` | string | Identificador do `AssistantChatItem` na conversa; usado apenas para chave/ordenação, não para o HTML |

### Regras de validação

- `content` MUST ser string; o schema `zod` já valida `answer` como string na fronteira do cliente.
- `content` vazio ou somente espaços MUST resultar em saída vazia de renderização (`""`), sem exceção nem placeholder.
- `content` MUST permanecer inalterado em `AssistantChatItem.content`; a renderização não substitui o dado original.
- `content` não pode originar HTML ativo, scripts, atributos de evento ou requisições automáticas de recursos remotos.

## 2. `RenderedMarkdown` (saída de apresentação)

Resultado puro de `renderMarkdown(content)` consumido por `MarkdownContent.vue`.

| Campo | Tipo | Regras |
|-------|------|--------|
| `html` | string | HTML seguro gerado a partir de `MarkdownResponse.content`; vazio quando o texto é vazio/só espaços |
| `empty` | booleano derivado | `true` quando `html === ""`; a UI não exibe bloco visual quebrado |
| tags permitidas | conjunto | Elementos gerados pelo Markdown suportado: `h3`–`h6`, `p`, `br`, `strong`, `em`, `ul`, `ol`, `li`, `a`, `code`, `pre`, `blockquote`, `hr`, `table`/`thead`/`tbody`/`tr`/`th`/`td` e contêiner de rolagem de tabela |
| atributos permitidos | conjunto | `href`, `target`, `rel`, `class` (apenas classes geradas pelo renderizador, como `language-*` e contêiner de tabela) |
| proibições | conjunto | Sem `<script>`, `<style>`, `<iframe>`, `<img>`, `<svg>`, atributos `on*`, `style`, `srcdoc` ou URLs fora da whitelist |

### Regras de transformação

- **Entrada vazia**: `content.trim() === ""` → `html = ""`.
- **HTML bruto**: tags HTML na entrada são escapadas e exibidas como texto; nunca viram elementos DOM ativos.
- **Links**: somente `http://`, `https://` e `mailto:` (case-insensitive, sem controles/espaços nas pontas) viram `<a>`; links externos recebem `target="_blank"` e `rel="noopener noreferrer"`; destinos inválidos permanecem como texto sem âncora; links sem texto visível recebem texto/nome acessível a partir do destino.
- **Imagens**: sintaxe `![alt](url)` não gera `<img>`; vira referência textual inerte e escapada (alt + URL), sem requisição remota.
- **Títulos**: `h1 → h3`, `h2 → h4`, `h3 → h5`, `h4/h5/h6 → h6`; nunca há `h1` ou `h2` no HTML da resposta.
- **Quebras de linha**: quebras simples dentro de parágrafo geram `<br>` (`breaks: true`), preservando texto simples.
- **Tabelas**: renderizadas semanticamente e envolvidas em contêiner com rolagem horizontal; `pre` também tem rolagem horizontal.
- **Malformado**: entrada incompleta (cerca aberta, tabela incompleta, ênfase sem fechamento) não lança exceção; o restante do texto é preservado em HTML legível.
- **Determinismo**: mesma entrada produz exatamente a mesma saída; a função não lê relógio, storage, rede nem estado global mutável.

### Transição

```text
MarkdownResponse.content (bruto, imutável)
        │  renderMarkdown(content) — função pura
        ▼
RenderedMarkdown.html (derivado, somente apresentação)
        │  v-html controlado em MarkdownContent.vue
        ▼
DOM da mensagem do assistente (MessageItem)
```

## 3. `OperatorMessage` (fora do escopo de renderização)

Mensagem digitada pelo operador (`UserChatItem`).

| Campo | Tipo | Regras |
|-------|------|--------|
| `content` | string | Exibido como texto puro em `<p>` com `white-space: pre-wrap`; sintaxe Markdown aparece literalmente, sem interpretação |
| `role` | constante | `user` |

- Erros de API, avisos, estados de carregamento e painel de raciocínio seguem o mesmo princípio: texto puro, sem passar por `renderMarkdown`.
- A resposta final após aprovação/negação não é exibida dentro do cartão de aprovação como Markdown; ela é adicionada como `AssistantChatItem` e segue a entidade `MarkdownResponse` + `RenderedMarkdown`.

## 4. Relacionamentos

- Um `AssistantChatItem` possui exatamente um `MarkdownResponse` (`content`) e, na apresentação, um `RenderedMarkdown` derivado.
- Várias mensagens do assistente na mesma conversa renderizam de forma independente; nenhum HTML ou estilo de uma mensagem altera as demais.
- `UserChatItem`, `ApprovalChatItem`, erros e trace não possuem relação de renderização Markdown.
