# OpsPilot

## Visão geral

OpsPilot é um copiloto de plantão para gerenciar alertas e incidentes de produção. O backend expõe a API de chat e o frontend em `web/` (Vue 3 + Vite + TypeScript) entrega a war room em desenvolvimento local sob `/opspilot/` e no GitHub Pages sob `/<repo>/opspilot/`.

## Pré-requisitos

- Node.js 24 LTS
- npm
- Git

## Instalação

Instale as dependências do backend na raiz do projeto e as do frontend no pacote `web/`:

```bash
npm install
npm --prefix web install
```

## Configuração de ambiente

Crie um arquivo `.env` local a partir de `.env.example`, preenchendo os valores apenas no seu ambiente. Nunca versione `.env` nem compartilhe ou imprima o conteúdo de arquivos de ambiente.

Variáveis relevantes:

- `OPENROUTER_API_KEY`: credencial do provedor de LLM usada pelo backend.
- `OPENROUTER_MODEL` e `OPENROUTER_MODEL_FALLBACK`: modelos usados pelo agente.
- `OPSPILOT_CORS_ORIGINS`: allowlist de origens autorizadas no CORS do backend, separada por vírgula.
- `VITE_API_URL`: URL padrão da API lida no build do frontend; quando ausente, a war room usa `http://localhost:3000`.

O frontend não precisa de chave de API para compilar, testar ou ser publicado no GitHub Pages.

## Execução local

Backend:

```bash
npm run dev
```

A API sobe em `http://localhost:3000`.

Frontend em modo de desenvolvimento:

```bash
npm run dev:web
```

A war room fica disponível em `http://localhost:5173/opspilot/`.

Para testar o build de produção localmente:

```bash
npm run build:web
npm run preview:web
```

O preview fica disponível em `http://localhost:4173/opspilot/`.

## Validação

Execute os comandos abaixo antes de abrir um pull request ou publicar:

```bash
npm run typecheck
npm test
npm run typecheck:web
npm run test:web
npm run build:web
```

- `npm run typecheck`: typecheck do backend.
- `npm test`: testes do backend e testes de contrato do deploy/README.
- `npm run typecheck:web`: typecheck do frontend com `vue-tsc`.
- `npm run test:web`: testes do frontend com Vitest.
- `npm run build:web`: typecheck e build de produção do frontend em `web/dist`.

## Deploy no GitHub Pages

O deploy é feito pelo workflow `.github/workflows/deploy.yml`, versionado na raiz do repositório Git. Ele compila o frontend em `web/`, envia somente `web/dist` com `actions/upload-pages-artifact` e publica com `actions/deploy-pages` no ambiente `github-pages`.

### Habilitar o Pages

No repositório do GitHub, acesse **Settings → Pages** e configure **Build and deployment → Source** como **GitHub Actions**. Essa configuração é feita uma vez no repositório e não é versionada pelo workflow.

### Gatilhos

- **Push na `main`**: dispara automaticamente a cada push na branch principal.
- **Manual (`workflow_dispatch`)**: em **Actions → Deploy web to GitHub Pages → Run workflow**, selecionando a branch `main`.

Pull requests e forks não publicam no Pages principal.

### Permissões, concorrência e artefato

O workflow usa permissões mínimas:

- `contents: read`: leitura do repositório.
- `pages: write`: publicação no GitHub Pages.
- `id-token: write`: autenticação OIDC do deployment.

O job de deploy usa o ambiente `github-pages` e o grupo de concorrência `pages` com `cancel-in-progress: false`, evitando publicações simultâneas sem interromper um deployment em andamento. Nenhum segredo, token pessoal ou chave de API é usado no workflow.

O artefato publicado contém apenas os arquivos estáticos gerados em `web/dist` (`opspilot/index.html` e `opspilot/assets/`), sem `node_modules`, código-fonte não compilado, testes ou arquivos de ambiente.

### URL publicada e caminho base

Para GitHub Pages de projeto (sem domínio customizado), a URL pública tem o formato:

```text
https://<owner>.github.io/<repo>/opspilot/
```

Neste repositório, a URL publicada esperada é:

```text
https://williandias360.github.io/pos-ia/opspilot/
```

O ambiente local e o preview usam o caminho base `/opspilot/` definido em `web/vite.config.ts`. No build do workflow, a base é ajustada para `/<repo>/opspilot/` via `--base` e a saída é gerada em `web/dist/opspilot`, para que o artefato publicado exponha a war room em `/<repo>/opspilot/` com os assets no mesmo caminho.

Se o repositório usar um domínio customizado ou site de usuário, ajuste o build do workflow para a base correspondente.

## Integração com a API

A war room precisa saber onde está o backend:

- No build, `VITE_API_URL` define a URL padrão da API. Sem essa variável, o fallback é `http://localhost:3000`.
- Em runtime, a engrenagem no cabeçalho da war room permite alterar a URL da API; o valor fica persistido no navegador em `opspilot.war-room.api-url`.

No backend, o CORS usa a allowlist configurada em `OPSPILOT_CORS_ORIGINS`. Para a war room publicada chamar a API, inclua a origem do GitHub Pages na allowlist, por exemplo:

- Neste repositório: `https://williandias360.github.io`
- Em outro repositório/owner: `https://<owner>.github.io`

A origem deve ser informada sem caminho (sem `/pos-ia/opspilot/` e sem barra final), separada por vírgula das demais origens permitidas.

## Troubleshooting

- **O workflow falha dizendo que o Pages não está habilitado**: confira em **Settings → Pages** se a origem é **GitHub Actions**.
- **A página pública abre em branco ou os assets retornam 404**: verifique se o build do workflow usou `--base="/<repo>/opspilot/"` e `--outDir dist/opspilot` e se a URL acessada termina em `/opspilot/`. Em domínio customizado ou site de usuário, ajuste a base para o caminho correspondente.
- **A war room publicada não consegue chamar a API (erro de CORS)**: inclua a origem publicada (por exemplo, `https://williandias360.github.io`) em `OPSPILOT_CORS_ORIGINS` no backend e reinicie o serviço.
- **O job de build falha**: execute `npm run typecheck:web`, `npm run test:web` e `npm run build:web` localmente para reproduzir erros de tipo, teste ou build.
- **O deploy não foi disparado por push**: confirme se o push foi feito na branch `main`; alternativamente, dispare manualmente via `workflow_dispatch`.
