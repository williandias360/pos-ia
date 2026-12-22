import { describe, expect, test } from "vitest";
import { renderMarkdown } from "../lib/markdown.js";

describe("renderMarkdown — contrato base", () => {
  test("retorna string vazia para entrada vazia ou só espaços", () => {
    expect(renderMarkdown("")).toBe("");
    expect(renderMarkdown("   \n\t  ")).toBe("");
  });

  test("preserva texto simples multilinha com parágrafos e quebras", () => {
    const html = renderMarkdown("Primeira linha\nSegunda linha");

    expect(html).toContain("<p>");
    expect(html).toContain("Primeira linha<br>");
    expect(html).toContain("Segunda linha</p>");
  });

  test("é determinística e não vaza formatação entre chamadas", () => {
    const input = "**forte** e `código`";

    expect(renderMarkdown(input)).toBe(renderMarkdown(input));
    expect(renderMarkdown("# Título")).toContain("Título");
    expect(renderMarkdown("texto simples")).not.toContain("Título");
  });
});

describe("renderMarkdown — sintaxe suportada (US1)", () => {
  test("renderiza parágrafos, ênfase, listas, links, código, citação, linha horizontal e tabela", () => {
    const source = [
      "## Resumo",
      "",
      "Texto **forte** e *ênfase*.",
      "",
      "- item um",
      "  - subitem",
      "",
      "1. primeiro",
      "2. segundo",
      "",
      "[Runbook](https://exemplo.com/runbook) e [HTTP](http://exemplo.com).",
      "",
      "Código inline: `checkout`.",
      "",
      "```ts",
      "const x = 1;",
      "```",
      "",
      "> Atenção operacional",
      "",
      "---",
      "",
      "| Serviço | Status |",
      "| --- | --- |",
      "| checkout | degradado |",
    ].join("\n");

    const html = renderMarkdown(source);

    expect(html).toContain("<strong>forte</strong>");
    expect(html).toContain("<em>ênfase</em>");
    expect(html).toContain("<ul>");
    expect(html).toContain("<ol>");
    expect(html).toContain("item um");
    expect(html).toContain("subitem");
    expect(html).toContain('href="https://exemplo.com/runbook"');
    expect(html).toContain('href="http://exemplo.com"');
    expect(html).toContain("<code>checkout</code>");
    expect(html).toContain('<pre><code class="language-ts">');
    expect(html).toContain("const x = 1;");
    expect(html).toContain("<blockquote>");
    expect(html).toContain("Atenção operacional");
    expect(html).toMatch(/<hr\s*\/?>/);
    expect(html).toContain("<table>");
    expect(html).toContain("<thead>");
    expect(html).toContain("<tbody>");
    expect(html).toContain("<td>checkout</td>");
    expect(html).toContain("<td>degradado</td>");
    expect(html).not.toContain('## Resumo');
  });

  test("mantém a ordem original entre texto e blocos Markdown", () => {
    const html = renderMarkdown("Antes\n\n- item\n\nDepois");

    expect(html.indexOf("Antes")).toBeGreaterThanOrEqual(0);
    expect(html.indexOf("Antes")).toBeLessThan(html.indexOf("<ul>"));
    expect(html.indexOf("<ul>")).toBeLessThan(html.indexOf("Depois"));
  });

  test("não exibe delimitadores Markdown crus fora de blocos de código", () => {
    const html = renderMarkdown(
      "**forte** e *ênfase* e [link](https://exemplo.com)",
    );

    expect(html).not.toContain("**forte**");
    expect(html).not.toContain("*ênfase*");
    expect(html).not.toContain("](https://exemplo.com)");
  });
});

