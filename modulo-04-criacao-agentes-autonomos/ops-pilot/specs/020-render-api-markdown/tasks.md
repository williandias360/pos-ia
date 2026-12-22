# Tasks: Renderizar respostas da API em Markdown na war room

**Input**: Design documents from `/specs/020-render-api-markdown/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/markdown-renderer.md, contracts/markdown-ui.md, quickstart.md

**Tests**: Incluídos porque o projeto exige teste para toda mudança e o plano define testes Vitest offline em `web/src/tests/markdown.test.ts` e `web/src/tests/markdown-content.test.ts`; escrever os testes antes da implementação correspondente e confirmar falha antes de completar o código.

**Organization**: Tarefas agrupadas por história de usuário (`US1`, `US2`, `US3`) para implementação e validação incrementais.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Pode rodar em paralelo (arquivos diferentes, sem dependência de tarefa incompleta)
- **[Story]**: História de usuário atendida (`US1`, `US2`, `US3`)
- Caminhos relativos à raiz do projeto OpsPilot (`modulo-04-criacao-agentes-autonomos/ops-pilot/`), exceto quando indicado.

## Path Conventions

- Projeto: raiz em `modulo-04-criacao-agentes-autonomos/ops-pilot/`
- Frontend: `web/src/`
- Biblioteca de renderização: `web/src/lib/markdown.ts`
- Componentes: `web/src/components/MarkdownContent.vue` e `web/src/components/MessageItem.vue`
- Testes: `web/src/tests/markdown.test.ts` e `web/src/tests/markdown-content.test.ts`
- Dependência: `web/package.json` e `web/package-lock.json`
- Sem alterações previstas em backend, `web/src/lib/chat-state.ts`, `web/src/lib/api-schemas.ts`, `web/vite.config.ts` ou `.github/workflows/deploy-web.yml`.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Adicionar a única dependência nova usada por todas as histórias.

- [x] T001 Adicionar `markdown-it@^15.2.0` como dependência de runtime do pacote `web/` executando `npm --prefix web install markdown-it@^15.2.0`, atualizando `web/package.json` e `web/package-lock.json` sem alterar `web/vite.config.ts` nem o workflow de Pages.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Estabelecer o contrato testado e o módulo puro `renderMarkdown` que todas as histórias utilizam. Nenhuma história deve começar antes de T003.

- [x] T002 Criar `web/src/tests/markdown.test.ts` com testes-base para `renderMarkdown` em `web/src/lib/markdown.ts`: entrada vazia/só espaços retorna `""` (`data-model.md §2 RenderedMarkdown.empty`), texto simples multilinha preserva parágrafos/quebras com `<p>`/`<br>` (`data-model.md §2 RenderedMarkdown.html`), determinismo entre chamadas e fixtures/helpers compartilhados; citar `data-model.md §1 MarkdownResponse.content` nos casos de entrada.
- [x] T003 Criar `web/src/lib/markdown.ts` exportando `renderMarkdown(content: string): string` puro com `markdown-it` configurado (`html: false`, `breaks: true`, `linkify: false`, `typographer: false`) para satisfazer os testes-base, retornando `""` para vazio/só espaços; citar `data-model.md §1 MarkdownResponse.content`, `MarkdownResponse.trust`, `data-model.md §2 RenderedMarkdown.html` e `RenderedMarkdown.empty`.

**Checkpoint**: Dependência instalada e função pura `renderMarkdown` disponível e testada na base.

---

## Phase 3: User Story 1 - Visualizar respostas do copiloto como Markdown formatado (Priority: P1) 🎯 MVP

**Goal**: Exibir respostas do assistente (chat direto e pós-aprovação) como Markdown formatado, mantendo mensagens do operador em texto puro.

**Independent Test**: Rodar `web/src/tests/markdown.test.ts` (sintaxe) e `web/src/tests/markdown-content.test.ts` (componente, chat direto, aprovação e operador literal) e confirmar formatação e integração sem erros.

### Tests for User Story 1

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [x] T004 [P] [US1] Estender `web/src/tests/markdown.test.ts` com testes de sintaxe Markdown do contrato: parágrafos e quebras, ênfase, listas ordenadas/não ordenadas/aninhadas, links `http`/`https`, código inline, blocos cercados, citação, linha horizontal e tabelas GFM; citar `data-model.md §2 RenderedMarkdown.html` e `data-model.md §1 MarkdownResponse.content`.
- [x] T005 [P] [US1] Criar `web/src/tests/markdown-content.test.ts` com testes de componente/fluxo: `MessageItem` de assistente renderiza Markdown dentro de `.markdown-content` via `MarkdownContent`; mensagem do operador com `**negrito**`/`# título` permanece literal em `p.message__content`; resposta direta do chat e resposta após aprovação com `answer` Markdown são renderizadas como Markdown; conteúdo vazio/só espaços não gera erro ou placeholder; citar `data-model.md §1 MarkdownResponse.content`, `MarkdownResponse.origin`, `data-model.md §3 OperatorMessage.content`, `OperatorMessage.role` e `data-model.md §2 RenderedMarkdown.empty`.

