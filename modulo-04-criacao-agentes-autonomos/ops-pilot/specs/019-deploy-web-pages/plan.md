# Implementation Plan: Deploy do web/ no GitHub Pages via Actions

**Branch**: `019-deploy-web-pages` | **Date**: 2026-12-21 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/019-deploy-web-pages/spec.md`

## Summary

Adicionar um workflow de GitHub Actions em `.github/workflows/deploy-web.yml` (raiz do repositório Git) que instala as dependências do pacote `web/`, compila o frontend com o caminho base adequado ao GitHub Pages, envia somente `web/dist` com `actions/upload-pages-artifact` e publica no ambiente `github-pages` com `actions/deploy-pages`, usando permissões mínimas, concorrência sem cancelamento e execução restrita à branch principal/acionamento manual. Atualizar/criar o README do projeto OpsPilot com uso local, comandos de validação, publicação no Pages, URL pública esperada e configuração de API/CORS para o ambiente publicado. A lógica existente do frontend e do backend não muda; o caminho base local `/opspilot/` permanece e o build de deploy recebe `--base /<repo>/opspilot/` para funcionar em GitHub Pages de projeto.

## Technical Context

**Language/Version**: Node.js 24 LTS; TypeScript ESM strict; Vite 7 + Vue 3 SFC no frontend `web/`; YAML de workflow GitHub Actions; Markdown para README

**Primary Dependencies**: `actions/checkout@v7`, `actions/setup-node@v7`, `actions/upload-pages-artifact@v5`, `actions/deploy-pages@v5`; npm e scripts já existentes em `web/package.json` (`build`, `typecheck`, `test`); nenhuma dependência nova de runtime ou de build

**Storage**: N/A — nenhum estado persistido; apenas o artefato estático de Pages gerado a partir de `web/dist`

**Testing**: `src/tests/deploy-workflow.test.ts` com `node:test` + `tsx` validando por leitura de arquivo os contratos do workflow (gatilhos, permissões, ações, concorrência, `--base`, artefato limitado a `web/dist`, ausência de segredos/PR) e do README (comandos, URL `/opspilot/`, habilitação do Pages, CORS, ausência de segredos); validação local de build com base padrão e base de Pages; `npm --prefix web run test`, `npm run test`, `npm run typecheck`, `npm --prefix web run typecheck`

**Target Platform**: GitHub Actions em `ubuntu-latest` e GitHub Pages (site estático do projeto); build local em Node.js 24 LTS; navegadores suportados pela war room

**Project Type**: repositório monorepo com projeto OpsPilot em `modulo-04-criacao-agentes-autonomos/ops-pilot/` e SPA estática em `web/`; entrega de CI/CD + documentação

**Performance Goals**: build de produção concluído em poucos minutos com cache npm; deployment publicado em uma execução sem passos manuais; nenhuma recompilação desnecessária em pushes que não afetam `web/` ou o workflow

**Constraints**: workflow no diretório padrão `.github/workflows` da raiz do Git; projeto em subdiretório do monorepo; permissões mínimas (`contents: read`, `pages: write`, `id-token: write`); `concurrency` de Pages com `cancel-in-progress: false`; sem segredos/PATs; sem deploy em `pull_request`/forks; artefato contém apenas `web/dist`; base padrão `/opspilot/` preservada para dev/preview/testes locais; base de deploy do Pages de projeto é `/<repo>/opspilot/`; README criado na raiz do projeto OpsPilot

**Scale/Scope**: 1 workflow YAML, 1 README do projeto, 1 arquivo de testes de contrato em `src/tests/`; nenhum componente Vue, rota, schema ou tabela nova; alteração opcional em `web/src/tests/base-path.test.ts` apenas se necessário para documentar o base de deploy

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Princípio | Avaliação | Evidência no plano |
|-----------|-----------|--------------------|
| 1. Camadas explícitas (http/cli → controller → service → model) | PASS | Feature não altera domínio, HTTP ou frontend; apenas configuração de CI/CD e documentação. O workflow orquestra build já existente e não introduz lógica de negócio |
| 2. Validações na fronteira com `zod` | PASS (N/A) | Não há nova entrada externa em runtime; parâmetros do workflow são entradas declarativas do GitHub Actions. A validação da URL da API permanece no cliente conforme feature 018 |
| 3. Erros são domínios | PASS (N/A) | Sem código de domínio novo; falhas de build/deploy são reportadas pelo próprio runner/action e documentadas no README sem expor segredos |
| 4. Teste é parte da tarefa | PASS | Contrato do workflow e do README coberto por `src/tests/deploy-workflow.test.ts`; build com base padrão e base de Pages validado no quickstart e nos testes existentes de `web/` |
| 5. Segurança por padrão | PASS | Permissões mínimas, sem segredos, `persist-credentials: false`, sem deploy por PR/fork, artefato restrito a `web/dist`, README sem valores de `.env` e sem instruir leitura/impressão de segredos |
| 6. Spec antes de código | PASS | Spec `019-deploy-web-pages` validada em `specs/019-deploy-web-pages/spec.md` antes deste plano |
| 7. Pequeno e reversível | PASS | Sequência pequena: teste de contrato → workflow → README → validação local/CI; cada parte cabe em um commit |
| 8. Funções puras | PASS (N/A) | Não há lógica de domínio nova; configuração declarativa e documentação. Nenhum estado mutável novo |
| 9. Persistência SQLite local | PASS (N/A) | Nenhum estado operacional novo; o artefato de Pages é estático e descartável, não persistência de domínio |

**Pós-design (Phase 1)**: Reavaliado após `research.md`, `data-model.md`, `contracts/` e `quickstart.md`; todos os princípios permanecem PASS. Nenhuma entrada em Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/019-deploy-web-pages/
├── spec.md                              # Spec da feature (/speckit.specify)
├── checklists/
│   └── requirements.md                  # Checklist de qualidade da spec
├── plan.md                              # Este arquivo (/speckit.plan)
├── research.md                          # Decisões técnicas e alternativas (Phase 0)
├── data-model.md                        # Entidades e regras do workflow/artefato/README (Phase 1)
├── quickstart.md                        # Cenários de validação local e no GitHub Pages (Phase 1)
├── contracts/
│   ├── deploy-workflow.md               # Contrato do workflow de Pages (gatilhos, permissões, artefato)
│   └── readme.md                        # Contrato de conteúdo mínimo e segurança do README
└── tasks.md                             # Phase 2 (/speckit.tasks — não criado aqui)
```

