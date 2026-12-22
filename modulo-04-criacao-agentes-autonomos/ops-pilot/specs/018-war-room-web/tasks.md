# Tasks: War room web do OpsPilot

**Input**: Design documents from `/specs/018-war-room-web/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`

**Tests**: Incluídos porque a constituição do projeto (princípio 4) e o `AGENTS.md` exigem teste para toda lógica nova; escrever cada teste antes da implementação correspondente e confirmar que falha antes de implementar.

**Organization**: Tarefas agrupadas por história de usuário para permitir implementação e validação independentes de cada incremento.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Pode rodar em paralelo (arquivos diferentes, sem dependência de tarefa incompleta)
- **[Story]**: História de usuário atendida (`US1`..`US5`)
- Caminhos relativos à raiz do repositório

## Path Conventions

- Backend existente: `src/` e testes em `src/tests/**`
- Frontend novo: pacote isolado em `web/`, fontes em `web/src/**` e testes em `web/src/tests/**`
- Especificações: `specs/018-war-room-web/**`

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Inicializar o pacote frontend, scripts de raiz e fundação visual/testes.

- [X] T001 Criar o pacote frontend `web/package.json` (Vue 3, Vite, `@vitejs/plugin-vue`, TypeScript, `vue-tsc`, `zod`, Vitest, `@vue/test-utils`, `happy-dom`), `web/tsconfig.json` strict, `web/index.html`, `web/src/main.ts`, `web/src/App.vue` mínimo e `web/vite.config.ts` com plugin Vue, `base: "/opspilot/"` e configuração de testes Vitest (`environment: "happy-dom"`, `include` de `src/tests/**/*.test.ts`); rodar `npm --prefix web install` e deixar o scaffold compilando.
- [X] T002 [P] Adicionar scripts de conveniência na raiz em `package.json` (`dev:web`, `preview:web`, `build:web`, `test:web`, `typecheck:web`) e incluir `coverage/` em `.gitignore` (mantendo `node_modules`, `dist`, `.env*` já ignorados).
- [X] T003 [P] Criar `web/src/styles/tokens.css` com escala de espaçamento (`--space-1..8`: 4/8/12/16/24/32/48/64 px), tokens semânticos claros/escuros via `@media (prefers-color-scheme: dark)` e `web/src/styles/base.css` com reset, foco visível, alvos mínimos, `prefers-reduced-motion`, `sr-only` e estados de loading/vazio/erro, seguindo `web/AGENTS.md`.
- [X] T004 [P] Criar helpers de teste em `web/src/tests/helpers/fakes.ts` (fetch fake injetável, storage em memória com fallback de exceção, fixtures de resposta `200`/`202`/erro/decisão e registro de chamadas HTTP) para uso pelos testes do frontend.

**Checkpoint**: Pacote `web/` instalado, build configurado para `/opspilot/` e base visual/testável pronta.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Módulos puros e cliente HTTP compartilhados por todas as histórias. Nenhuma história começa antes desta fase.

