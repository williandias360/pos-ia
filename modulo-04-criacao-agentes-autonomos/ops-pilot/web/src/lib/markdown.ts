import MarkdownIt, { type Token } from "markdown-it";

const markdown = new MarkdownIt({
  html: false,
  breaks: true,
  linkify: false,
  typographer: false,
});

const SAFE_HREF_PATTERN = /^(?:https?:\/\/|mailto:)[^\s]+$/i;
const EDGE_CONTROL_PATTERN =
  /^[\s\u0000-\u001F\u007F]+|[\s\u0000-\u001F\u007F]+$/g;
const UNSAFE_HREF_CHAR_PATTERN = /[\s\u0000-\u001F\u007F]/;

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function normalizeSafeHref(rawUrl: string): string | null {
  const url = rawUrl.replace(EDGE_CONTROL_PATTERN, "");

  if (url === "" || UNSAFE_HREF_CHAR_PATTERN.test(url)) {
    return null;
  }

  if (!SAFE_HREF_PATTERN.test(url)) {
    return null;
  }

  return url;
}

function findMatchingLinkClose(
  tokens: Token[],
  openIndex: number,
): number {
  let depth = 0;

  for (let index = openIndex + 1; index < tokens.length; index += 1) {
    const token = tokens[index];

    if (token.type === "link_open") {
      depth += 1;
    } else if (token.type === "link_close") {
      if (depth === 0) {
        return index;
      }

      depth -= 1;
    }
  }

  return -1;
}

function hasVisibleLinkContent(
  tokens: Token[],
  openIndex: number,
  closeIndex: number,
): boolean {
  for (let index = openIndex + 1; index < closeIndex; index += 1) {
    const token = tokens[index];

    if (
      (token.type === "text" || token.type === "code_inline") &&
      token.content.trim() !== ""
    ) {
      return true;
    }

    if (token.type === "image") {
      return true;
    }
  }

  return false;
}

function hardenLinkTokens(
  tokens: Token[],
  createTextToken: () => Token,
): void {
  let index = 0;

  while (index < tokens.length) {
    const token = tokens[index];

    if (token.type === "link_open") {
      const rawHref = token.attrGet("href");
      const safeHref =
        typeof rawHref === "string" ? normalizeSafeHref(rawHref) : null;
      const closeIndex = findMatchingLinkClose(tokens, index);

      if (safeHref === null) {
        if (closeIndex !== -1) {
          tokens.splice(closeIndex, 1);
        }

        tokens.splice(index, 1);
        continue;
      }

      token.attrs = (token.attrs ?? []).filter(
        ([name]) => name !== "title",
      );
      token.attrSet("href", safeHref);
      token.attrSet("target", "_blank");
      token.attrSet("rel", "noopener noreferrer");

      if (
        closeIndex !== -1 &&
        !hasVisibleLinkContent(tokens, index, closeIndex)
      ) {
        const fallback = createTextToken();
        fallback.content = safeHref;
        tokens.splice(closeIndex, 0, fallback);
      }

      index += 1;
      continue;
    }

    if (token.children !== null && token.children.length > 0) {
      hardenLinkTokens(token.children, createTextToken);
    }

    index += 1;
  }
}

markdown.validateLink = (url: string): boolean =>
  normalizeSafeHref(url) !== null;

markdown.core.ruler.after("inline", "harden-links", (state) => {
  hardenLinkTokens(
    state.tokens,
    () => new state.Token("text", "", 0),
  );
});

markdown.renderer.rules.image = (tokens, idx) => {
  const token = tokens[idx];
  const alt = token.content.trim();
  const rawSource = token.attrGet("src");
  const source = typeof rawSource === "string" ? rawSource : "";
  const label = alt === "" ? "Imagem" : `Imagem: ${alt}`;
  const reference =
    source === "" ? `[${label}]` : `[${label}] (${source})`;

  return `<span class="markdown-content__image-ref">${escapeHtml(reference)}</span>`;
};

function shiftHeadingTag(tag: string): string {
  if (tag === "h1") {
    return "h3";
  }

  if (tag === "h2") {
    return "h4";
  }

  if (tag === "h3") {
    return "h5";
  }

  return "h6";
}

markdown.renderer.rules.heading_open = (tokens, idx) =>
  `<${shiftHeadingTag(tokens[idx].tag)}>`;
markdown.renderer.rules.heading_close = (tokens, idx) =>
  `</${shiftHeadingTag(tokens[idx].tag)}>`;

markdown.renderer.rules.table_open = () =>
  '<div class="markdown-content__table-scroll"><table>';
markdown.renderer.rules.table_close = () => "</table></div>";

markdown.renderer.rules.th_open = () => "<th>";
markdown.renderer.rules.th_close = () => "</th>";
markdown.renderer.rules.td_open = () => "<td>";
markdown.renderer.rules.td_close = () => "</td>";

export function renderMarkdown(content: string): string {
  if (content.trim() === "") {
    return "";
  }

  return markdown.render(content);
}