### Source Code (repository root)

```text
# Raiz do repositório Git (/home/willian/Dev/pessoal/pos-ia)
.github/
└── workflows/
    └── deploy-web.yml                   # NOVO: build de web/ + artifact + deploy no Pages

modulo-04-criacao-agentes-autonomos/ops-pilot/   # Raiz do projeto OpsPilot
├── README.md                            # NOVO: documentação do projeto, uso local, validação e deploy
├── specs/019-deploy-web-pages/          # Documentação desta feature
├── src/
│   └── tests/
│       └── deploy-workflow.test.ts      # NOVO: testes de contrato do workflow e do README
└── web/
    ├── package.json                     # Scripts existentes (sem alteração prevista)
    ├── package-lock.json                # Base do npm ci e do cache do setup-node
    ├── vite.config.ts                   # Mantém base padrão /opspilot/ para dev/preview/testes
    └── dist/                            # Saída do build (ignorada pelo Git); origem do artefato
```

**Structure Decision**: O workflow precisa ficar na raiz do repositório Git (`<git-root>/.github/workflows/deploy-web.yml`) porque o GitHub Actions só lê workflows nesse diretório; como o OpsPilot está em um subdiretório do monorepo, o workflow define `PROJECT_DIR` e usa `working-directory`/`cache-dependency-path`/`path` apontando para `modulo-04-criacao-agentes-autonomos/ops-pilot` e `web/`. O README fica na raiz do projeto OpsPilot, onde estão os comandos e a documentação do app. O build padrão continua com base `/opspilot/`; apenas a etapa de build do workflow passa `--base /<repo>/opspilot/` para o Pages de projeto, sem alterar `vite.config.ts` nem os testes locais existentes. Os testes de contrato ficam em `src/tests/deploy-workflow.test.ts` para reaproveitar `node:test` + `tsx` e `@types/node` já disponíveis na raiz, sem novas dependências no pacote `web/`.

## Complexity Tracking

> **Fill ONLY if Constitution Check has violations that must be justified**

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| (nenhuma) | — | — |