- [X] T005 [P] Criar `web/src/lib/errors.ts` com classes/tipos de erro da UI (`ApiError`, `InvalidApiUrlError`, `MalformedResponseError`, `NetworkError`) e mapeamento de status/payload seguro (`ErrorPayload.code`, `ErrorPayload.message`, `ErrorPayload.issues` de `data-model.md §2.5`) para mensagens em pt-BR sem stack trace; cobrir em `web/src/tests/errors.test.ts`.
- [X] T006 Criar `web/src/lib/api-url.ts` (depende de T005) com default `VITE_API_URL`/fallback, `normalizeApiUrl`, leitura/escrita de `localStorage` tolerante a falha, `buildChatUrl` e `buildApprovalUrl`; cobrir em `web/src/tests/api-url.test.ts` todas as regras de `data-model.md §5` (`ApiSettings.apiUrl`, `ApiSettings.defaultApiUrl`, `ApiSettings.storageKey`, `ApiSettings.validationError`).
- [X] T007 [P] Criar `web/src/lib/trace.ts` com união tipada `TraceEvent` e formatador por tipo para todos os campos de `data-model.md §1` (`TraceEvent.type`, `TraceEvent.node`, `TraceEvent.content`, `TraceEvent.tool`, `TraceEvent.args`, `TraceEvent.steps`, `TraceEvent.route`, `TraceEvent.reason`, `TraceEvent.source`, `TraceEvent.from`, `TraceEvent.to`, campos de tipos desconhecidos e fallback genérico); cobrir parser/formatador, ordem e renderização como texto em `web/src/tests/trace.test.ts`.
- [X] T008 Criar `web/src/lib/api-schemas.ts` com schemas `zod` de `ChatRequest`, `ChatSuccess`, `ChatPending`, `ApprovalDecisionRequest`, `ApprovalDecisionResponse` e `ErrorPayload`, validando todos os campos de `data-model.md §2.1` (`ChatRequest.message`, `ChatRequest.conversationId`), `§2.2` (`ChatSuccess.requestId`, `ChatSuccess.answer`, `ChatSuccess.trace`, `ChatSuccess.metrics`, `ChatSuccess.conversationId`), `§2.3` (`ChatPending.requestId`, `ChatPending.approval.id`, `ChatPending.approval.description`, `ChatPending.trace`, `ChatPending.metrics`), `§2.4` (`ApprovalDecisionRequest.decision`, `ApprovalDecisionResponse.requestId`, `ApprovalDecisionResponse.status`, `ApprovalDecisionResponse.answer`, `ApprovalDecisionResponse.trace`, `ApprovalDecisionResponse.metrics`) e `§2.5` (`ErrorPayload.code`, `ErrorPayload.message`, `ErrorPayload.issues`); cobrir válidos/inválidos/JSON malformado em `web/src/tests/api-schemas.test.ts`.
- [X] T009 Criar `web/src/lib/chat-state.ts` com transições puras de envio, sucesso, erro/retry, nova conversa e `ChatItem` (usuário/assistente) conforme `data-model.md §3.1` (`ChatState.conversationId`, `ChatState.messages`, `ChatState.sending`, `ChatState.error`, `ChatState.lastAttempt`) e `§3.2` (`ChatItem.content`, `ChatItem.requestId`, `ChatItem.trace`, `ChatItem.metrics`, `ChatItem.traceOpen`); cobrir em `web/src/tests/chat-state.test.ts`.
- [X] T010 Criar `web/src/lib/api-client.ts` com `fetch` injetável e `sendChat` (`POST {apiUrl}/chat`) validando entrada/saída com `api-schemas.ts` e traduzindo falhas de rede/HTTP/JSON inválido via `errors.ts`; cobrir em `web/src/tests/api-client.test.ts` (envio de `ChatRequest.message`/`ChatRequest.conversationId`, resposta `ChatSuccess`, `ChatPending` e `ErrorPayload`).
- [X] T011 Criar `web/src/composables/useChat.ts` orquestrando envio de mensagem, loading, resposta `200`, erro/retry preservando rascunho, `conversationId` e nova conversa com as transições de `chat-state.ts` e `api-client.ts`; cobrir em `web/src/tests/use-chat.test.ts` os fluxos de `ChatState` (`ChatState.conversationId`, `ChatState.messages`, `ChatState.sending`, `ChatState.error`, `ChatState.lastAttempt`).

**Checkpoint**: Módulos puros, parsers, cliente HTTP e estado de chat prontos e testados offline.

---

## Phase 3: User Story 1 - Conversar com o copiloto na war room (Priority: P1) 🎯 MVP

**Goal**: Interface de chat completa enviando mensagens ao `/chat`, com loading, histórico, `conversationId`, nova conversa, validação de mensagem vazia e erro/retry.

**Independent Test**: Montar `App` com cliente fake, enviar mensagem, verificar `POST /chat`, loading, resposta exibida, reutilização de `conversationId` no segundo turno, bloqueio de envio vazio, nova conversa sem `conversationId` antigo e erro com rascunho preservado + retry.

### Tests for User Story 1

- [X] T012 [P] [US1] Escrever em `web/src/tests/chat-flow.test.ts` os testes de componente/integração da US1 (estado vazio, envio válido e loading, resposta `200`, `conversationId`, nova conversa, mensagem vazia sem requisição, erro/retry com texto preservado e bloqueio de envio duplicado), usando os helpers de T004 e um cliente fake.

### Implementation for User Story 1

