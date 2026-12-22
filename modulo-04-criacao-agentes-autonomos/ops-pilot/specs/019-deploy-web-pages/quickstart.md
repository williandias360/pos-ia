# Quickstart — Validação do deploy no GitHub Pages

**Feature**: `019-deploy-web-pages`
**Data**: 2026-12-21

Guia para validar o workflow e o README sem depender de rede ou credenciais, seguido dos passos manuais no GitHub.

## Pré-requisitos

- Node.js 24 LTS e npm.
- Dependências instaladas: `npm install` na raiz do projeto e `npm --prefix web install`.
- Repositório no GitHub com permissão de administração para habilitar o Pages (apenas para validação manual no GitHub).

## 1. Verificação automatizada

```bash
npm run typecheck
npm test
npm --prefix web run typecheck
npm --prefix web run test
```

**Esperado**:
- Todos os comandos saem com código 0.
- `src/tests/deploy-workflow.test.ts` valida o workflow e o README conforme `contracts/deploy-workflow.md` e `contracts/readme.md`:
  - gatilhos `push` em `main` com paths de `web/` e do workflow + `workflow_dispatch`, sem `pull_request`;
  - permissões mínimas e ausência de `write-all`/`secrets.`;
  - `concurrency` de Pages com `cancel-in-progress: false`;
  - `actions/upload-pages-artifact` + `actions/deploy-pages`, ambiente `github-pages` e `page_url`;
  - instalação com `npm ci`, build com `npm run build` e `--base` de Pages;
  - artefato restrito a `web/dist`;
  - README com comandos reais, URL `/opspilot/`, configuração do Pages e CORS, sem segredos.

## 2. Build local com base padrão `/opspilot/`

```bash
npm --prefix web run build
grep -o '/opspilot/assets/[^" ]*' web/dist/index.html
```

**Esperado**:
- Build conclui com `vue-tsc --noEmit && vite build` sem erros.
- `web/dist/index.html` referencia os assets em `/opspilot/assets/...` (base local preservada).
- `web/src/tests/base-path.test.ts` continua passando (`BASE_URL === "/opspilot/"`).

## 3. Simulação do build de GitHub Pages (base do projeto)

```bash
npm --prefix web run build -- --base="/pos-ia/opspilot/"
grep -o '/pos-ia/opspilot/assets/[^" ]*' web/dist/index.html
test -f web/dist/assets/index-*.js
test -f web/dist/assets/index-*.css
ls web/dist
```

**Esperado**:
- `web/dist/index.html` referencia os assets em `/pos-ia/opspilot/assets/...`.
- O `web/dist` contém apenas arquivos estáticos do build (`index.html` e `assets/`), sem `node_modules`, `src`, testes ou `.env`.
- Restaure o build local ao final se desejar: `npm --prefix web run build` (base `/opspilot/`).

Exemplo para outro repositório: troque `pos-ia` pelo nome do repositório em `--base="/<repo>/opspilot/"`.

## 4. Validação do workflow (revisão estática)

- Abrir `.github/workflows/deploy-web.yml` na raiz do Git e conferir:
  - `on`: `push` em `main` com `paths` de `opspilot/web/**` e do workflow; `workflow_dispatch`; sem `pull_request`.
  - `permissions` do topo: `contents: read`.
  - Job `deploy`: `needs: build`, `environment: github-pages` com `url: ${{ steps.deployment.outputs.page_url }}`, permissões `contents: read`, `pages: write`, `id-token: write`.
  - Concorrência: `group: pages`, `cancel-in-progress: false`.
  - Build: `actions/checkout@v7` (`persist-credentials: false`), `actions/setup-node@v7` (`node-version: 24`, cache npm com `web/package-lock.json`), `npm --prefix web ci`, `npm --prefix web run build -- --base="/${GITHUB_REPOSITORY#*/}/opspilot/"`.
  - Upload: `actions/upload-pages-artifact@v5` com `path` igual a `${{ env.PROJECT_DIR }}/web/dist`.
  - Deploy: `actions/deploy-pages@v5` com `id: deployment`.
  - Nenhuma ocorrência de `secrets.` ou `write-all`.

## 5. Validação manual no GitHub (quando houver acesso)

1. No repositório GitHub, abrir **Settings → Pages** e selecionar **Source: GitHub Actions**.
2. Fazer push na `main` alterando algo em `web/` ou acionar **Actions → Deploy web to GitHub Pages → Run workflow** na `main`.
3. Verificar o workflow:
   - `build` conclui com sucesso e envia o artefato;
   - `deploy` conclui com sucesso no ambiente `github-pages`;
   - a URL do ambiente é `https://<owner>.github.io/<repo>/` e a war room fica em `https://<owner>.github.io/<repo>/opspilot/` (no remoto atual: `https://williandias360.github.io/pos-ia/opspilot/`).
4. Abrir a URL `/opspilot/`, recarregar a página e conferir no inspetor de rede:
   - HTML, JS e CSS retornam `200` sob `/<repo>/opspilot/...`;
   - nenhum 404 de assets do app.
5. Inspecionar o artefato do workflow ou o diretório publicado: somente `index.html` e `assets/` (mais arquivos gerados em `dist/`), sem `node_modules`, `src`, testes, `.env` ou lockfiles.
6. Testar falha de build (por exemplo, erro de tipo em um branch/PR de teste sem publicar): o job `build` falha e o job `deploy` não executa.
7. Na war room publicada, configurar a URL da API pela engrenagem e confirmar que o backend autoriza a origem do Pages (`https://<owner>.github.io`) em `OPSPILOT_CORS_ORIGINS` (origem sem caminho). Ver seção 3 e 4 do `specs/018-war-room-web/quickstart.md`.

## 6. Revisão do README

```bash
sed -n '1,240p' README.md
grep -nE 'upload-pages-artifact|deploy-pages|/opspilot/|OPSPILOT_CORS_ORIGINS|VITE_API_URL|npm run (dev|test|typecheck|build|preview)' README.md
```

**Esperado**:
- README na raiz do projeto OpsPilot com visão geral, pré-requisitos, instalação, comandos backend/frontend, validação, deploy no Pages, URL pública `/opspilot/`, habilitação do Pages com origem GitHub Actions, permissões, CORS e troubleshooting.
- Nenhum segredo, token, chave ou valor real de `.env`.
- Comandos documentados correspondem aos scripts reais de `package.json` e `web/package.json`.
