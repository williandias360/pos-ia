# Quickstart — Validação da renderização Markdown

**Feature**: `020-render-api-markdown`
**Data**: 2026-12-21

Guia para validar a transformação Markdown, a integração na war room e os requisitos de segurança/acessibilidade sem depender de rede ou backend real.

## Pré-requisitos

- Node.js 24 LTS e npm.
- Dependências do backend instaladas na raiz do projeto (`npm install`).
- Dependências do frontend instaladas em `web/` (`npm --prefix web install`), incluindo `markdown-it` após a implementação.

## 1. Typecheck, testes e build

```bash
npm run typecheck
npm test
npm --prefix web run typecheck
npm --prefix web run test
npm --prefix web run build
```

**Esperado**:
- Todos os comandos terminam com código 0.
- `web/src/tests/markdown.test.ts` passa cobrindo sintaxe, segurança, links, imagens, títulos, vazio, malformado e texto longo.
- `web/src/tests/markdown-content.test.ts` passa cobrindo `MarkdownContent`, `MessageItem`, resposta de chat, resposta após aprovação, mensagem do operador literal e ausência de HTML ativo.
- `web/src/tests/chat-flow.test.ts` e demais testes existentes continuam verdes.
- `web/dist` é gerado com os assets estáticos sob a base `/opspilot/` (build local) ou `/<repo>/opspilot/` no workflow de Pages.

## 2. Verificação automatizada do renderizador (contrato)

Os testes de `web/src/tests/markdown.test.ts` devem comprovar, no mínimo:

1. **Sintaxe**: entrada com títulos, parágrafos, quebras simples, ênfase, listas ordenadas/não ordenadas/aninhadas, links, código inline, bloco de código, citação, linha horizontal e tabela GFM produz os elementos semânticos correspondentes e não exibe delimitadores crus fora de código.
2. **Títulos subordinados**: nenhum `h1` ou `h2` é gerado pela resposta; `h1` vira `h3`, `h2` vira `h4`, `h3` vira `h5` e níveis maiores ficam em `h6`.
3. **HTML bruto inerte**: payloads com `<script>alert(1)</script>`, `<img src=x onerror=alert(1)>`, `<a href="javascript:alert(1)">x</a>` e HTML misturado não geram tags ativas nem atributos `on*`; o texto permanece visível e escapado.
4. **Links**: `https://`, `http://` e `mailto:` geram `<a href="..." target="_blank" rel="noopener noreferrer">`; `javascript:`, `data:`, `vbscript:`, variações de caixa e espaços/controles são rejeitados sem âncora; link sem texto recebe nome acessível.
5. **Imagens inertes**: `![alt](https://exemplo.com/x.png)` não gera `<img>` e não deixa URL em atributo carregável; referência textual permanece legível.
6. **Edge cases**: conteúdo vazio/só espaços retorna `""`; Markdown malformado (cerca aberta, tabela incompleta, ênfase sem fechamento), texto simples multilinha e sequência longa sem espaços retornam HTML legível sem exceção; chamadas repetidas são determinísticas.

## 3. Verificação de integração na UI

Os testes de `web/src/tests/markdown-content.test.ts` devem comprovar:

- `MessageItem` de assistente com `answer` Markdown renderiza os elementos formatados dentro de `.markdown-content` e mantém o botão de raciocínio/trace funcionando.
- Mensagem do operador com `**negrito**` e `# título` permanece em `<p class="message__content">` com o texto literal (sem tags Markdown).
- Fluxo de aprovação: após aprovar/negar com `answer` Markdown, a nova mensagem do assistente é renderizada como Markdown.
- Resposta com HTML/script/link perigoso não cria `script`, atributos `on*` ou `a[href^="javascript:"]` no DOM; não há `<img>` para imagem remota.
- Resposta vazia/só espaços não gera erro nem placeholder; erro de API, aviso e trace continuam em texto puro.
- O texto bruto em `assistant.content` permanece igual ao retornado pela API.

## 4. Validação manual visual e de acessibilidade (opcional)

Com `npm run dev:web` (frontend em `http://localhost:5173/opspilot/`) e backend local configurado com CORS, ou usando o preview `npm run build:web && npm run preview:web` (`http://localhost:4173/opspilot/`), enviar uma mensagem cuja resposta contenha:

````markdown
## Resumo do incidente

- **Status**: aberto
- **Severidade**: alta
  - incidente em `checkout`
- [Runbook](https://exemplo.com/runbook)

> Verifique o trace antes de agir.

| Serviço | Status |
| --- | --- |
| checkout | degradado |

```text
erro simulado <script>alert(1)</script>
```
````

**Esperado**:
- Títulos, lista aninhada, link, citação, tabela e bloco de código são exibidos formatados e legíveis.
- Títulos da resposta aparecem subordinados ao título da página (sem `h1`/`h2` extras).
- Link é focável por teclado, com foco visível, e abre em nova aba sem acesso à janela da aplicação.
- Bloco de código e tabela larga rolam horizontalmente sem causar overflow horizontal da página em viewport estreito (ex.: 360 px).
- Em tema claro e escuro (`prefers-color-scheme`), texto, links, código, citações e tabelas mantêm contraste AA e nenhum estado depende só de cor.
- Mensagem do operador com `**texto**` aparece literalmente; erros, avisos e painel de raciocínio permanecem em texto puro.

## 5. Segurança manual (opcional)

Enviar respostas simuladas contendo:

- `<script>alert('xss')</script>`
- `<img src="https://exemplo.com/tracker.png" onerror="alert(1)">`
- `[clique](javascript:alert(1))`
- `[dados](data:text/html,<script>alert(1)</script>)`
- `![imagem](https://exemplo.com/tracker.png)`

**Esperado**:
- Nenhum alerta/execução de script.
- Nenhuma tag `<script>`/`<img>` ativa na mensagem e nenhuma requisição para `exemplo.com/tracker.png`.
- Links perigosos aparecem como texto e não navegam.
- O restante do conteúdo da resposta continua visível.
