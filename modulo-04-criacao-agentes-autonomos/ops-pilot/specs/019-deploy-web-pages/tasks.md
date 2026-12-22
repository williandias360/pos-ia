# Tasks: Deploy do web/ no GitHub Pages via Actions

**Input**: Design documents from `/specs/019-deploy-web-pages/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/deploy-workflow.md, contracts/readme.md, quickstart.md

**Tests**: Incluídos porque o projeto exige teste para toda mudança e o plano define testes de contrato para workflow e README em `src/tests/deploy-workflow.test.ts`; escrever os testes antes da implementação e confirmar falha antes de criar os arquivos correspondentes.

**Organization**: Tarefas agrupadas por história de usuário (`US1`, `US2`, `US3`) para implementação e validação incrementais.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Pode rodar em paralelo (arquivos diferentes, sem dependência de tarefa incompleta)
- **[Story]**: História de usuário atendida (`US1`, `US2`, `US3`)
- Caminhos relativos ao projeto OpsPilot (`modulo-04-criacao-agentes-autonomos/ops-pilot/`), exceto `.github/workflows/deploy-web.yml`, que fica na raiz do repositório Git (dois níveis acima do projeto).

## Path Conventions

- Projeto OpsPilot: raiz em `modulo-04-criacao-agentes-autonomos/ops-pilot/`
- Workflow de Pages: `<git-root>/.github/workflows/deploy-web.yml` (relativo ao projeto: `../../.github/workflows/deploy-web.yml`)
- Frontend existente: `web/` (build em `web/dist`)
- Testes de contrato desta feature: `src/tests/deploy-workflow.test.ts` (node:test + tsx) e ajuste opcional em `web/src/tests/base-path.test.ts`
- README do projeto: `README.md` na raiz do projeto OpsPilot

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Criar o helper de leitura de arquivos compartilhado pelos testes de contrato do workflow na raiz do Git e do README do projeto.

- [X] T001 [P] Criar `src/tests/helpers/repo-files.ts` com funções puras baseadas em `node:fs` e `node:path` (`readProjectFile`, `readRepoFile`, `projectRoot`, `gitRoot`) para ler `README.md` na raiz do projeto e `.github/workflows/deploy-web.yml` na raiz do Git a partir de `import.meta.url`, sem depender do diretório de execução.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Estabelecer o arquivo de testes de contrato e a base de comandos reais usados pelo workflow e pelo README. Nenhuma história deve começar antes de T002.

- [X] T002 [P] Criar `src/tests/deploy-workflow.test.ts` com testes-base que leem `package.json` e `web/package.json` via `src/tests/helpers/repo-files.ts` e garantem a existência dos scripts reais usados pelo deploy e pela documentação (`dev`, `test`, `typecheck`, `build`, `preview`, `dev:web`, `preview:web`, `build:web`, `test:web`, `typecheck:web`), além de helpers de asserção textual reutilizados pelas histórias.

**Checkpoint**: Infraestrutura de testes de contrato pronta.

---

## Phase 3: User Story 1 - Publicar a war room automaticamente no GitHub Pages (Priority: P1) 🎯 MVP

**Goal**: Publicar a war room no GitHub Pages via Actions com build de `web/`, artefato de `web/dist` e deploy no ambiente `github-pages`, permissões mínimas, concorrência e gatilhos restritos à branch principal/acionamento manual.

**Independent Test**: Executar os testes de contrato do workflow e simular o build com a base de Pages (`/pos-ia/opspilot/`); inspecionar que o workflow tem os gatilhos, permissões, ações, concorrência e comandos esperados e que o artefato referencia apenas o build estático.

### Tests for User Story 1

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [X] T003 [US1] Adicionar em `src/tests/deploy-workflow.test.ts` os testes de contrato do workflow de Pages, cobrindo `data-model.md §1 DeployWorkflow` (`name`, `triggers.push.branches`, `triggers.push.paths`, `triggers.workflow_dispatch`, `triggers.pull_request`, `permissions.top`, `concurrency.group`, `concurrency.cancel-in-progress`, `env.PROJECT_DIR`, `jobs.build`, `jobs.build.steps[checkout]`, `jobs.build.steps[setup-node]`, `jobs.build.steps[install]`, `jobs.build.steps[build]`, `jobs.build.steps[upload]`, `jobs.deploy.needs`, `jobs.deploy.environment.name`, `jobs.deploy.environment.url`, `jobs.deploy.permissions`, `jobs.deploy.steps[deploy]`, `secrets`), `data-model.md §3 PagesDeployment` (`environment`, `page_url`, `public_url`, `status`) e `contracts/deploy-workflow.md`: gatilhos `push` em `main` com paths de `web/` e do workflow + `workflow_dispatch`, ausência de `pull_request`, permissões mínimas (`contents: read` no topo; `contents: read`, `pages: write`, `id-token: write` no deploy), ausência de `write-all`/`secrets.`, `concurrency: pages` com `cancel-in-progress: false`, `actions/checkout@v7` com `persist-credentials: false`, `actions/setup-node@v7` com Node 24 e cache do lockfile de `web/`, `npm --prefix web ci --no-audit --no-fund`, `npm --prefix web run build -- --base="/${GITHUB_REPOSITORY#*/}/opspilot/"`, `actions/upload-pages-artifact@v5`, `actions/deploy-pages@v5`, `environment: github-pages` e `url: ${{ steps.deployment.outputs.page_url }}`.

### Implementation for User Story 1

- [X] T004 [US1] Criar `.github/workflows/deploy-web.yml` na raiz do Git implementando `data-model.md §1 DeployWorkflow` (todos os campos e regras de validação: `name`, `triggers.push.branches`, `triggers.push.paths`, `triggers.workflow_dispatch`, `triggers.pull_request`, `permissions.top`, `concurrency.group`, `concurrency.cancel-in-progress`, `env.PROJECT_DIR`, `jobs.build`, `jobs.build.steps[checkout]`, `jobs.build.steps[setup-node]`, `jobs.build.steps[install]`, `jobs.build.steps[build]`, `jobs.build.steps[upload]`, `jobs.deploy.needs`, `jobs.deploy.environment.name`, `jobs.deploy.environment.url`, `jobs.deploy.permissions`, `jobs.deploy.steps[deploy]`, `secrets`), `data-model.md §2 PagesArtifact` (`artifact_name`, `source_path`, `included_files`, `excluded_files`, `include_hidden_files`, `retention_days`), `data-model.md §3 PagesDeployment` (`environment`, `page_url`, `public_url`, `status`) e `contracts/deploy-workflow.md`, com `PROJECT_DIR: modulo-04-criacao-agentes-autonomos/ops-pilot`, jobs `build` e `deploy`, artefato em `web/dist` e deploy no ambiente `github-pages`.

- [X] T005 [US1] Validar a US1 localmente com `npm test` (testes de contrato do workflow) e simular o build de Pages com `npm --prefix web run build -- --base="/pos-ia/opspilot/"`, conferindo que `web/dist/index.html` referencia `/pos-ia/opspilot/assets/...` e que o arquivo de workflow existe na raiz do Git; corrigir o workflow se algum contrato falhar.

**Checkpoint**: Workflow de Pages completo, coberto por testes de contrato e com build de Pages validado localmente.

---

## Phase 4: User Story 2 - Entender deploy e execução local pelo README (Priority: P1)

**Goal**: Criar o README do projeto OpsPilot documentando uso local, validação, deploy no Pages, URL pública `/opspilot/`, habilitação do Pages, permissões, configuração da URL da API e CORS.

**Independent Test**: Ler o README e conseguir executar os comandos locais, identificar a URL pública e os passos de deploy, sem consultar outros arquivos; os testes de contrato do README passam.

### Tests for User Story 2

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [X] T006 [US2] Adicionar em `src/tests/deploy-workflow.test.ts` os testes de contrato do README, cobrindo `data-model.md §4 ReadmeDocument` (seções `Visão geral`, `Pré-requisitos`, `Instalação`, `Configuração de ambiente`, `Execução local`, `Validação`, `Deploy no GitHub Pages`, `Integração com a API`, `Troubleshooting` e regras de validação) e `contracts/readme.md`: existência de `README.md` na raiz do projeto, comandos `npm install`, `npm --prefix web install`, `npm run dev`, `npm run dev:web`, `npm run test`, `npm run typecheck`, `npm run test:web`, `npm run typecheck:web`, `npm run build:web`, `npm run preview:web`, menção a `.github/workflows/deploy-web.yml`, `workflow_dispatch`, Pages com origem "GitHub Actions", permissões `contents: read`/`pages: write`/`id-token: write`, URL pública com `/opspilot/` (exemplo `https://williandias360.github.io/pos-ia/opspilot/`), `VITE_API_URL`, `OPSPILOT_CORS_ORIGINS`, origem do Pages sem caminho (`https://williandias360.github.io`), troubleshooting e ausência de segredos/valores reais de `.env`.

