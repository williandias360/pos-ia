# Data Model — Deploy do web/ no GitHub Pages

**Feature**: `019-deploy-web-pages`
**Data**: 2026-12-21

Esta feature não adiciona estado de domínio nem banco de dados. As entidades abaixo descrevem os artefatos versionados e os objetos observáveis do fluxo de publicação.

## 1. `DeployWorkflow`

Arquivo de workflow de CI/CD versionado em `.github/workflows/deploy-web.yml` (raiz do repositório Git).

| Campo | Tipo | Regras |
|-------|------|--------|
| `name` | string | Nome legível do workflow (ex.: `Deploy web to GitHub Pages`) |
| `triggers.push.branches` | string[] | Contém apenas `main` |
| `triggers.push.paths` | string[] | Inclui `PROJECT_DIR/web/**` e `.github/workflows/deploy-web.yml` |
| `triggers.workflow_dispatch` | boolean | Presente para acionamento manual |
| `triggers.pull_request` | ausente | Proibido para impedir publicação a partir de PRs |
| `permissions.top` | mapa | `contents: read` no topo do workflow |
| `concurrency.group` | string | `pages` |
| `concurrency.cancel-in-progress` | boolean | `false` (não interrompe deployment em andamento) |
| `env.PROJECT_DIR` | string | Caminho relativo do projeto OpsPilot na raiz do Git (`modulo-04-criacao-agentes-autonomos/ops-pilot`) |
| `jobs.build` | objeto | Job em `ubuntu-latest` com checkout, setup Node 24, cache npm do lockfile de `web/`, `npm ci`, build e upload do artefato |
| `jobs.build.steps[checkout]` | objeto | `actions/checkout@v7` com `persist-credentials: false` |
| `jobs.build.steps[setup-node]` | objeto | `actions/setup-node@v7`, `node-version: 24`, `cache: npm`, `cache-dependency-path: <PROJECT_DIR>/web/package-lock.json` |
| `jobs.build.steps[install]` | comando | `npm --prefix web ci --no-audit --no-fund` executado em `PROJECT_DIR` |
| `jobs.build.steps[build]` | comando | `npm --prefix web run build -- --base="/${GITHUB_REPOSITORY#*/}/opspilot/"` executado em `PROJECT_DIR` |
| `jobs.build.steps[upload]` | objeto | `actions/upload-pages-artifact@v5` com `path: ${{ env.PROJECT_DIR }}/web/dist` |
| `jobs.deploy.needs` | string | `build` |
| `jobs.deploy.environment.name` | string | `github-pages` |
| `jobs.deploy.environment.url` | expressão | `${{ steps.deployment.outputs.page_url }}` |
| `jobs.deploy.permissions` | mapa | `contents: read`, `pages: write`, `id-token: write` |
| `jobs.deploy.steps[deploy]` | objeto | `actions/deploy-pages@v5` com `id: deployment` |
| `secrets` | ausente | Nenhuma referência a `secrets.*`, PAT ou credencial persistida |

### Regras de validação

- O workflow MUST estar em `.github/workflows/deploy-web.yml` na raiz do Git.
- Nenhum job pode ter permissões de escrita além de `pages: write` e `id-token: write`; `write-all` é proibido.
- O único caminho enviado ao `upload-pages-artifact` MUST ser `web/dist` (via `PROJECT_DIR`).
- O build MUST usar o script `build` do pacote `web/` (que inclui `vue-tsc --noEmit`) e o override de base do Pages.
- O workflow MUST NOT declarar gatilho `pull_request` nem `push` em branches diferentes de `main`.

### Transições de execução

```text
queued → in_progress (build) → success (upload artifact) → in_progress (deploy) → success (Pages publicado)
                              ↘ failure (sem upload/deploy)
                                                      ↘ failure (sem publicação parcial)
```

- `build` com falha impede `deploy` (dependência `needs: build`).
- Execução concorrente no grupo `pages` aguarda/descarta conforme política do GitHub sem cancelar a execução em andamento.

## 2. `PagesArtifact`

