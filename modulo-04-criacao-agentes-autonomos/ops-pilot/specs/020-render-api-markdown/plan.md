# Implementation Plan: Renderizar respostas da API em Markdown na war room

**Branch**: `020-render-api-markdown` | **Date**: 2026-12-21 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/020-render-api-markdown/spec.md`

## Summary

Renderizar como Markdown o texto das respostas do assistente na war room, tanto a resposta direta do chat quanto a resposta final após aprovação/negação, mantendo mensagens do operador, erros, avisos e raciocínio em texto puro. A abordagem é uma transformação pura de Markdown para HTML seguro em `web/src/lib/markdown.ts`, usando `markdown-it` com HTML bruto desabilitado, whitelist de protocolos de link, links externos protegidos, imagens inertes e títulos deslocados para níveis subordinados à página. Um componente `MarkdownContent.vue` exibe esse HTML apenas nas mensagens do assistente, com estilos baseados nos tokens do design system (temas claro/escuro, tabelas/código com rolagem, foco visível e contraste AA). Nenhuma mudança de backend, contrato de API ou estado da conversa é necessária.

## Technical Context

**Language/Version**: TypeScript ESM com `strict: true`; Vue 3.5 SFC (`<script setup lang="ts">`); Node.js 24 LTS; Vite 7; Vitest 3

**Primary Dependencies**: Nova dependência de runtime em `web/`: `markdown-it@^15.2.0` (ESM e tipos incluídos). Dependências existentes reutilizadas: `vue`, `zod` (sem alteração), `@vue/test-utils`, `happy-dom`. Nenhuma dependência nova no backend.

**Storage**: N/A — nenhum estado persistido novo. O texto bruto continua em `AssistantChatItem.content` na memória da conversa; a renderização é derivada apenas para exibição.

**Testing**: Vitest + `@vue/test-utils` + `happy-dom`, offline. Novos testes em `web/src/tests/markdown.test.ts` (transformação pura, sintaxe, segurança, links, imagens, malformados, vazio, longo) e `web/src/tests/markdown-content.test.ts` (componente, integração no `MessageItem`, fluxo de chat/aprovação, mensagem do operador literal, ausência de HTML ativo). Validação final com `npm --prefix web run typecheck`, `npm --prefix web run test`, `npm --prefix web run build`, `npm run typecheck` e `npm test`.

**Target Platform**: Navegadores suportados pela war room, nos temas claro e escuro (via `prefers-color-scheme` e tokens semânticos); build estático publicado em GitHub Pages sob `/opspilot/` (base do projeto em deploy `/<repo>/opspilot/`). Testes em ambiente DOM simulado (`happy-dom`).

**Project Type**: Aplicação web SPA em `web/` dentro do monorepo do projeto OpsPilot; feature exclusivamente de apresentação no frontend.

**Performance Goals**: Renderização síncrona e determinística ao receber a resposta completa (sem streaming); nenhuma chamada de rede adicional; respostas típicas de chat renderizam sem atraso perceptível e sem travar a interface.

**Constraints**:
- Conteúdo da API tratado como não confiável.
- `markdown-it` configurado com `html: false`, `breaks: true`, `linkify: false`, `typographer: false`.
- Links permitidos apenas com protocolos seguros (`http://`, `https://`, `mailto:`); links externos com `target="_blank"` e `rel="noopener noreferrer"`; links sem texto recebem nome acessível.
- Imagens remotas nunca renderizadas como `<img>` nem carregadas automaticamente; referência exibida de forma inerte.
- Títulos do Markdown deslocados para `h3`–`h6` para não competir com o `h1`/`h2` da página.
- `v-html` usado somente com a saída segura de `renderMarkdown`; nunca com conteúdo bruto da API.
- Sem mudanças no backend, nos schemas de API, no estado da conversa (`chat-state.ts`) ou no fluxo de aprovação.
- Regras de UI de `web/AGENTS.md`: tokens de espaçamento/cor, dark mode, semântica, foco visível, contraste AA, `prefers-reduced-motion`.

