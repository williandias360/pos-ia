# Feature Specification: Deploy do web/ no GitHub Pages via Actions

**Feature Branch**: `019-deploy-web-pages`

**Created**: 2026-12-21

**Status**: Draft

**Input**: User description: "Deploy do web/ no Pages via Actions: upload-pages-artifact + deploy-pages, permissions, README (atualizar)"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Publicar a war room automaticamente no GitHub Pages (Priority: P1)

Ao enviar alterações para a branch principal ou acionar o workflow manualmente, o projeto compila o pacote frontend `web/` e publica **somente** o build estático resultante como um novo deployment do GitHub Pages, sem intervenção manual e sem exigir chave de API.

**Why this priority**: é o objetivo central da entrega: disponibilizar a war room em uma URL pública do GitHub Pages de forma reproduzível e automatizada.

**Independent Test**: Executar o workflow (por push na branch principal ou `workflow_dispatch`) e verificar que o job de build gera o artefato a partir de `web/dist`, que o job de deploy o publica no ambiente `github-pages` e que a URL publicada serve a aplicação com todos os assets sob `/opspilot/`.

**Acceptance Scenarios**:

1. **Given** o repositório no GitHub com Pages configurado para usar GitHub Actions, **When** o workflow é acionado por push na branch principal ou manualmente, **Then** o frontend é compilado e o conteúdo de `web/dist` é publicado como artefato de Pages e implantado com sucesso.
2. **Given** um deployment concluído, **When** o operador abre a URL do ambiente `github-pages` seguida de `/opspilot/`, **Then** a war room carrega com HTML, JavaScript e CSS servidos sob `/opspilot/` e sem requisições 404 para recursos do app.
3. **Given** que o build do frontend falha (erro de tipo ou de compilação), **When** o workflow roda, **Then** o job falha e nenhum artefato quebrado é publicado no Pages.
4. **Given** uma execução de deploy em andamento, **When** outra execução é iniciada, **Then** o grupo de concorrência de Pages evita publicações simultâneas e não interrompe um deployment em curso.
5. **Given** o workflow em execução, **When** os jobs são inspecionados, **Then** as permissões declaradas são mínimas (`contents: read`, `pages: write`, `id-token: write`), o deploy ocorre no ambiente `github-pages` e nenhum segredo/credencial é necessário ou impresso.

---

### User Story 2 - Entender deploy e execução local pelo README (Priority: P1)

Uma pessoa que chega ao projeto consegue, pelo README do projeto, entender o que é o OpsPilot e a war room, rodar localmente (backend e frontend), executar testes/typecheck/build, saber onde a versão publicada fica no GitHub Pages e como acionar ou corrigir o deploy e configurar a URL da API/CORS para o ambiente publicado.

**Why this priority**: sem documentação o deploy fica dependente de conhecimento tácito; o README é a porta de entrada para operar e publicar o projeto.

**Independent Test**: Ler apenas o README e conseguir executar o frontend localmente, rodar os comandos de validação, identificar a URL publicada, os pré-requisitos de configuração do Pages e os passos de disparo manual do workflow.

**Acceptance Scenarios**:

1. **Given** o README do projeto, **When** a pessoa busca instruções de uso, **Then** encontra visão geral, pré-requisitos, comandos para instalar, rodar, testar, validar tipos, gerar build e pré-visualizar o frontend.
2. **Given** o README, **When** a pessoa busca como publicar, **Then** encontra o gatilho automático e manual do workflow, a exigência de habilitar Pages com origem "GitHub Actions" no repositório, as permissões utilizadas e a URL pública esperada com o caminho `/opspilot/`.
3. **Given** o README, **When** a pessoa busca como apontar a war room publicada para a API, **Then** encontra a configuração de `VITE_API_URL`, a configuração pela engrenagem no navegador e a necessidade de incluir a origem do Pages em `OPSPILOT_CORS_ORIGINS`.
4. **Given** o README, **When** ele é revisado, **Then** não contém segredos, chaves, tokens ou valores de `.env` reais e não instrui o commit de arquivos de ambiente.

---

### User Story 3 - Garantir que o deployment respeite o caminho base `/opspilot/` (Priority: P2)