- [X] T013 [P] [US1] Criar `web/src/components/AppHeader.vue` com título, botão "Nova conversa" (desabilitado durante envio) e botão de engrenagem acessível (`aria-label`, `aria-haspopup="dialog"`, `aria-expanded`, ícone decorativo `aria-hidden`), emitindo eventos para o pai sem ainda abrir o diálogo da US5.
- [X] T014 [P] [US1] Criar `web/src/components/ChatComposer.vue` com `<form>`, `<label>` associado, validação de `ChatRequest.message` vazio/só espaços (sem requisição, `aria-invalid`/`aria-describedby` apontando para o erro), bloqueio durante `ChatState.sending` e preservação do rascunho em `ChatState.error`/retry.
- [X] T015 [P] [US1] Criar `web/src/components/ChatPanel.vue` e `web/src/components/MessageItem.vue` com estado vazio explicativo, lista cronológica de `ChatItem` (usuário/assistente), indicador de loading com `aria-busy`/`role="status"`, região de erro com `role="alert"`/botão "Tentar novamente" e exibição de `ChatState.messages`/`ChatState.error` sem renderizar HTML da API.
- [X] T016 [US1] Integrar em `web/src/App.vue` o `useChat`, `AppHeader.vue`, `ChatPanel.vue` e `ChatComposer.vue`, ligando envio, retry, nova conversa e estados de `ChatState.conversationId`, `ChatState.messages`, `ChatState.sending`, `ChatState.error` e `ChatState.lastAttempt`; validar com `web/src/tests/chat-flow.test.ts`.

**Checkpoint**: US1 funcional e testável isoladamente (MVP do chat).

---

## Phase 4: User Story 2 - Ver o raciocínio da resposta em trace tipado (Priority: P1)

**Goal**: Controle "Ver raciocínio" em cada resposta abrindo/fechando o trace tipado em ordem, com todos os tipos de evento, fallback para desconhecidos e estado vazio.

**Independent Test**: Montar um `MessageItem`/`ChatPanel` com respostas contendo todos os tipos de `TraceEvent`, um tipo desconhecido e trace vazio; acionar "Ver raciocínio" e verificar ordem, campos legíveis, fallback genérico, estado vazio, `aria-expanded` e recolhimento sem perda da conversa.

### Tests for User Story 2

- [X] T017 [P] [US2] Escrever `web/src/tests/trace-panel.test.ts` cobrindo abertura/fechamento por clique e teclado, `aria-expanded`/`aria-controls`, renderização tipada de todos os campos de `data-model.md §1` (`TraceEvent.type`, `TraceEvent.node`, `TraceEvent.content`, `TraceEvent.tool`, `TraceEvent.args`, `TraceEvent.steps`, `TraceEvent.route`, `TraceEvent.reason`, `TraceEvent.source`, `TraceEvent.from`, `TraceEvent.to`), evento desconhecido, trace vazio e conteúdo HTML/script exibido como texto.

### Implementation for User Story 2

- [X] T018 [US2] Criar `web/src/components/TracePanel.vue` e `web/src/components/TraceEventItem.vue` usando o formatador de `web/src/lib/trace.ts`, com `<ol>` na ordem recebida, tipo/`node`/campos por tipo, fallback genérico para desconhecidos, estado vazio explicativo e renderização exclusivamente textual (sem `v-html`/`innerHTML`), conforme `data-model.md §1`.
- [X] T019 [US2] Estender `web/src/components/MessageItem.vue`, `ChatPanel.vue` e `web/src/App.vue` com o botão "Ver raciocínio" (`aria-expanded`/`aria-controls`), estado `ChatItem.traceOpen` e renderização de `TracePanel.vue` para o trace da resposta, sem perder a conversa ao recolher; validar com `web/src/tests/trace-panel.test.ts`.

**Checkpoint**: US2 funcional e testável sobre a US1, sem quebrar o chat.

---

## Phase 5: User Story 3 - Aprovar ou negar ação pendente (202) (Priority: P1)

**Goal**: Resposta `202` no histórico vira cartão com descrição da ação pendente e botões "Aprovar"/"Negar", envio único da decisão, estados de processamento/sucesso/erro/retry e resultado com resposta/trace.