**Scale/Scope**: 1 dependência nova no pacote `web/` (com atualização de `web/package.json` e `web/package-lock.json`), 1 função pura de renderização, 1 componente de apresentação, alteração pontual em `MessageItem.vue` e estilos associados, 2 arquivos de teste novos. Sem novas rotas, endpoints, schemas ou tabelas.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Princípio | Avaliação | Evidência no plano |
|-----------|-----------|--------------------|
| 1. Camadas explícitas (http/cli → controller → service → model) | PASS | Feature é apenas apresentação no frontend `web/`. Não altera backend, domínio, HTTP ou fluxo de conversa; `renderMarkdown` é transformação pura usada por componente de UI |
| 2. Validações na fronteira com `zod` | PASS | O cliente já valida o payload da API com `zod` (`answer` é string). A renderização trata o texto como entrada não confiável e aplica escaping/whitelist próprios de apresentação |
| 3. Erros são domínios | PASS (N/A) | Não há novos erros de domínio nem endpoints. Markdown malformado degrada para texto legível; o renderizador não expõe exceções nem stack traces |
| 4. Teste é parte da tarefa | PASS | Testes unitários do renderizador puro e testes de componente/fluxo (chat, aprovação, segurança, acessibilidade estrutural) definidos antes da implementação em `web/src/tests/**` |
| 5. Segurança por padrão | PASS | `html: false` torna HTML bruto inerte; whitelist de protocolos bloqueia `javascript:`/`data:`/`vbscript:`; links externos com `noopener noreferrer`; imagens inertes sem requisição remota; nenhum segredo ou `.env` envolvido |
| 6. Spec antes de código | PASS | Spec `specs/020-render-api-markdown/spec.md` escrita e checklist 16/16 aprovado antes deste plano |
| 7. Pequeno e reversível | PASS | Entrega pequena: dependência + renderizador puro + componente + integração em `MessageItem` + estilos/testes; cada parte cabe em um commit e pode ser revertida sem tocar backend |
| 8. Funções puras | PASS | `renderMarkdown(content)` é função pura, determinística e sem efeitos colaterais; configuração do parser encapsulada no módulo sem estado mutável compartilhado |
| 9. Persistência SQLite local | PASS (N/A) | Nenhum estado operacional ou persistência novos; renderização é derivada em memória do conteúdo já existente da conversa |

**Pós-design (Phase 1)**: Reavaliado após `research.md`, `data-model.md`, `contracts/markdown-renderer.md`, `contracts/markdown-ui.md` e `quickstart.md`; todos os princípios permanecem PASS. Nenhuma entrada em Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/020-render-api-markdown/
├── spec.md                                  # Spec da feature (/speckit.specify)
├── checklists/
│   └── requirements.md                      # Checklist de qualidade da spec
├── plan.md                                  # Este arquivo (/speckit.plan)
├── research.md                              # Decisões técnicas e alternativas (Phase 0)
├── data-model.md                            # Entidades e regras de renderização (Phase 1)
├── quickstart.md                            # Cenários de validação (Phase 1)
├── contracts/
│   ├── markdown-renderer.md                 # Contrato da transformação Markdown → HTML seguro
│   └── markdown-ui.md                       # Contrato de integração e apresentação na war room
└── tasks.md                                 # Phase 2 (/speckit.tasks — não criado aqui)
```

### Source Code (repository root)

```text
web/
├── package.json                             # Alterar: dependência markdown-it
├── package-lock.json                        # Atualizar via npm install (lockfile reproduzível)
├── vite.config.ts                           # Sem alteração (base /opspilot/ preservada)
└── src/
    ├── lib/
    │   └── markdown.ts                      # NOVO: renderMarkdown(content): string puro e seguro
    ├── components/
    │   ├── MarkdownContent.vue              # NOVO: exibe HTML seguro com estilos Markdown
    │   └── MessageItem.vue                  # Alterar: usar MarkdownContent só na resposta do assistente
    └── tests/
        ├── markdown.test.ts                 # NOVO: sintaxe, segurança, links, imagens, edge cases
        └── markdown-content.test.ts         # NOVO: componente, chat, aprovação, operador literal
```

**Structure Decision**: A transformação Markdown fica em `web/src/lib/markdown.ts` como função pura testável sem DOM, seguindo o padrão de `lib/` já usado por `chat-state.ts`, `trace.ts` e `errors.ts`. A apresentação fica em `web/src/components/MarkdownContent.vue`, que isola o uso de `v-html` e os estilos `:deep()` para elementos gerados; `MessageItem.vue` apenas escolhe renderizar Markdown para `assistant.content`, mantendo `<p>` com `white-space: pre-wrap` para `user.content`. A resposta após aprovação já é inserida como `AssistantChatItem` em `chat-state.ts`, portanto passa pelo mesmo caminho sem alteração de estado. Os testes ficam em `web/src/tests/**` conforme convenção do projeto.

## Complexity Tracking

> **Fill ONLY if Constitution Check has violations that must be justified**

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| (nenhuma) | — | — |
