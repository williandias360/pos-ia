# Research — Deploy do web/ no GitHub Pages

**Feature**: `019-deploy-web-pages`
**Data**: 2026-12-21

## Decisões

### 1. Localização do workflow e caminho do projeto no monorepo

- **Decisão**: Criar `.github/workflows/deploy-web.yml` na raiz do repositório Git (`<git-root>/.github/workflows/deploy-web.yml`). O workflow define `PROJECT_DIR: modulo-04-criacao-agentes-autonomos/ops-pilot` e usa `defaults.run.working-directory`, `cache-dependency-path` e `path` do artefato relativos à raiz do repositório.
- **Motivo**: O GitHub Actions só reconhece arquivos em `.github/workflows` na raiz do repositório. O projeto OpsPilot vive em um subdiretório do monorepo `pos-ia`; sem o caminho explícito o workflow falharia ao encontrar `web/` ou publicaria diretório errado.
- **Alternativas consideradas**: colocar `.github/workflows` dentro de `ops-pilot/` (não seria executado pelo GitHub); usar `cd` em cada comando (mais propenso a erro e menos legível que `working-directory`).

### 2. Versões das ações

- **Decisão**: Usar `actions/checkout@v7`, `actions/setup-node@v7`, `actions/upload-pages-artifact@v5` e `actions/deploy-pages@v5`.
- **Motivo**: São as majors atuais consultadas nas releases oficiais em 2026-12; `upload-pages-artifact@v5` e `deploy-pages@v5` operam em Node 24 e o contrato de `path`/`artifact_name`/`page_url` permanece compatível. As actions oficiais já lidam com a criação/validação do artefato e o deployment no ambiente `github-pages`.
- **Alternativas consideradas**: versões antigas (`v3`/`v4`, baseadas em Node 20) — pior suporte no runner atual e tendência de depreciação; actions de terceiros — desnecessárias e menos confiáveis.

### 3. Caminho base `/opspilot/` em Pages de projeto

- **Decisão**: Manter `base: "/opspilot/"` em `web/vite.config.ts` e no build local, mas no build do workflow passar `--base="/${GITHUB_REPOSITORY#*/}/opspilot/"` para o Vite. Assim, no repositório `williandias360/pos-ia`, o build do CI gera assets em `/pos-ia/opspilot/assets/...` e o app fica em `https://williandias360.github.io/pos-ia/opspilot/`.
- **Motivo**: GitHub Pages de projeto serve o artefato em `https://<owner>.github.io/<repo>/`. Um asset com caminho absoluto `/opspilot/assets/...` apontaria para a raiz do domínio e daria 404. O requisito da feature 018 de manter o app local em `/opspilot/` e os testes existentes continuam válidos porque o override só ocorre no build de deploy.
- **Alternativas consideradas**: mudar `vite.config.ts` para `/<repo>/opspilot/` (quebraria o dev/preview local e o teste de base `/opspilot/`); usar base relativa `./` (quebraria a exigência explícita de base `/opspilot/` e links profundos); reescrever os caminhos no artefato após o build (mais complexo e frágil); domínio customizado (fora do escopo; se configurado, o build deveria usar `/opspilot/` novamente, documentado no README).

### 4. Gatilhos do workflow

- **Decisão**: `push` na branch `main` filtrado por caminhos (`PROJECT_DIR/web/**` e `.github/workflows/deploy-web.yml`) e `workflow_dispatch` para acionamento manual. Sem gatilho de `pull_request`.
- **Motivo**: Evita builds/deploys em pushes de outros módulos do monorepo, permite republicar manualmente e impede que PRs/fork publishing acionem o Pages da branch principal. A branch padrão do repositório é `main`.
- **Alternativas consideradas**: rodar em todo push de qualquer branch (desperdício no monorepo e risco de deploy fora da branch principal); rodar apenas manualmente (contraria a automação esperada); incluir `pull_request` (não deve publicar em Pages principal).

### 5. Permissões mínimas e concorrência

- **Decisão**: `permissions: contents: read` no topo do workflow; no job `deploy`, declarar `contents: read`, `pages: write` e `id-token: write`. Ambiente `github-pages` no job de deploy com `url: ${{ steps.deployment.outputs.page_url }}`. Concorrência `group: pages`, `cancel-in-progress: false`.
- **Motivo**: O job de build só precisa ler o código; o deploy precisa dos tokens de Pages/OIDC. Em GitHub Actions, permissões de job substituem as do topo, então o job de deploy repete `contents: read` junto das duas permissões de publicação. A concorrência evita deployments simultâneos e não derruba um deploy em andamento.
- **Alternativas consideradas**: `permissions: write-all` (viola menor privilégio); `cancel-in-progress: true` (pode interromper publicação); permissões de escrita no job de build (desnecessárias).

### 6. Node, instalação reproduzível e cache

- **Decisão**: `actions/setup-node@v7` com `node-version: 24`, `cache: npm` e `cache-dependency-path: <PROJECT_DIR>/web/package-lock.json`; instalação com `npm --prefix web ci --no-audit --no-fund` a partir do diretório do projeto; build com `npm --prefix web run build -- --base=...`.
- **Motivo**: `npm ci` respeita o lockfile e falha se estiver divergente, garantindo build reproduzível. O cache usa o lockfile correto do pacote `web/`. O script existente `build` executa `vue-tsc --noEmit && vite build`, então erros de tipo/compilação falham o job antes do upload.
- **Alternativas consideradas**: `npm install` (pode atualizar lockfile silenciosamente); instalar na raiz do monorepo (não contém as dependências de build do frontend); rodar `vite build` diretamente (pularia a checagem de tipos do `vue-tsc`).