Pacote tar gerado por `actions/upload-pages-artifact@v5` a partir de `web/dist`.

| Campo | Tipo | Regras |
|-------|------|--------|
| `artifact_name` | string | Padrão `github-pages` |
| `source_path` | string | `<PROJECT_DIR>/web/dist` |
| `included_files` | lista | Apenas saída do build: `index.html`, `assets/*.js`, `assets/*.css` e demais arquivos gerados em `dist/` |
| `excluded_files` | lista | `node_modules/**`, `src/**` (não compilado), `src/tests/**`, `.env*`, `.git/**`, `.github/**`, lockfiles e documentação |
| `include_hidden_files` | boolean | `false` (padrão da action) |
| `retention_days` | número | Padrão `1` da action |

### Regras de validação

- O artefato MUST conter `index.html` na raiz e referências a assets sob o prefixo de base calculado pelo build de CI (`/<repo>/opspilot/`).
- Nenhum arquivo de ambiente, segredo, fonte não compilada ou teste pode estar presente.
- Os caminhos de assets no `index.html` devem corresponder à URL pública `<page_url>/opspilot/`.

## 3. `PagesDeployment`

Resultado do job `deploy` no ambiente `github-pages`.

| Campo | Tipo | Regras |
|-------|------|--------|
| `environment` | string | `github-pages` |
| `page_url` | URL | Saída `steps.deployment.outputs.page_url` do `actions/deploy-pages@v5` |
| `public_url` | URL | `<page_url>/opspilot/` para Pages de projeto sem domínio customizado (ex.: `https://<owner>.github.io/<repo>/opspilot/`) |
| `status` | enum | `success` ou `failure`; nunca há publicação parcial em falha de build |

### Regras de validação

- O job de deploy só roda após `build` bem-sucedido.
- A URL pública MUST carregar o app sem 404 de assets.
- Em caso de domínio customizado, a base do build deve ser `/opspilot/` e a URL pública é `<domínio>/opspilot/` (documentado no README).

## 4. `ReadmeDocument`

Arquivo `README.md` na raiz do projeto OpsPilot.

| Seção | Conteúdo mínimo | Regras |
|-------|-----------------|--------|
| Visão geral | O que é OpsPilot e a war room em `web/` | Texto em pt-BR, sem segredos |
| Pré-requisitos | Node.js 24 LTS, npm, Git | Não exigir chaves para testes/build |
| Instalação | `npm install` e `npm --prefix web install` | Comandos reais do projeto |
| Configuração de ambiente | `.env` local conforme `.env.example`; nomes `VITE_API_URL`, `OPSPILOT_CORS_ORIGINS` | Sem valores reais, sem orientar commit de `.env` nem impressão de segredos |
| Execução local | Backend `npm run dev`; frontend `npm run dev:web` em `/opspilot/` | URLs locais esperadas |
| Validação | `npm run typecheck`, `npm test`, `npm run typecheck:web`, `npm run test:web`, `npm run build:web`, `npm run preview:web` | Todos os comandos existem nos `package.json` |
| Deploy no GitHub Pages | Workflow `.github/workflows/deploy-web.yml`, gatilhos `push` em `main`/`workflow_dispatch`, Pages com origem "GitHub Actions", permissões e URL pública `/opspilot/` | Explicar base `/<repo>/opspilot/` no deploy e `/opspilot/` local |
| Integração com a API | URL via `VITE_API_URL`/fallback e engrenagem; CORS com origem do Pages `https://<owner>.github.io` em `OPSPILOT_CORS_ORIGINS` | Origem sem caminho |
| Troubleshooting | Pages não habilitado, 404 de assets, CORS, falha de build | Sem instruções destrutivas ou segredos |

### Regras de validação

- O README MUST existir em `modulo-04-criacao-agentes-autonomos/ops-pilot/README.md`.
- Todos os comandos documentados MUST corresponder aos scripts reais de `package.json`/`web/package.json`.
- Nenhum segredo, token, chave ou valor real de `.env` pode aparecer; o README não deve instruir leitura/impressão de `.env`.
