# Contrato — Workflow de deploy no GitHub Pages

**Feature**: `019-deploy-web-pages`
**Arquivo**: `<git-root>/.github/workflows/deploy-web.yml`

## Gatilhos

```yaml
on:
  push:
    branches: [main]
    paths:
      - "modulo-04-criacao-agentes-autonomos/ops-pilot/web/**"
      - ".github/workflows/deploy-web.yml"
  workflow_dispatch:
```

- `push` somente na branch `main`, filtrado para mudanças em `web/` do OpsPilot ou no próprio workflow.
- `workflow_dispatch` sempre disponível para republicação manual.
- PROIBIDO `pull_request` ou gatilho de deploy para PRs/forks.

## Permissões e concorrência

```yaml
permissions:
  contents: read

concurrency:
  group: pages
  cancel-in-progress: false
```

No job `deploy`:

```yaml
permissions:
  contents: read
  pages: write
  id-token: write
```

- Nenhuma permissão de escrita adicional; proibido `write-all`.
- `cancel-in-progress` MUST ser `false` para não interromper um deployment em andamento.
- Nenhum uso de `secrets.*` ou PAT.

## Contexto do monorepo

```yaml
env:
  PROJECT_DIR: modulo-04-criacao-agentes-autonomos/ops-pilot
```

- Todos os caminhos de build/artefato/cache são relativos à raiz do Git e usam `PROJECT_DIR`.
- O projeto local de referência para comandos npm é `$PROJECT_DIR/web`.

## Job `build`

- Runner: `ubuntu-latest`.
- `defaults.run.working-directory: ${{ env.PROJECT_DIR }}`.
- Checkout: `actions/checkout@v7` com `persist-credentials: false`.
- Node: `actions/setup-node@v7` com `node-version: 24`, `cache: npm`, `cache-dependency-path: ${{ env.PROJECT_DIR }}/web/package-lock.json`.
- Instalação: `npm --prefix web ci --no-audit --no-fund`.
- Build: `npm --prefix web run build -- --base="/${GITHUB_REPOSITORY#*/}/opspilot/"`.
  - O script `build` executa `vue-tsc --noEmit && vite build`; erro de tipo/compilação falha o job.
  - Para o repositório `owner/pos-ia`, a base gerada é `/pos-ia/opspilot/`.
- Artefato: `actions/upload-pages-artifact@v5` com `path: ${{ env.PROJECT_DIR }}/web/dist`, nome padrão `github-pages` e `include-hidden-files` padrão `false`.
- Falha em qualquer passo do build impede o job `deploy` (dependência `needs: build`).

## Job `deploy`

- `needs: build`.
- Runner: `ubuntu-latest`.
- Ambiente:

```yaml
environment:
  name: github-pages
  url: ${{ steps.deployment.outputs.page_url }}
```

- Passo único (ou final) de publicação:

```yaml
- name: Deploy to GitHub Pages
  id: deployment
  uses: actions/deploy-pages@v5
```

- Artefato padrão `github-pages`, publicado no ambiente `github-pages`.
- A saída `page_url` é exposta na URL do ambiente e deve corresponder à base do site do projeto; a war room fica em `<page_url>/opspilot/`.

## Conteúdo do artefato

- Incluído: somente o conteúdo de `web/dist` (`index.html`, `assets/*` e demais arquivos gerados pelo build).
- Excluído: `node_modules`, fontes não compiladas, testes, `.env*`, `.git`, `.github`, lockfiles, documentação e segredos.
- O `index.html` publicado deve referenciar os assets sob o prefixo de base do Pages (`/<repo>/opspilot/assets/...`).

## Segurança

- Sem credenciais ou segredos no workflow.
- `persist-credentials: false` no checkout.
- Sem `pull_request` como gatilho e sem deploy a partir de forks para o Pages principal.
- Permissões mínimas conforme seção de permissões.