### Implementation for User Story 2

- [X] T007 [US2] Criar `README.md` na raiz do projeto OpsPilot em pt-BR, implementando `data-model.md §4 ReadmeDocument` (todas as seções `Visão geral`, `Pré-requisitos`, `Instalação`, `Configuração de ambiente`, `Execução local`, `Validação`, `Deploy no GitHub Pages`, `Integração com a API`, `Troubleshooting` e regras de validação) e `contracts/readme.md`: visão geral do OpsPilot e da war room, Node 24 LTS, instalação backend/frontend, instrução de configurar `.env` local sem expor valores, execução local (`npm run dev`, `npm run dev:web` em `http://localhost:5173/opspilot/`, preview em `http://localhost:4173/opspilot/`), validação, deploy via `.github/workflows/deploy-web.yml` (gatilhos, Pages → GitHub Actions, permissões, URL pública `https://williandias360.github.io/pos-ia/opspilot/`, base `/<repo>/opspilot/` no CI vs `/opspilot/` local, domínio customizado), configuração da API (`VITE_API_URL`, fallback `http://localhost:3000`, engrenagem) e CORS (`OPSPILOT_CORS_ORIGINS` com origem `https://williandias360.github.io`), troubleshooting e nenhuma informação secreta.

- [X] T008 [US2] Revisar/complementar `README.md` confrontando cada comando e variável com `package.json`, `web/package.json` e `.env.example` (sem ler `.env`), garantindo que não haja comandos inexistentes, referências a segredos/valores reais ou instruções de leitura/impressão de `.env`; executar os testes de contrato do README e corrigir divergências.