### Implementation for User Story 1

- [x] T006 [P] [US1] Completar `web/src/lib/markdown.ts` para cobrir toda a sintaxe Markdown do contrato de US1 (incluindo listas aninhadas, tabelas GFM, blocos cercados e quebras) mantendo a função pura, escaping e `data-model.md §1 MarkdownResponse.content` / `data-model.md §2 RenderedMarkdown.html`.
- [x] T007 [P] [US1] Criar `web/src/components/MarkdownContent.vue` com prop `content: string`, HTML derivado via `computed(() => renderMarkdown(props.content))`, contêiner `.markdown-content` e uso exclusivo de `v-html` sobre a saída segura, sem estado/eventos; citar `data-model.md §2 RenderedMarkdown.html` e `RenderedMarkdown.empty`.
- [x] T008 [US1] Alterar `web/src/components/MessageItem.vue` para renderizar `AssistantChatItem.content` via `MarkdownContent`, mantendo `UserChatItem.content` em `<p class="message__content">` com `white-space: pre-wrap` e preservando `article`/`aria-label`, botão de raciocínio e `TracePanel`; citar `data-model.md §1 MarkdownResponse.content`, `MarkdownResponse.origin`, `MarkdownResponse.messageId` e `data-model.md §3 OperatorMessage.content`, `OperatorMessage.role`.
- [x] T009 [US1] Validar US1 executando `npm --prefix web run typecheck` e `npm --prefix web run test -- src/tests/markdown.test.ts src/tests/markdown-content.test.ts`, corrigindo regressões de integração.

**Checkpoint**: Respostas do assistente formatadas em Markdown no chat direto e após aprovação; mensagens do operador literais.

---

## Phase 4: User Story 2 - Renderizar conteúdo não confiável com segurança (Priority: P1)

**Goal**: Garantir que HTML bruto, scripts, atributos de evento, links perigosos e imagens remotas permaneçam inertes, legíveis e sem requisições automáticas.

**Independent Test**: Rodar os testes de segurança em `markdown.test.ts` e `markdown-content.test.ts` com payloads maliciosos e confirmar ausência de tags/atributos ativos, navegação perigosa e `<img>` remoto.

### Tests for User Story 2

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [x] T010 [P] [US2] Estender `web/src/tests/markdown.test.ts` com testes de segurança do renderizador: HTML bruto/script/atributos de evento escapados e inertes; links `javascript:`, `data:`, `vbscript:` e variações de caixa/espaços rejeitados sem âncora; links `http`/`https`/`mailto` com `target="_blank"` e `rel="noopener noreferrer"`; link sem texto com nome acessível; imagens remotas sem `<img>`/URL em atributo carregável; Markdown malformado e texto longo sem exceção; citar `data-model.md §1 MarkdownResponse.trust` e `data-model.md §2 RenderedMarkdown.html` (regras de `tags permitidas`, `atributos permitidos` e `proibições`).
- [x] T011 [P] [US2] Estender `web/src/tests/markdown-content.test.ts` com testes de DOM para respostas maliciosas: ausência de `script`, atributos `on*`, `a[href^="javascript:"]` e `img`; texto restante visível; links perigosos não navegam; imagem remota não gera requisição/DOM ativo; citar `data-model.md §1 MarkdownResponse.trust` e `data-model.md §2 RenderedMarkdown.html`.

### Implementation for User Story 2

- [x] T012 [US2] Implementar as políticas de segurança em `web/src/lib/markdown.ts`: whitelist de links `http://`, `https://` e `mailto:`, atributos `target="_blank"`/`rel="noopener noreferrer"`, nome acessível para link vazio, renderer de imagem inerte sem `<img>`, manutenção de `html: false` e degradação de malformados/longos; citar `data-model.md §1 MarkdownResponse.trust` e `data-model.md §2 RenderedMarkdown.html` (`tags permitidas`, `atributos permitidos` e `proibições`).
- [x] T013 [US2] Executar `npm --prefix web run test -- src/tests/markdown.test.ts src/tests/markdown-content.test.ts` e corrigir falhas de segurança sem relaxar whitelist/HTML inerte.

