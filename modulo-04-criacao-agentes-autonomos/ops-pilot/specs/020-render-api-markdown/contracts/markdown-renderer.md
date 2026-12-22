# Contrato — Renderizador de Markdown

**Feature**: `020-render-api-markdown`
**Módulo**: `web/src/lib/markdown.ts`

## Assinatura

```ts
export function renderMarkdown(content: string): string;
```

- Função pura, determinística, sem I/O, sem estado global mutável e sem acesso a DOM/relógio/rede.
- Entrada: texto bruto da resposta da API (potencialmente não confiável).
- Saída: string HTML segura para exibição via `v-html` em `MarkdownContent.vue`.
- Nunca lança exceção para Markdown malformado, vazio ou longo; degrada para texto legível.
- `content.trim() === ""` → retorna `""`.

## Configuração obrigatória do parser

- `html: false` — HTML bruto é escapado e nunca interpretado.
- `breaks: true` — quebras de linha simples viram `<br>`.
- `linkify: false` — URLs soltas não viram links automaticamente.
- `typographer: false` — sem substituições tipográficas.
- Tabelas GFM habilitadas (suporte nativo do parser configurado).
- Sem extensões que permitam HTML ou atributos arbitrários.

## Sintaxe suportada

| Entrada Markdown | Saída esperada |
|------------------|----------------|
| Parágrafos e linhas separadas por `\n` | `<p>` com `<br>` nas quebras simples |
| `#` até `######` | Títulos deslocados: `h1→h3`, `h2→h4`, `h3→h5`, `h4/h5/h6→h6` (abertura e fechamento) |
| `**forte**`, `*ênfase*` | `<strong>`, `<em>` |
| Listas `-`, `*`, `+` e `1.` incluindo aninhadas | `<ul>`, `<ol>`, `<li>` semânticos |
| `[texto](url)` | `<a href="...">` somente se URL passar na whitelist |
| `` `código` `` | `<code>` com conteúdo escapado |
| Bloco cercado por ``` ``` `` ou `~~~` | `<pre><code class="language-*">` com conteúdo literal escapado |
| `> citação` | `<blockquote>` com parágrafos internos |
| `---` / `***` | `<hr>` |
| Tabela GFM (`| a | b |`) | `<div class="markdown-content__table-scroll"><table>...</table></div>` com `thead`/`tbody`/`tr`/`th`/`td` |
| `![alt](url)` | Referência textual inerte e escapada (sem `<img>` e sem requisição remota) |

## Política de links

- Whitelist: apenas destinos `http://...`, `https://...` e `mailto:...` (case-insensitive; espaços/controles nas pontas removidos).
- `javascript:`, `data:`, `vbscript:`, `file:`, URLs relativas, vazias ou ofuscadas são rejeitadas e devem aparecer como texto sem `<a>`.
- Todo `<a>` renderizado recebe `target="_blank"` e `rel="noopener noreferrer"`.
- Link sem texto visível (`[](https://exemplo.com)`) deve receber nome acessível visível (por exemplo, o próprio destino como texto) — nunca um link vazio.
- O texto do link deve ser escapado; o `href` deve ser codificado pelo próprio parser/utilitário de escape.

## Segurança (proibições)

- Nenhum `<script>`, `<style>`, `<iframe>`, `<object>`, `<embed>`, `<svg>`, `<img>`, `<form>` ou tag HTML fornecida pela entrada pode aparecer como elemento no HTML de saída.
- Nenhum atributo `on*`, `style`, `srcdoc`, `formaction` ou similar pode ser emitido.
- Tags HTML de entrada devem aparecer escapadas (`&lt;...&gt;` ou equivalente) e permanecer visíveis como texto.
- Nenhuma URL fora da whitelist pode aparecer em `href` ou em atributo carregável.
- A saída não pode conter IDs/atributos que colidam com elementos da página (IDs não são gerados pelo renderizador).

## Conteúdo e limites

- Conteúdo bruto não é alterado; a função apenas transforma para apresentação.
- Conteúdo muito longo ou sem espaços deve ser renderizado sem exceção; a quebra/rolagem é responsabilidade do CSS do componente.
- Markdown malformado não pode ocultar o restante do texto nem retornar saída vazia quando há texto não vazio.

## Casos de teste mínimos (Vitest)

- Renderização de cada sintaxe suportada e de combinação texto + blocos.
- `content` vazio/só espaços → `""`.
- `<script>alert(1)</script>`, `<img src=x onerror=alert(1)>`, `<a href="javascript:...">` e HTML misturado: saída sem tags ativas/atributos de evento, texto escapado preservado.
- Links `javascript:`, `data:`, `vbscript:`, `JaVaScRiPt:`, `mailto:` e `https:`: bloqueio/aceitação conforme whitelist; links válidos com `target="_blank"` e `rel="noopener noreferrer"`.
- Imagem remota: saída sem `<img>` e sem URL em atributo carregável.
- Títulos: nenhum `h1`/`h2` na saída; níveis relativos preservados até `h6`.
- Tabela larga e bloco de código: contêiner/estrutura esperados (rolagem via CSS).
- Markdown malformado (cerca aberta, tabela incompleta, ênfase sem fechamento), texto simples com linhas e texto longo sem espaços.
- Determinismo: duas chamadas com a mesma entrada produzem saída idêntica; entradas diferentes não vazam formatação entre chamadas.