describe("renderMarkdown — segurança (US2)", () => {
  test("HTML bruto permanece inerte e escapado", () => {
    const html = renderMarkdown(
      [
        '<script>alert("xss")</script>',
        "",
        '<img src="https://exemplo.com/tracker.png" onerror="alert(1)">',
        "",
        '<iframe src="https://exemplo.com"></iframe>',
        "",
        '<svg onload="alert(1)"></svg>',
      ].join("\n"),
    );

    expect(html).not.toMatch(
      /<(?:script|img|iframe|svg|style|object|embed|form)\b/i,
    );
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&lt;img");
    expect(html).toContain("tracker.png");
    expect(html).not.toMatch(/<[^>]*\son[a-z]+\s*=/i);
  });

  test("bloqueia protocolos perigosos e URLs sem esquema seguro", () => {
    const sources = [
      "[clique](javascript:alert(1))",
      "[clique](JaVaScRiPt:alert(1))",
      "[clique](data:text/html,alert(1))",
      "[clique](vbscript:msgbox(1))",
      "[clique](file:///etc/passwd)",
      "[clique](/relativo)",
      "[clique](//exemplo.com)",
      "[clique](< javascript:alert(1) >)",
      "[clique](java\tscript:alert(1))",
      "[clique](javascript&#58;alert(1))",
    ];

    for (const source of sources) {
      const html = renderMarkdown(source);

      expect(html, source).not.toContain("<a");
      expect(html, source).not.toContain("href=");
      expect(html, source).toContain("clique");
    }
  });

  test("links seguros recebem proteção externa e não expõem title", () => {
    const html = renderMarkdown(
      [
        "[HTTPS](https://exemplo.com/runbook)",
        "[HTTP](http://exemplo.com)",
        "[Email](mailto:ops@example.com)",
        "[Com título](https://exemplo.com/titulo \"Título\")",
      ].join("\n\n"),
    );

    const anchors = html.match(/<a\b[^>]*>/g) ?? [];

    expect(anchors).toHaveLength(4);
    expect(html).toContain('href="https://exemplo.com/runbook"');
    expect(html).toContain('href="http://exemplo.com"');
    expect(html).toContain('href="mailto:ops@example.com"');

    for (const anchor of anchors) {
      expect(anchor).toContain('target="_blank"');
      expect(anchor).toContain('rel="noopener noreferrer"');
    }

    expect(html).not.toMatch(/\stitle\s*=/i);
  });

  test("link sem texto visível recebe nome acessível com o destino", () => {
    for (const source of [
      "[](https://exemplo.com/runbook)",
      "[   ](https://exemplo.com/runbook)",
    ]) {
      const html = renderMarkdown(source);
      const match = html.match(/<a\b[^>]*>(.*?)<\/a>/s);

      expect(match, source).not.toBeNull();
      expect(match?.[1].trim()).toBe("https://exemplo.com/runbook");
    }
  });

  test("imagens remotas não geram img nem atributo carregável", () => {
    const html = renderMarkdown(
      "![Gráfico de erro](https://exemplo.com/tracker.png)",
    );
    const unsafeImage = renderMarkdown(
      "![Perigosa](javascript:alert(1))",
    );

    expect(html).not.toMatch(/<img\b/i);
    expect(html).not.toMatch(/<(?:source|iframe|object|embed)\b/i);
    expect(html).not.toMatch(/\ssrc\s*=/i);
    expect(html).toContain("Gráfico de erro");
    expect(html).toContain("https://exemplo.com/tracker.png");
    expect(unsafeImage).not.toMatch(/<img\b/i);
    expect(unsafeImage).not.toMatch(/\ssrc\s*=/i);
  });

  test("Markdown malformado e texto longo degradam sem exceção", () => {
    const cases: Array<[string, string]> = [
      ["```js\nconst x = 1", "const x = 1"],
      ["| a | b |\n| --- |\n| 1 |", "a"],
      ["**sem fechamento e *também*", "sem fechamento"],
      ["<div>aberto sem fechar", "aberto sem fechar"],
    ];

    for (const [source, expected] of cases) {
      expect(() => renderMarkdown(source), source).not.toThrow();
      const html = renderMarkdown(source);

      expect(html.length, source).toBeGreaterThan(0);
      expect(html, source).toContain(expected);
    }

    const long = "x".repeat(5000);
    expect(() => renderMarkdown(long)).not.toThrow();
    expect(renderMarkdown(long)).toContain(long);
  });

  test("tabelas alinhadas não emitem atributos style", () => {
    const html = renderMarkdown(
      "| A | B |\n| :--- | :---: |\n| 1 | 2 |",
    );

    expect(html).not.toMatch(/\sstyle\s*=/i);
    expect(html).toContain("<table>");
  });
});

describe("renderMarkdown — estrutura e acessibilidade (US3)", () => {
  test("desloca títulos para níveis subordinados sem h1 ou h2", () => {
    const html = renderMarkdown(
      [
        "# Um",
        "## Dois",
        "### Três",
        "#### Quatro",
        "##### Cinco",
        "###### Seis",
      ].join("\n\n"),
    );

    expect(html).toContain("<h3>Um</h3>");
    expect(html).toContain("<h4>Dois</h4>");
    expect(html).toContain("<h5>Três</h5>");
    expect(html).toContain("<h6>Quatro</h6>");
    expect(html).toContain("<h6>Cinco</h6>");
    expect(html).toContain("<h6>Seis</h6>");
    expect(html).not.toMatch(/<h[12]\b/);
    expect(html).not.toMatch(/<\/h[12]>/);
    expect(html.match(/<h6>/g) ?? []).toHaveLength(3);
  });

  test("envolve tabela em contêiner de rolagem preservando semântica", () => {
    const html = renderMarkdown(
      "| Serviço | Status |\n| --- | --- |\n| checkout | degradado |",
    );

    expect(html).toContain(
      '<div class="markdown-content__table-scroll"><table>',
    );
    expect(html).toContain("</table></div>");
    expect(html).toContain("<thead>");
    expect(html).toContain("<tbody>");
    expect(html).toContain("<tr>");
    expect(html).toContain("<th>Serviço</th>");
    expect(html).toContain("<td>checkout</td>");
  });

  test("mantém bloco de código semântico e links focáveis", () => {
    const html = renderMarkdown(
      [
        "```ts",
        "const x = 1;",
        "```",
        "",
        "[Runbook](https://exemplo.com/runbook)",
      ].join("\n"),
    );

    expect(html).toContain('<pre><code class="language-ts">');
    expect(html).toContain("const x = 1;");
    expect(html).toContain("<a ");
    expect(html).toContain("</a>");
  });

  test("código preserva sintaxe Markdown e HTML literalmente", () => {
    const html = renderMarkdown(
      "`**não** <script>alert(1)</script>`\n\n```html\n<strong>texto</strong>\n```",
    );

    expect(html).toContain("**não**");
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toMatch(/<script\b/i);
    expect(html).toContain("&lt;strong&gt;texto&lt;/strong&gt;");
  });
});