**Checkpoint**: Conteúdo não confiável renderizado sem execução de script, links perigosos ou carregamento remoto.

---

## Phase 5: User Story 3 - Manter legibilidade e acessibilidade nos temas claro e escuro (Priority: P2)

**Goal**: Garantir títulos subordinados à página, tabelas/código com rolagem sem overflow, foco visível, semântica e contraste AA nos temas claro/escuro.

**Independent Test**: Rodar testes estruturais de headings/tabelas/código e validar visualmente `quickstart.md` em claro/escuro e viewport estreito sem overflow.

### Tests for User Story 3

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [x] T014 [US3] Estender `web/src/tests/markdown.test.ts` com testes estruturais: deslocamento `h1→h3`, `h2→h4`, `h3→h5`, `h4/h5/h6→h6` sem `h1`/`h2` na saída, tabela envolvida em `.markdown-content__table-scroll` preservando `<table>`/`<thead>`/`<tbody>`/`<th>`/`<td>`, bloco de código em `<pre><code>` e links focáveis/semânticos; citar `data-model.md §2 RenderedMarkdown.html`.

### Implementation for User Story 3

- [x] T015 [P] [US3] Implementar em `web/src/lib/markdown.ts` o deslocamento de headings e o contêiner `.markdown-content__table-scroll` ao redor das tabelas conforme contrato, preservando HTML semântico e seguro; citar `data-model.md §2 RenderedMarkdown.html`.
- [x] T016 [P] [US3] Adicionar estilos em `web/src/components/MarkdownContent.vue` (scoped com `:deep`) usando apenas tokens existentes: espaçamento em escala, títulos `h3`–`h6`, links com foco visível e sublinhado, `code`/`pre` com `--font-family-mono` e rolagem horizontal, `blockquote`, tabela com contêiner de rolagem, `overflow-wrap: anywhere`, `min-width: 0` e contraste AA em claro/escuro; citar `data-model.md §2 RenderedMarkdown.html` e `contracts/markdown-ui.md`.
- [x] T017 [US3] Validar US3 com `npm --prefix web run test -- src/tests/markdown.test.ts src/tests/markdown-content.test.ts`, `npm --prefix web run typecheck` e `npm --prefix web run build`, conferindo `web/dist` e revisando o cenário visual do `quickstart.md` em claro/escuro e viewport estreito.

**Checkpoint**: Markdown legível, acessível, sem overflow e com hierarquia de títulos correta nos dois temas.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Revisão final de segurança, escopo e validação completa.

- [x] T018 Revisar `web/src/lib/markdown.ts`, `web/src/components/MarkdownContent.vue`, `web/src/components/MessageItem.vue`, `web/package.json` e `web/package-lock.json` contra `spec.md`, `data-model.md`, `contracts/markdown-renderer.md` e `contracts/markdown-ui.md`; confirmar ausência de alterações no backend/`chat-state.ts`, ausência de `v-html` fora de `MarkdownContent.vue` e nenhuma dependência além de `markdown-it`; corrigir divergências.
- [x] T019 Executar a validação final completa de `specs/020-render-api-markdown/quickstart.md`: `npm run typecheck`, `npm test`, `npm --prefix web run typecheck`, `npm --prefix web run test`, `npm --prefix web run build`; confirmar os cenários e `web/dist`, corrigindo regressões antes de concluir.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: T001 pode iniciar imediatamente; bloqueia os testes do renderizador.
- **Foundational (Phase 2)**: T002 depende de T001; T003 depende de T002 (teste antes da implementação); bloqueia todas as histórias.
- **User Story 1 (Phase 3)**: depende de T003; T004/T005 (testes) antes de T006/T007/T008; T009 após implementação.
- **User Story 2 (Phase 4)**: depende de US1 (componente e renderizador existentes); T010/T011 (testes) antes de T012; T013 após T012.
- **User Story 3 (Phase 5)**: depende de US1/US2; T014 (teste) antes de T015/T016; T017 após T015/T016.
- **Polish (Phase 6)**: T018 depende de US1–US3; T019 depende de T018 e de todas as histórias.

### User Story Dependencies