**Independent Test**: Simular `202` no cliente fake, verificar cartão com `approval.description` e "Aprovar"/"Negar", clique único sem duplicar requisição, estados finais "Aprovado"/"Negado", resultado com `answer`/`trace` e "Ver raciocínio", erro com "Tentar novamente", `202` malformado tratado e respostas `404`/`409` como erro não concluído.

### Tests for User Story 3

- [X] T020 [P] [US3] Escrever `web/src/tests/approval-card.test.ts` cobrindo `data-model.md §2.3` (`ChatPending.approval.id`, `ChatPending.approval.description`, `ChatPending.requestId`, `ChatPending.trace`, `ChatPending.metrics`), `§2.4` (`ApprovalDecisionRequest.decision`, `ApprovalDecisionResponse.requestId`, `ApprovalDecisionResponse.status`, `ApprovalDecisionResponse.answer`, `ApprovalDecisionResponse.trace`, `ApprovalDecisionResponse.metrics`), `§4` (`ApprovalCardState.id`, `ApprovalCardState.approvalId`, `ApprovalCardState.requestId`, `ApprovalCardState.description`, `ApprovalCardState.state`, `ApprovalCardState.decision`, `ApprovalCardState.error`, `ApprovalCardState.trace`, `ApprovalCardState.result`, `ApprovalCardState.traceOpen`), envio único, clique duplo, sucesso Aprovar/Negar, falha/retry, `202` malformado e `404`/`409`.

### Implementation for User Story 3

- [X] T021 [US3] Estender `web/src/lib/chat-state.ts` com os estados e transições de aprovação (`pending → submitting → approved/denied/error`, retry com a mesma decisão, estados finais sem reenvio) conforme `data-model.md §4` (`ApprovalCardState.id`, `ApprovalCardState.approvalId`, `ApprovalCardState.requestId`, `ApprovalCardState.description`, `ApprovalCardState.state`, `ApprovalCardState.decision`, `ApprovalCardState.error`, `ApprovalCardState.trace`, `ApprovalCardState.result`, `ApprovalCardState.traceOpen`); cobrir em `web/src/tests/approval-state.test.ts`.
- [X] T022 [US3] Estender `web/src/lib/api-client.ts` com `decideApproval(approvalId, decision)` (`POST {apiUrl}/approvals/{approvalId}`) validando `ApprovalDecisionRequest.decision` e `ApprovalDecisionResponse.requestId`, `ApprovalDecisionResponse.status`, `ApprovalDecisionResponse.answer`, `ApprovalDecisionResponse.trace` e `ApprovalDecisionResponse.metrics` com `api-schemas.ts`, codificando o id e traduzindo `404`/`409`/rede/JSON inválido; estender `web/src/tests/api-client.test.ts`.
- [X] T023 [US3] Estender `web/src/composables/useChat.ts` para transformar `ChatPending` em cartão, acionar `decideApproval`, bloquear envio duplicado, refletir `ApprovalCardState.state`/`decision`/`error`/`result` e adicionar mensagem de assistente com `answer`/`trace` quando a decisão retornar resultado; estender `web/src/tests/use-chat.test.ts` e `web/src/tests/chat-state.test.ts`.
- [X] T024 [US3] Criar `web/src/components/ApprovalCard.vue` com `<article>`/heading "Ação aguardando aprovação", `ApprovalCardState.description`, botões "Aprovar"/"Negar" com hierarquia visual, `disabled` e estado "Enviando…" durante `ApprovalCardState.state = "submitting"`, estado final "Aprovado"/"Negado" não apenas por cor, `role="alert"` + "Tentar novamente" no erro e regiões vivas acessíveis.
- [X] T025 [US3] Integrar `ApprovalCard.vue` em `web/src/components/ChatPanel.vue`, `MessageItem.vue` e `web/src/App.vue` para renderizar itens de aprovação de `ChatItem`, tratar `202` malformado como erro tratado e, quando houver `answer`/`trace` no resultado, exibir mensagem de assistente com "Ver raciocínio" usando `MessageItem.vue`/`TracePanel.vue` (US2); validar com `web/src/tests/approval-card.test.ts`.

**Checkpoint**: US3 funcional com cartão acessível, decisão única e integração com trace.

---

## Phase 6: User Story 4 - Abrir a war room em `/opspilot/` com API cross-origin (Priority: P1)