**Checkpoint**: README completo, validado por testes de contrato e revisado contra os scripts reais.

---

## Phase 5: User Story 3 - Garantir que o deployment respeite o caminho base `/opspilot/` (Priority: P2)

**Goal**: Garantir que o build local continue em `/opspilot/`, o build do Pages use a base do projeto seguida de `/opspilot/`, e o artefato contenha apenas os arquivos estáticos de `web/dist`.

**Independent Test**: Rodar os testes de base local e de contrato do artefato; gerar build com base de Pages e com base local e inspecionar `web/dist/index.html` e o conteúdo de `web/dist` sem fontes, testes, `node_modules` ou `.env`.

### Tests for User Story 3

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [X] T009 [US3] Estender `src/tests/deploy-workflow.test.ts` com testes de contrato de base e artefato, cobrindo `data-model.md §2 PagesArtifact` (`artifact_name`, `source_path`, `included_files`, `excluded_files`, `include_hidden_files`, `retention_days`) e `data-model.md §1 DeployWorkflow` (`jobs.build.steps[build]`, `jobs.build.steps[upload]`): verificar que o workflow usa `--base="/${GITHUB_REPOSITORY#*/}/opspilot/"`, que o `path` do `actions/upload-pages-artifact@v5` é exatamente `${{ env.PROJECT_DIR }}/web/dist`, que `include-hidden-files` não está como `true` e que o workflow não referencia `node_modules`, `.env`, `src/` ou a raiz do projeto como artefato.