- **US1 (P1)**: MVP — renderização formatada e integração no chat/aprovação; base para as demais.
- **US2 (P1)**: endurece a renderização de US1 contra conteúdo não confiável; depende do renderer/componente de US1.
- **US3 (P2)**: ajusta estrutura e estilos de acessibilidade sobre a renderização das histórias anteriores.

### Within Each User Story

- Testes primeiro; confirmar falha antes de implementar o comportamento correspondente.
- Renderer puro antes do componente; componente antes da integração no `MessageItem`.
- Validação da história ao final, sem regressão das anteriores.

### Parallel Opportunities

- US1: T004 (`markdown.test.ts`) e T005 (`markdown-content.test.ts`) em arquivos diferentes; T006 (`markdown.ts`) e T007 (`MarkdownContent.vue`) em arquivos diferentes, após os testes.
- US2: T010 (`markdown.test.ts`) e T011 (`markdown-content.test.ts`) em arquivos diferentes.
- US3: T015 (`markdown.ts`) e T016 (`MarkdownContent.vue`) em arquivos diferentes, após T014.
- Setup/Foundational são sequenciais por dependência de instalação e contrato base.

---

## Parallel Example: User Story 1

```bash
# Testes em paralelo (arquivos diferentes):
Task: "T004 Estender web/src/tests/markdown.test.ts com sintaxe Markdown"
Task: "T005 Criar web/src/tests/markdown-content.test.ts com integração chat/aprovação"

# Implementação em paralelo após os testes:
Task: "T006 Completar web/src/lib/markdown.ts com a sintaxe do contrato"
Task: "T007 Criar web/src/components/MarkdownContent.vue"

# Integração após o componente:
Task: "T008 Alterar web/src/components/MessageItem.vue"
Task: "T009 Validar US1 com typecheck e testes"
```

## Parallel Example: User Story 2

```bash
Task: "T010 Estender web/src/tests/markdown.test.ts com testes de segurança"
Task: "T011 Estender web/src/tests/markdown-content.test.ts com testes de DOM malicioso"

Task: "T012 Implementar whitelist/links/imagens inertes em web/src/lib/markdown.ts"
Task: "T013 Executar testes de segurança e corrigir falhas"
```

## Parallel Example: User Story 3

```bash
Task: "T014 Estender web/src/tests/markdown.test.ts com headings e tabela rolável"

Task: "T015 Ajustar headings/contêiner de tabela em web/src/lib/markdown.ts"
Task: "T016 Adicionar estilos acessíveis em web/src/components/MarkdownContent.vue"

Task: "T017 Validar US3 com testes, typecheck e build"
```

---

## Implementation Strategy

### MVP First (User Story 1)

1. Completar T001 (dependência) e T002→T003 (contrato base do renderer).
2. Completar US1: T004/T005 → T006/T007 → T008 → T009.
3. **Parar e validar**: respostas de chat/aprovação formatadas, operador literal e testes da US1 verdes.

### Incremental Delivery

1. Setup + Foundational → `markdown-it` instalado e `renderMarkdown` puro.
2. US1 → Markdown formatado na war room (MVP).
3. US2 → segurança contra HTML/links/imagens maliciosos e edge cases.
4. US3 → headings acessíveis, tabelas/código responsivos e estilos claro/escuro.
5. Polish → revisão de escopo/segurança e validação completa do quickstart.

### Parallel Team Strategy

- Após T003, duas pessoas podem escrever T004 e T005 em paralelo; depois T006 e T007 em paralelo, com T008 dependendo de T007.
- Após US1, T010 e T011 podem ser escritos em paralelo; a implementação T012 é sequencial.
- Após T014, T015 e T016 podem ser feitos em paralelo antes da validação T017.

---

## Notes

- `[P]` indica arquivos diferentes e sem dependência de tarefa incompleta; tarefas que editam o mesmo arquivo devem rodar em sequência.
- Nunca usar `v-html` com conteúdo bruto da API; somente `MarkdownContent.vue` pode usar `v-html` sobre `renderMarkdown`.
- Não alterar `web/src/lib/chat-state.ts`, `web/src/lib/api-schemas.ts`, backend ou workflow de Pages.
- Não ler `.env` nem incluir segredos nos testes/README/documentação.
- Manter `npm run typecheck`, `npm test`, `npm --prefix web run typecheck`, `npm --prefix web run test` e `npm --prefix web run build` verdes.
- Commits pequenos por tarefa/grupo lógico, após cada validação verde.