**Goal**: Build/serve sob `/opspilot/` e CORS com allowlist no backend Express, inclusive preflight e respostas de erro.

**Independent Test**: `npm --prefix web run build && npm --prefix web run preview` abrir `/opspilot/` sem 404 de assets; no backend, preflight/`POST /chat` de origem permitida recebem cabeçalhos CORS, origem negada não recebe `Access-Control-Allow-Origin`, e respostas `400`/`500` de origem permitida também recebem.

### Tests for User Story 4

- [X] T026 [P] [US4] Criar `src/tests/cors.test.ts` cobrindo `parseCorsOrigins` e `resolveCorsHeaders` para `data-model.md §6` (`CorsConfig.envVar`, `CorsConfig.defaultOrigins`, `CorsConfig.emptyValue`, `CorsConfig.normalization`, `CorsConfig.methods`, `CorsConfig.allowedHeaders`, `CorsConfig.exposedHeaders`, `CorsConfig.credentials`, `CorsConfig.wildcard`, `CorsConfig.vary`).

### Implementation for User Story 4

- [X] T027 [US4] Criar `src/http/cors.ts` com funções puras `parseCorsOrigins`/`resolveCorsHeaders` e `createCorsMiddleware` implementando `CorsConfig.envVar`, `CorsConfig.defaultOrigins`, `CorsConfig.emptyValue`, `CorsConfig.normalization`, `CorsConfig.methods`, `CorsConfig.allowedHeaders`, `CorsConfig.exposedHeaders`, `CorsConfig.credentials`, `CorsConfig.wildcard` e `CorsConfig.vary` de `data-model.md §6`, com preflight `OPTIONS` → `204`.
- [X] T028 [US4] Registrar o middleware CORS em `src/http/server.ts` antes de `express.json()`, das rotas e do middleware de erro, lendo `CorsConfig.envVar` (`OPSPILOT_CORS_ORIGINS`) via `env` de `AppDependencies`/`process.env` no `startServer`, e adicionar a variável comentada/valor local em `.env.example`.
- [X] T029 [US4] Criar `src/tests/http-cors.test.ts` de integração com `createApp` cobrindo preflight permitido `204`, preflight negado sem `Access-Control-Allow-Origin`, `POST /chat` permitido, origem negada, resposta de erro `400`/`500` de origem permitida com CORS, `Vary: Origin`, `Expose-Headers` e `OPSPILOT_CORS_ORIGINS` customizada via `env`.
- [X] T030 [P] [US4] Adicionar `web/src/tests/base-path.test.ts` verificando `import.meta.env.BASE_URL === "/opspilot/"` e ajustar `web/vite.config.ts` se necessário para garantir `base: "/opspilot/"` no build/preview.

**Checkpoint**: Base `/opspilot/` e CORS backend validados independentemente.

---

## Phase 7: User Story 5 - Configurar a URL da API pela engrenagem (Priority: P2)

**Goal**: Engrenagem abre diálogo acessível para configurar a URL da API, com validação, normalização, persistência no navegador e aplicação imediata.

**Independent Test**: Abrir o diálogo pela engrenagem, ver a URL atual, salvar URL válida e verificar uso nas próximas chamadas + persistência após recriar a app/simular reload; URL inválida não salva e mostra erro inline; cancelar/Escape mantém a anterior; restaurar padrão funciona; foco é preso no diálogo e devolvido à engrenagem.

### Tests for User Story 5

- [X] T031 [P] [US5] Criar `web/src/tests/settings-dialog.test.ts` cobrindo abertura pela engrenagem, exibição de `ApiSettings.apiUrl`, salvar/normalizar/persistir/`ApiSettings.storageKey`, usar a nova URL nas chamadas, rejeitar inválida com `ApiSettings.validationError`/`aria-invalid`/`aria-describedby`, cancelar/fechar/Escape, `ApiSettings.defaultApiUrl` + restaurar padrão, persistência após nova montagem, `ApiSettings.dialogOpen` e foco preso/devolvido.

### Implementation for User Story 5