- [X] T010 [P] [US3] Estender `web/src/tests/base-path.test.ts` para verificar também que `web/vite.config.ts` declara `base: "/opspilot/"` (base local preservada) e que o `web/package.json` mantém o script `build` executando `vue-tsc --noEmit && vite build`, garantindo que o override de base do Pages é apenas do workflow.

### Implementation for User Story 3

- [X] T011 [US3] Ajustar `.github/workflows/deploy-web.yml` para atender aos contratos de T009 (base do Pages no build, artefato restrito a `${{ env.PROJECT_DIR }}/web/dist`, `include-hidden-files` padrão, nenhum segredo), validar o build de Pages com `npm --prefix web run build -- --base="/pos-ia/opspilot/"` inspecionando `web/dist/index.html` e a lista de arquivos de `web/dist` (somente `index.html` e `assets/`), e restaurar o build local com `npm --prefix web run build` (base `/opspilot/`).

**Checkpoint**: Base `/opspilot/` preservada localmente, build de Pages com prefixo do repositório validado e artefato restrito a `web/dist`.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Revisão final de documentação, segurança e validação completa do quickstart.

- [X] T012 [P] Revisar `README.md`, `.github/workflows/deploy-web.yml` e `specs/019-deploy-web-pages/quickstart.md` quanto a segredos, permissões mínimas, caminhos do monorepo, versões das actions, URL pública `/opspilot/` e comandos documentados; corrigir divergências encontradas e atualizar `AGENTS.md` apenas se necessário para mencionar o workflow de deploy.

- [X] T013 Executar a validação completa do `specs/019-deploy-web-pages/quickstart.md`: `npm run typecheck`, `npm test`, `npm --prefix web run typecheck`, `npm --prefix web run test`, build local com base `/opspilot/` (`npm --prefix web run build` e conferir `web/dist/index.html`), build simulado de Pages (`npm --prefix web run build -- --base="/pos-ia/opspilot/"` e conferir `web/dist/index.html`/conteúdo de `web/dist`) e restaurar o build local; corrigir qualquer regressão antes de concluir.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: depende apenas do projeto existente; T001 pode iniciar imediatamente.
- **Foundational (Phase 2)**: depende de T001; bloqueia os testes das histórias.
- **User Story 1 (Phase 3)**: depende de T002; T003 (teste) antes de T004 (workflow); T005 após T004.
- **User Story 2 (Phase 4)**: depende de T002; T006 (teste) antes de T007 (README); T008 após T007. Pode ser feita em paralelo com US1 (arquivos diferentes: workflow vs README), mas ambos estendem `src/tests/deploy-workflow.test.ts` — se executados em paralelo, coordenar o mesmo arquivo de teste ou sequenciar T003/T006.
- **User Story 3 (Phase 5)**: depende de US1 (T004) para ajustar o workflow; T009/T010 (testes) antes de T011; T010 pode rodar em paralelo com T009.
- **Polish (Phase 6)**: depende de US1, US2 e US3; T012 pode rodar antes de T013; T013 por último.

### User Story Dependencies

- **US1 (P1)**: MVP — workflow de deploy completo; independente de US2/US3 (embora o artefato/base de US3 refine o workflow).
- **US2 (P1)**: README independente do workflow fisicamente, mas documenta o workflow entregue em US1; pode ser escrito em paralelo após T002.
- **US3 (P2)**: valida/refina base e artefato do workflow de US1; depende de T004.

### Within Each User Story

- Testes primeiro: escrever o teste de contrato e confirmar falha antes de criar/ajustar o artefato correspondente.
- Workflow/README antes das validações manuais.
- Cada história termina com seus testes de contrato verdes e sem regressão nas anteriores.

