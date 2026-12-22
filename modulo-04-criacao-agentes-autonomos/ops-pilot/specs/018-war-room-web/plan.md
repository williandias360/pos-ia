# Implementation Plan: War room web do OpsPilot

**Branch**: `018-war-room-web` | **Date**: 2026-12-17 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/018-war-room-web/spec.md`

## Summary

Construir a war room web em `web/` (Vite + Vue 3 + TypeScript) publicada sob `/opspilot/`, com chat consumindo `POST /chat`, controle "Ver raciocínio" abrindo o trace tipado da resposta, cartão de aprovar/negar quando `/chat` responder `202`, engrenagem para configurar a URL da API com persistência no navegador e CORS com allowlist no backend Express. A interface segue as regras de `web/AGENTS.md` (hierarquia, espaçamento em escala, estados vazios/erro/carregamento, dark mode e acessibilidade). O backend muda apenas na borda HTTP (middleware CORS e exemplo de ambiente); o gatilho de negócio que emite `202` e a continuidade da ação aprovada permanecem fora desta feature, com a UI validada contra o contrato assumido e servidor stub nos testes.

## Technical Context

**Language/Version**: TypeScript ESM com `strict: true`; Node.js 24 LTS no backend; Vue 3 SFC com `<script setup lang="ts">` e `vue-tsc` no frontend

**Primary Dependencies**: backend existente (`express`, `zod`, `node:sqlite`, `node:test` via `tsx`), sem nova dependência de runtime; frontend novo em `web/`: `vue` 3, `vite`, `@vitejs/plugin-vue`, `typescript`, `vue-tsc`, `zod`, `vitest`, `@vue/test-utils`, `happy-dom`

**Storage**: backend sem alteração de schema (SQLite existente intacto); frontend usa `localStorage` apenas para a URL da API (`opspilot.war-room.api-url`); conversa e estados vivem em memória na página

**Testing**: backend com `node:test` + `tsx` em `src/tests/**` (novos `cors.test.ts` e `http-cors.test.ts`); frontend com Vitest + `@vue/test-utils` + `happy-dom` em `web/src/tests/**`, com `fetch`/storage injetados e respostas determinísticas (sem rede); comandos: `npm run typecheck`, `npm test`, `npm --prefix web run typecheck`, `npm --prefix web run test`

**Target Platform**: navegadores modernos (desktop e mobile a partir de 360 px), SPA estática servida em `/opspilot/`; API HTTP Express em Node.js 24

**Project Type**: aplicação web (backend Express existente em `src/` + frontend SPA novo em `web/`)

**Performance Goals**: feedback visual imediato ao enviar mensagem, abrir trace, acionar aprovação e salvar configuração; nenhuma requisição duplicada por clique/envio; chat aguarda a resposta do servidor sem timeout adicional no cliente; renderização de trace grande com rolagem sem travar a tela

**Constraints**: caminho base `/opspilot/` em assets e preview; entrada externa validada com `zod`/parser de URL; nenhum `v-html`/`innerHTML` com conteúdo da API; URL da API persistida apenas no navegador (sem segredos); CORS por allowlist configurável em `OPSPILOT_CORS_ORIGINS` (padrões locais de dev), sem credenciais; regras de `web/AGENTS.md` obrigatórias; contrato `202`/decisão assumido e isolado no cliente HTTP; sem alterações em rotas existentes além do middleware CORS

**Scale/Scope**: uma tela principal (header, chat, compositor, diálogo de configurações, painel de trace, cartão de aprovação); ~10 componentes Vue, ~6 módulos puros em `web/src/lib`, 1 middleware CORS em `src/http/cors.ts`; sem novas tabelas, sem autenticação, sem roteamento além de `/opspilot/`

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Princípio | Avaliação | Evidência no plano |
|-----------|-----------|--------------------|
| 1. Camadas explícitas (http/cli → controller → service → model) | PASS | Backend: CORS fica na borda HTTP (`src/http/cors.ts` + registro em `server.ts`) sem tocar domínio. Frontend: componentes Vue → composables/client HTTP → módulos puros de estado/API (`web/src/lib`) sem IO no domínio |
| 2. Validações na fronteira com `zod` | PASS | Respostas de `/chat`, `202`, decisão e payloads de erro validadas com `zod` no cliente; URL da API validada/normalizada antes de virar configuração; env de CORS interpretada em função pura na borda |
| 3. Erros são domínios | PASS | Erros de API/URL/resposta malformada modelados como tipos/classes (`ApiError`, `InvalidApiUrlError`, etc.) e traduzidos em mensagens amigáveis na UI; backend mantém payloads de erro existentes com CORS aplicado |
| 4. Teste é parte da tarefa | PASS | Funções puras e componentes cobertos por Vitest (estados, tipos de trace, `202`, URL, acessibilidade básica); CORS coberto por testes puros e integração HTTP com `createApp`; typecheck/test backend e web verdes |
| 5. Segurança por padrão | PASS | Conteúdo da API renderizado como texto (sem HTML executável); nenhum segredo no repo/localStorage; CORS com allowlist (sem wildcard por padrão); testes não leem `.env` |
| 6. Spec antes de código | PASS | Spec `018-war-room-web` validada em `specs/018-war-room-web/spec.md` antes deste plano |
| 7. Pequeno e reversível | PASS | Sequência: CORS backend → scaffold/tokens `web/` → módulos puros (URL, trace, parsers, estado) → cliente HTTP → componentes → integração/ajustes de script e documentação; cada tarefa cabe em um commit |
| 8. Funções puras | PASS | `parseCorsOrigins`/`resolveCorsHeaders`, `normalizeApiUrl`, `buildChatUrl`/`buildApprovalUrl`, `formatTraceEvent`, parsers de resposta e transições de estado do chat/aprovação são funções puras testáveis |
| 9. Persistência SQLite local | PASS (N/A) | Sem novas tabelas ou queries; persistência operacional existente não é alterada. A preferência de URL vive no navegador por requisito de UI, não é estado operacional do servidor |

**Pós-design (Phase 1)**: Reavaliado após `research.md`, `data-model.md`, `contracts/` e `quickstart.md`; todos os princípios permanecem PASS. Nenhuma entrada em Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/018-war-room-web/
├── spec.md                              # Spec de funcionalidade (/speckit.specify)
├── checklists/
│   └── requirements.md                  # Checklist de qualidade da spec
├── plan.md                              # Este arquivo (/speckit.plan)
├── research.md                          # Decisões técnicas (Phase 0)
├── data-model.md                        # Entidades, tipos, estados e validações (Phase 1)
├── quickstart.md                        # Cenários de validação (Phase 1)
├── contracts/
│   ├── http-war-room-api.md             # Contrato consumido pela UI: POST /chat, 202 e decisão
│   ├── http-cors.md                     # Contrato CORS do backend (allowlist, preflight, erros)
│   └── ui-war-room.md                   # Contrato de UI: estrutura, interações, estados e a11y
└── tasks.md                             # Phase 2 (/speckit.tasks — não criado aqui)
```

### Source Code (repository root)

```text
src/
├── http/
│   ├── cors.ts                          # NOVO: parse da allowlist e middleware CORS (funções puras + borda)
│   ├── server.ts                        # Registra CORS antes de rotas/JSON; lê env
│   └── ...                              # Sem alteração de contrato de rotas existentes
├── tests/
│   ├── cors.test.ts                     # NOVO: parseCorsOrigins/resolveCorsHeaders (puro)
│   └── http-cors.test.ts                # NOVO: preflight, origem permitida/negada, erros com CORS

web/                                     # NOVO pacote frontend (Vite + Vue 3 + TS)
├── AGENTS.md                            # Regras de UI já existentes (seguir)
├── package.json                         # Scripts dev/build/preview/test/typecheck
├── vite.config.ts                       # base: "/opspilot/", plugin Vue, Vitest/happy-dom
├── tsconfig.json                        # strict, DOM, tipos Vite/Vitest
├── index.html                           # Entrada do app
└── src/
    ├── main.ts                          # Bootstrap Vue
    ├── App.vue                          # Composição: header, chat, diálogo de configurações
    ├── styles/
    │   ├── tokens.css                   # Tokens semânticos claro/escuro e escala de espaçamento
    │   └── base.css                     # Reset, foco visível, reduced motion, utilitários a11y
    ├── lib/
    │   ├── api-url.ts                   # Default env, normalização/validação, storage
    │   ├── api-client.ts                # fetch injetável; POST /chat e decisão de aprovação
    │   ├── api-schemas.ts               # Schemas zod de respostas (200, 202, erro, decisão)
    │   ├── trace.ts                     # TraceEvent tipado, parser tolerante e formatador
    │   ├── chat-state.ts                # Transições puras de mensagens/aprovação/conversa
    │   └── errors.ts                    # Erros de domínio da UI e tradução de falhas
    ├── composables/
    │   ├── useApiSettings.ts            # Estado da URL + persistência + diálogo
    │   └── useChat.ts                   # Orquestra envio, retry, nova conversa, decisões
    ├── components/
    │   ├── AppHeader.vue                # Título, nova conversa, botão engrenagem
    │   ├── ChatPanel.vue                # Lista de mensagens, vazio/loading/erro
    │   ├── MessageItem.vue              # Bolha + "Ver raciocínio" (aria-expanded)
    │   ├── TracePanel.vue               # Trace ordenado e estado vazio
    │   ├── TraceEventItem.vue           # Renderização tipada por evento
    │   ├── ApprovalCard.vue             # Descrição, Aprovar/Negar, estados/retry
    │   ├── ChatComposer.vue             # Formulário com label, validação e envio
    │   └── SettingsDialog.vue           # URL da API, salvar/cancelar/restaurar, foco
    └── tests/                           # Vitest + @vue/test-utils + happy-dom
        ├── api-url.test.ts
        ├── trace.test.ts
        ├── api-client.test.ts
        ├── chat-state.test.ts
        ├── app.test.ts                  # fluxo de chat, erro/retry, nova conversa
        ├── trace-panel.test.ts          # abertura/fechamento, tipos e vazio
        ├── approval-card.test.ts        # 202, aprovar/negar, envio único, erro/retry
        └── settings-dialog.test.ts      # validação, persistência, foco/teclado
```

**Structure Decision**: O projeto permanece single-project no backend (`src/`) e ganha um pacote frontend isolado em `web/`, com dependências e scripts próprios (`vite`, `vue`, `vitest`) para não misturar o build do servidor Node com o bundle do navegador. No backend, CORS é um arquivo novo na borda HTTP (`src/http/cors.ts`) registrado em `createApp` antes do parser JSON e das rotas, com funções puras separadas para cálculo dos cabeçalhos e testes em `src/tests/**`. No frontend, lógica pura fica em `web/src/lib/`, orquestração em `web/src/composables/`, apresentação em `web/src/components/`, estilos/tokens em `web/src/styles/` e testes em `web/src/tests/**` (convenção `src/tests/**` adaptada ao pacote `web/`). O arquivo `web/AGENTS.md` continua sendo a fonte das regras de UI.

## Complexity Tracking

> **Fill ONLY if Constitution Check has violations that must be justified**

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| (nenhuma) | — | — |