- [X] T032 [US5] Criar `web/src/composables/useApiSettings.ts` gerenciando `ApiSettings.apiUrl`, `ApiSettings.defaultApiUrl`, `ApiSettings.storageKey`, `ApiSettings.validationError` e `ApiSettings.dialogOpen` com leitura/escrita via `api-url.ts`, normalização/validação no salvar, cancelamento sem alteração, restauração do padrão e fallback quando `localStorage` falha; cobrir com `web/src/tests/api-settings.test.ts`.
- [X] T033 [US5] Criar `web/src/components/SettingsDialog.vue` com diálogo modal acessível (`role="dialog"`, `aria-modal="true"`, `aria-labelledby`), campo rotulado "URL da API", botões "Salvar", "Cancelar"/"Fechar" e "Restaurar padrão", erro inline com `aria-invalid`/`aria-describedby` a partir de `ApiSettings.validationError`, foco inicial, armadilha de foco, `Escape` e foco devolvido ao gatilho.
- [X] T034 [US5] Integrar o botão de engrenagem em `web/src/components/AppHeader.vue` e `web/src/App.vue` com `useApiSettings`/`SettingsDialog.vue`, fazendo o cliente HTTP usar `ApiSettings.apiUrl` em todas as chamadas de chat/aprovação (`apiUrl` atualizada sem reload e persistida em `storageKey`), mantendo `validationError`/`dialogOpen` sincronizados; validar com `web/src/tests/settings-dialog.test.ts` e `web/src/tests/api-settings.test.ts`.

**Checkpoint**: US5 funcional e independente das demais histórias.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Documentação, revisão de acessibilidade/segurança e validação final.

- [X] T035 [P] Atualizar `AGENTS.md` com os comandos do frontend (`npm --prefix web run dev/preview/build/typecheck/test`) e conferir que `specs/018-war-room-web/quickstart.md` corresponde aos scripts reais; ajustar `web/AGENTS.md` apenas se necessário sem remover as regras existentes.
- [X] T036 [P] Revisar `web/src/components/**`, `web/src/composables/**`, `web/src/lib/**` e `web/src/styles/**`: confirmar ausência de `v-html`/`innerHTML` com dados da API, nomes acessíveis, foco visível, teclado, regiões vivas, contraste AA claro/escuro, `prefers-reduced-motion`, alvos de toque e ausência de segredos/console de dados sensíveis; corrigir e adicionar testes de regressão quando encontrar lacunas.
- [X] T037 Executar a validação completa do `specs/018-war-room-web/quickstart.md`: `npm run typecheck`, `npm test`, `npm --prefix web run typecheck`, `npm --prefix web run test`, `npm --prefix web run build` (assets sob `/opspilot/`), preview/`curl` de CORS permitido/negado/erro e fluxo manual de chat/trace; corrigir qualquer regressão em `web/src/**`, `src/http/**` e seus testes antes de concluir.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: sem dependências; T002/T003/T004 podem rodar em paralelo após T001.
- **Foundational (Phase 2)**: depende de Setup; **bloqueia todas as histórias**.
  - T005 → T006;
  - T007 → T009/T010;
  - T008 depende de T007;
  - T009 depende de T008;
  - T010 depende de T006/T008;
  - T011 depende de T009/T010.
- **User Stories (Phase 3+)**: todas dependem de Foundational. US2/US3 podem ser feitas em paralelo com US4/US5; US2 e US3 compartilham `MessageItem.vue`/`ChatPanel.vue`/`useChat.ts` com US1 (ver dependências internas abaixo).
- **Polish (Phase 8)**: depende de todas as histórias.

### User Story Dependencies

- **US1 (P1, MVP)**: pode começar após Foundational; T016 depende de T012–T015.
- **US2 (P1)**: pode começar após Foundational; T018 depende de T007/T017; T019 depende de T016 (US1) e T018.
- **US3 (P1)**: pode começar após Foundational; T021 depende de T009; T022 depende de T010; T023 depende de T011/T021/T022; T024 depende de T020; T025 depende de T019 (US2) para resultado com "Ver raciocínio", T023/T024 e T016.
- **US4 (P1)**: pode começar após Foundational; T027 depende de T026 (teste puro), T028 de T027, T029 de T028; T030 é independente do backend.
- **US5 (P2)**: pode começar após Foundational; T031 teste primeiro; T032 depende de T006/T031; T033 depende de T031/T032; T034 depende de T033 e T016 (integração no App).

### Within Each User Story