O deployment publicado pelo Pages mantém o prefixo `/opspilot/` já exigido pela war room, inclui apenas os arquivos estáticos necessários do frontend e não expõe código-fonte, testes, dependências ou arquivos de ambiente.

**Why this priority**: um deploy quebrado por caminho errado ou que exponha arquivos indevidos compromete a utilidade e a segurança da publicação.

**Independent Test**: Inspecionar o artefato gerado pelo workflow e acessar a URL publicada em `/opspilot/`; confirmar que os assets resolvem sob o prefixo e que o artefato contém apenas o build estático.

**Acceptance Scenarios**:

1. **Given** o artefato enviado ao Pages, **When** seu conteúdo é inspecionado, **Then** contém apenas os arquivos gerados pelo build em `web/dist`, sem `node_modules`, testes, fontes não compiladas, `.env` ou segredos.
2. **Given** a aplicação publicada, **When** a página é recarregada em `/opspilot/`, **Then** o app continua carregando com os assets referenciados em `/opspilot/assets/...`.
3. **Given** que o repositório esteja em um projeto GitHub Pages sem domínio customizado, **When** a URL publicada é formada, **Then** o app é acessado na base do site do projeto seguida de `/opspilot/`.

---

### Edge Cases

- GitHub Pages não está habilitado ou a origem configurada não é "GitHub Actions": o job de deploy falha com erro visível e o README explica como habilitar.
- Permissões do workflow insuficientes (`pages: write` ou `id-token: write` ausentes) ou restrições de ambiente: a execução falha de forma aberta, sem publicar parcialmente.
- Push em branch diferente da principal, pull request ou fork: não deve publicar no Pages; o deploy só ocorre na branch principal e em acionamento manual autorizado.
- Alterações em diretórios fora de `web/` no monorepo: não devem gerar deployment desnecessário quando o workflow for filtrado por caminhos; o acionamento manual continua disponível.
- Build do frontend com erro de tipo/compilação, dependência ausente ou `package-lock.json` divergente: o job falha e não envia artefato.
- Execuções concorrentes de deploy: o grupo de concorrência preserva a execução em andamento e evita publicações simultâneas.
- `VITE_API_URL` ausente no build: o app usa o fallback local `http://localhost:3000`; o README explica que a URL pode ser ajustada pela engrenagem.
- Origem do Pages ausente em `OPSPILOT_CORS_ORIGINS`: o navegador bloqueia chamadas cross-origin; o README documenta como incluir a origem publicada.
- Repositório sem README na raiz do projeto: o README é criado como parte da entrega.
- Workflow executado em fork ou com segredos ausentes: o deploy não deve depender de segredos e não deve exibir credenciais em log.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O repositório MUST conter um workflow de GitHub Actions que compila o frontend em `web/` e o publica no GitHub Pages.
- **FR-002**: O workflow MUST ser acionado automaticamente em push na branch principal (respeitando o projeto `web/` quando aplicável no monorepo) e MUST oferecer acionamento manual via `workflow_dispatch`.
- **FR-003**: O workflow MUST executar a instalação reproduzível das dependências (`npm ci` no pacote `web/`) em Node.js 24 LTS e o build do frontend (`npm --prefix web run build`), falhando sem publicar se o build falhar.
- **FR-004**: O workflow MUST gerar o artefato de Pages a partir de `web/dist` usando `actions/upload-pages-artifact` e publicá-lo com `actions/deploy-pages` em um job de deploy separado, vinculado ao ambiente `github-pages` com a URL pública disponível como saída.
- **FR-005**: O workflow MUST declarar permissões mínimas — `contents: read` para leitura do código, `pages: write` e `id-token: write` para o deploy — sem permissões de escrita adicionais, sem `write-all` e sem segredos/PATs.
- **FR-006**: O workflow MUST impedir deployments simultâneos usando um grupo de concorrência de Pages com `cancel-in-progress: false`, de modo que um deployment em andamento não seja interrompido.
- **FR-007**: O workflow MUST restringir a publicação à branch principal e ao acionamento manual; pull requests e forks MUST NOT publicar no Pages.
- **FR-008**: O artefato publicado MUST conter apenas os arquivos estáticos gerados em `web/dist`, sem `node_modules`, código-fonte não compilado, testes, `.env` ou segredos.
- **FR-009**: A aplicação publicada MUST continuar servida sob `/opspilot/`, com HTML, scripts e estilos resolvidos sob esse prefixo e sem 404 de assets; a URL do ambiente `github-pages` documentada MUST refletir a base do site do projeto seguida de `/opspilot/`.
- **FR-010**: O projeto MUST ter um README atualizado (criado se ausente) documentando visão geral, pré-requisitos, instalação, execução local do backend e do frontend, testes, typecheck, build, preview e deploy no Pages.
- **FR-011**: O README MUST documentar como habilitar o GitHub Pages com origem "GitHub Actions", como acionar o workflow manualmente, qual URL acessar (`/opspilot/`), quais permissões o workflow usa e como diagnosticar falhas comuns de build/deploy.
- **FR-012**: O README MUST documentar a configuração da URL da API na war room (valor de build `VITE_API_URL`, fallback local e engrenagem persistida no navegador) e a necessidade de autorizar a origem do Pages em `OPSPILOT_CORS_ORIGINS`.
- **FR-013**: O README MUST NOT conter segredos, chaves, tokens ou valores reais de `.env`, nem orientar o commit de arquivos de ambiente.