### 7. Artefato e segurança do conteúdo publicado

- **Decisão**: Enviar `path: <PROJECT_DIR>/web/dist` ao `actions/upload-pages-artifact@v5` com nome padrão `github-pages`, `include-hidden-files` padrão `false`, e publicar com `actions/deploy-pages@v5` (`artifact_name` padrão). `actions/checkout@v7` com `persist-credentials: false`. Sem referências a `secrets.*`.
- **Motivo**: `web/dist` contém apenas o bundle estático gerado (HTML/CSS/JS e assets); fontes, testes, `node_modules` e `.env` não fazem parte da saída. A action de upload já ignora arquivos ocultos e pastas `.git`/`.github`. Desabilitar credenciais persistidas evita deixar o token do checkout no workspace.
- **Alternativas consideradas**: publicar a raiz do projeto ou do monorepo (exporia fontes/testes/configurações e quebraria o site); usar `git subtree`/branch `gh-pages` (mais passos e estado adicional; o fluxo nativo via artifact é o solicitado).

### 8. README do projeto

- **Decisão**: Criar `README.md` na raiz do projeto OpsPilot (`modulo-04-criacao-agentes-autonomos/ops-pilot/README.md`) em pt-BR com visão geral, estrutura, pré-requisitos (Node 24), instalação, comandos backend/frontend, variáveis de ambiente (apenas nomes, sem valores reais), build/preview, deploy no GitHub Pages (habilitar Pages → GitHub Actions, gatilhos, permissões, URL pública, base de deploy), configuração da URL da API (`VITE_API_URL`, engrenagem) e CORS (`OPSPILOT_CORS_ORIGINS`, origem do Pages sem caminho), além de troubleshooting. Não instruir leitura/impressão de `.env` nem incluir segredos.
- **Motivo**: Não existe README no projeto hoje; o arquivo atende diretamente ao pedido "(atualizar)" e à spec, servindo como porta de entrada única para operar e publicar. A origem CORS do Pages é `https://<owner>.github.io` (sem `/repo`/`/opspilot`), conforme a semântica de origem HTTP.
- **Alternativas consideradas**: README na raiz do monorepo (o projeto é um dos módulos; documentação do OpsPilot fica mais próxima do código e dos comandos); README apenas em `web/` (perderia comandos do backend e CORS).

### 9. Testes e validação

- **Decisão**: Criar `src/tests/deploy-workflow.test.ts` com testes de contrato lendo o YAML e o README e verificando itens objetivos: gatilhos (`push` em `main` com paths, `workflow_dispatch`, ausência de `pull_request`), permissões mínimas, `concurrency` de Pages com `cancel-in-progress: false`, uso das actions `upload-pages-artifact`/`deploy-pages`, `environment: github-pages` e `page_url`, `npm ci` + `npm run build` + `--base` do repositório, `path` do artefato limitado a `web/dist`, ausência de `secrets.`/`write-all`, seções e comandos obrigatórios do README e ausência de segredos/`.env` reais. Complementar com validação manual do build com base padrão e com `--base` de simulação do Pages no `quickstart.md`.
- **Motivo**: CI/CD e documentação não têm lógica de runtime para testar unitariamente; testes de contrato detectam regressões nos pontos de segurança e funcionamento sem depender de rede ou do GitHub. A validação de build confirma que o override de base realmente gera caminhos corretos.
- **Alternativas consideradas**: testes E2E contra GitHub Actions (impossível offline e dependente de rede/credenciais); nenhum teste (contraria a constituição e permitiria regressão silenciosa em permissões/artefato); adicionar YAML parser como dependência (desnecessário para contrato textual e aumentaria o pacote).

### 10. CORS para a origem publicada

- **Decisão**: Documentar no README que a origem do Pages (`https://<owner>.github.io`) deve ser incluída em `OPSPILOT_CORS_ORIGINS` no backend; não alterar `src/http/cors.ts` nem adicionar origens fixas de produção no código.
- **Motivo**: O backend é configurado por ambiente e a feature 018 já implementa allowlist via `OPSPILOT_CORS_ORIGINS`; a URL do Pages varia por owner/repo/domínio e não deve ser hardcoded. A war room também permite configurar a URL da API pela engrenagem em runtime.
- **Alternativas consideradas**: adicionar `https://*.github.io` ao código (amplia a allowlist sem controle do operador e contraria o modelo de segurança); wildcard `*` (rejeitado pela feature 018).

## Riscos e mitigação

- **Base errada no Pages** → build de CI recebe `--base` baseado em `github.event.repository.name`; quickstart valida `index.html` gerado com o prefixo do repositório.
- **Deploy acidental de PR/fork** → workflow sem `pull_request` e com gatilhos restritos a `push` na `main`/`workflow_dispatch`; teste de contrato verifica ausência de gatilho de PR.
- **Artefato excessivo** → `upload-pages-artifact` aponta para `web/dist`; teste de contrato garante que o path não é a raiz do projeto.
- **Permissões excessivas** → teste de contrato verifica permissões declaradas e ausência de `write-all`/escritas em `contents`.
- **README desatualizado** → teste de contrato lista comandos e seções essenciais; quickstart direciona revisão manual.
- **Custom domain** → documentado no README: se houver domínio customizado, ajustar a base do build para `/opspilot/`; o fluxo padrão assume Pages de projeto sem domínio customizado.