- Escrever teste e confirmar falha antes da implementação correspondente.
- Módulos puros/estado antes de serviços/composables, depois componentes e integração.
- Cada história só é concluída com seus testes verdes e sem regressão nas anteriores.

### Parallel Opportunities

- Setup: T002, T003, T004 em paralelo após T001.
- Foundational: T005 e T007 em paralelo; depois T006/T008/T009 em paralelo quando as dependências permitirem; T010 após T006/T008; T011 após T009/T010.
- US1: T012 (testes) e T013/T014/T015 (componentes) em arquivos diferentes; T016 integra.
- US2: T017 (testes) em paralelo com US3/US4/US5; T018 depois de T007; T019 após T016/T018.
- US3: T020 (testes), T021/T022/T024 em arquivos diferentes; T023 e T025 após seus módulos.
- US4: T026 e T030 em paralelo; T027 depois de T026; T028/T029 sequenciais no backend.
- US5: T031 (testes) em paralelo com T032/T033 após T006; T034 por último.
- Polish: T035 e T036 em paralelo; T037 por último.

---

## Parallel Example: User Story 1

```bash
# Testes primeiro:
Task: "T012 [P] [US1] Escrever web/src/tests/chat-flow.test.ts"

# Componentes independentes em paralelo:
Task: "T013 [P] [US1] Criar web/src/components/AppHeader.vue"
Task: "T014 [P] [US1] Criar web/src/components/ChatComposer.vue"
Task: "T015 [P] [US1] Criar web/src/components/ChatPanel.vue e MessageItem.vue"

# Integração após os componentes:
Task: "T016 [US1] Integrar useChat/AppHeader/ChatPanel/ChatComposer em web/src/App.vue"
```

## Parallel Example: User Story 3

```bash
Task: "T020 [P] [US3] Escrever web/src/tests/approval-card.test.ts"
Task: "T021 [US3] Estender web/src/lib/chat-state.ts e testes de aprovação"
Task: "T022 [US3] Estender web/src/lib/api-client.ts com decideApproval"
Task: "T024 [US3] Criar web/src/components/ApprovalCard.vue"
# Depois:
Task: "T023 [US3] Estender web/src/composables/useChat.ts"
Task: "T025 [US3] Integrar ApprovalCard em ChatPanel/MessageItem/App"
```

## Parallel Example: User Story 4

```bash
Task: "T026 [P] [US4] Criar src/tests/cors.test.ts"
Task: "T030 [P] [US4] Criar web/src/tests/base-path.test.ts"
Task: "T027 [US4] Criar src/http/cors.ts"
# Depois:
Task: "T028 [US4] Registrar CORS em src/http/server.ts e .env.example"
Task: "T029 [US4] Criar src/tests/http-cors.test.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Completar Setup (Phase 1) e Foundational (Phase 2).
2. Completar US1 (Phase 3) até `web/src/tests/chat-flow.test.ts` verde.
3. **Parar e validar** o chat isoladamente com cliente fake (e API local se disponível).
4. Entregar/demonstrar o MVP do chat.

### Incremental Delivery

1. Setup + Foundational → base pronta.
2. US1 → chat funcional (MVP).
3. US2 → trace tipado com "Ver raciocínio".
4. US3 → cartão de aprovação `202`.
5. US4 → build `/opspilot/` e CORS backend.
6. US5 → engrenagem/URL da API persistida.
7. Polish → docs, revisão de a11y/segurança e quickstart completo.

### Parallel Team Strategy

- Após Foundational: uma pessoa pode seguir US1→US2, outra US3, outra US4, outra US5; resolver conflitos de integração em `App.vue`, `ChatPanel.vue`, `MessageItem.vue` e `useChat.ts` em ordem de prioridade (US1 → US2/US3 → US5).

---

## Notes

- `[P]` indica arquivos diferentes e sem dependência de tarefa incompleta.
- Testes em `web/src/tests/**` (Vitest) e `src/tests/**` (node:test/tsx).
- Nenhuma tarefa deve expor segredos, ler `.env` ou renderizar HTML da API.
- O contrato `202`/decisão é assumido (`contracts/http-war-room-api.md`); o gatilho de negócio no backend permanece fora do escopo.
- Commit após cada tarefa ou grupo lógico; manter `npm run typecheck`, `npm test`, `npm --prefix web run typecheck` e `npm --prefix web run test` verdes.