### Key Entities *(include if feature involves data)*

- **Workflow de deploy**: automação de CI/CD que compila `web/`, gera o artefato estático e o implanta no GitHub Pages com permissões e concorrência controladas.
- **Artefato de Pages**: pacote estático contendo somente a saída de `web/dist`, consumido pelo job de deploy.
- **Ambiente `github-pages`**: ambiente de publicação que expõe a URL pública do site.
- **README do projeto**: documentação de uso local, validação, deploy no Pages e integração da war room com a API.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% das execuções disparadas na branch principal ou manualmente com o build válido concluem com o artefato de `web/dist` publicado no Pages e um deployment bem-sucedido.
- **SC-002**: 100% das execuções com falha de build terminam sem publicar novo deployment.
- **SC-003**: A URL pública em `/opspilot/` carrega a war room com 0 requisições 404 para assets do app.
- **SC-004**: 100% do conteúdo do artefato corresponde ao build estático de `web/dist`; nenhum arquivo de teste, dependência, fonte não compilada ou ambiente é publicado.
- **SC-005**: O workflow declara apenas as permissões `contents: read`, `pages: write` e `id-token: write`, sem permissões de escrita extras e sem referências a segredos.
- **SC-006**: O README contém todas as seções necessárias para uma pessoa executar localmente, validar, publicar e configurar API/CORS sem consultar outros arquivos; 100% dos comandos documentados correspondem aos scripts existentes.

## Assumptions

- O GitHub Pages do repositório será habilitado com origem "GitHub Actions"; a habilitação é uma configuração do repositório no GitHub e não pode ser feita apenas por arquivo versionado, por isso será documentada no README.
- O workflow ficará no diretório padrão reconhecido pelo GitHub (`.github/workflows` na raiz do repositório Git) e considerará que o projeto OpsPilot está em subdiretório do monorepo, usando o diretório de trabalho correto para instalar e compilar `web/`.
- O projeto usa Node.js 24 LTS e `web/package-lock.json` é versionado para permitir instalação reproduzível.
- O caminho base `/opspilot/` permanece inalterado; em GitHub Pages de projeto sem domínio customizado, a URL final será a base do site do projeto seguida de `/opspilot/`.
- O deploy não depende de chaves da OpenRouter, banco de dados ou backend: publica somente os arquivos estáticos do frontend; a API é configurada em runtime na war room (ou no build via `VITE_API_URL`) e precisa autorizar a origem publicada via `OPSPILOT_CORS_ORIGINS`.
- O README do projeto será criado na raiz do projeto OpsPilot (não existia antes desta feature), em português (pt-BR), sem segredos e sem instruir leitura/impressão de `.env`.
- Build e deploy seguem boas práticas de segurança: permissões mínimas, sem credenciais persistentes, sem publicação a partir de pull requests/forks e artefato limitado à saída estática.