### Parallel Opportunities

- Setup/Foundational: T001 e definição dos helpers podem ser feitos junto com a leitura dos `package.json`; T002 depende de T001.
- US1: T003 (teste) pode ser escrito em paralelo à revisão de `research.md`/`contracts/deploy-workflow.md`; T004 após T003.
- US2: T006 (teste do README) independente de T004; T007 após T006; T008 após T007.
- US3: T009 e T010 (arquivos diferentes) podem rodar em paralelo; T011 após T009.
- Polish: T012 e a preparação de T013 independentes; execução final T013.

---

## Parallel Example: User Story 1

```bash
# Teste primeiro:
Task: "T003 Adicionar testes de contrato do workflow em src/tests/deploy-workflow.test.ts"

# Implementação após o teste falhar:
Task: "T004 Criar .github/workflows/deploy-web.yml na raiz do Git"

# Validação da história:
Task: "T005 Validar testes de contrato e build de Pages com --base=/pos-ia/opspilot/"
```

## Parallel Example: User Story 2

```bash
# Teste do README (pode iniciar após T002):
Task: "T006 Adicionar testes de contrato do README em src/tests/deploy-workflow.test.ts"

# Implementação:
Task: "T007 Criar README.md na raiz do projeto"

# Revisão:
Task: "T008 Revisar comandos/segredos do README contra package.json e .env.example"
```

## Parallel Example: User Story 3

```bash
# Testes em arquivos diferentes:
Task: "T009 Estender src/tests/deploy-workflow.test.ts com contrato de base/artefato"
Task: "T010 Estender web/src/tests/base-path.test.ts com base local e script build"

# Ajuste/validação do workflow:
Task: "T011 Ajustar .github/workflows/deploy-web.yml e validar builds de Pages e local"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Completar Phase 1 (T001) e Phase 2 (T002).
2. Completar US1 (T003 → T004 → T005): workflow funcional com permissões mínimas, artefato e deploy.
3. **Parar e validar**: testes de contrato verdes + simulação de build de Pages com `/pos-ia/opspilot/`.
4. Habilitar Pages no GitHub (origem GitHub Actions), publicar via `workflow_dispatch` e abrir a URL pública `/opspilot/` quando houver acesso ao repositório.

### Incremental Delivery

1. Setup + Foundational → infraestrutura de testes de contrato pronta.
2. US1 → workflow de deploy publicado e validado localmente (MVP).
3. US2 → README completo e revisado.
4. US3 → base e artefato endurecidos/verificados.
5. Polish → revisão de segurança/documentação e quickstart completo.

### Parallel Team Strategy

- Após T002, uma pessoa pode implementar US1 (workflow) enquanto outra escreve US2 (README), coordenando o arquivo `src/tests/deploy-workflow.test.ts` para evitar conflitos; US3 depende do workflow de US1 e pode ser feita em seguida.

---

## Notes

- `[P]` indica arquivos diferentes e sem dependência de tarefa incompleta; T003 e T006 editam o mesmo `src/tests/deploy-workflow.test.ts`, portanto não devem rodar simultaneamente sem coordenação.
- Nenhuma tarefa deve ler `.env` ou imprimir segredos; o README cita apenas nomes de variáveis.
- O workflow fica na raiz do Git (`.github/workflows/deploy-web.yml`), fora da pasta do projeto, porque o GitHub Actions só reconhece workflows nesse local; os demais artefatos ficam sob `modulo-04-criacao-agentes-autonomos/ops-pilot/`.
- A base `/opspilot/` local é preservada; apenas o build do workflow usa `/<repo>/opspilot/` para compatibilidade com GitHub Pages de projeto.
- Commits pequenos por tarefa/grupo lógico; manter `npm run typecheck`, `npm test`, `npm --prefix web run typecheck` e `npm --prefix web run test` verdes.
