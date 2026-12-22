# Contrato — README do projeto

**Feature**: `019-deploy-web-pages`
**Arquivo**: `modulo-04-criacao-agentes-autonomos/ops-pilot/README.md`

## Conteúdo obrigatório

1. **Visão geral**: descrição do OpsPilot e da war room web em `web/` (Vue 3 + Vite + TS, base `/opspilot/`).
2. **Pré-requisitos**: Node.js 24 LTS, npm e Git.
3. **Instalação**:
   - backend: `npm install`
   - frontend: `npm --prefix web install`
4. **Ambiente**: instrução de configurar `.env` local a partir de `.env.example`; documentar que `VITE_API_URL` define a URL padrão da API no build e `OPSPILOT_CORS_ORIGINS` define a allowlist CORS no backend. Nunca exibir valores reais nem orientar leitura/impressão de `.env`.
5. **Execução local**:
   - backend: `npm run dev`
   - frontend: `npm run dev:web` em `http://localhost:5173/opspilot/`
   - preview do build: `npm run preview:web` (com `npm run build:web`) em `http://localhost:4173/opspilot/`
6. **Validação**:
   - `npm run typecheck`
   - `npm test`
   - `npm run typecheck:web`
   - `npm run test:web`
   - `npm run build:web`
7. **Deploy no GitHub Pages**:
   - mencionar o workflow `.github/workflows/deploy-web.yml` (raiz do repositório Git);
   - explicar que o Pages do repositório precisa estar configurado com origem **GitHub Actions**;
   - gatilhos: push em `main` afetando `web/` ou o workflow, e `workflow_dispatch` (Actions → workflow → Run workflow);
   - permissões usadas: `contents: read`, `pages: write`, `id-token: write`; sem segredos;
   - artefato: somente `web/dist`, via `actions/upload-pages-artifact` e `actions/deploy-pages` no ambiente `github-pages`;
   - URL pública para Pages de projeto: `https://<owner>.github.io/<repo>/opspilot/` (exemplo real do remoto: `https://williandias360.github.io/pos-ia/opspilot/`);
   - explicar que o build do CI usa base `/<repo>/opspilot/` e que o ambiente local mantém `/opspilot/`; em domínio customizado, ajustar a base do build para `/opspilot/`;
   - concorrência `pages` sem cancelar deployment em andamento.
8. **Integração da war room com a API**:
   - URL padrão via `VITE_API_URL` (fallback `http://localhost:3000`) ou engrenagem no cabeçalho (persistida em `opspilot.war-room.api-url`);
   - CORS: incluir a origem do Pages (`https://<owner>.github.io`, sem caminho) em `OPSPILOT_CORS_ORIGINS` do backend.
9. **Troubleshooting**: Pages não habilitado/origem errada, 404 de assets por base incorreta, erro de CORS, falha de build/typecheck.

## Regras de segurança e qualidade

- Sem segredos, tokens, chaves de API ou valores reais de `.env`.
- Sem instruções para commitar `.env` ou imprimir variáveis de ambiente.
- Todos os comandos devem existir nos `package.json` do projeto/raiz; caminhos relativos ao projeto OpsPilot.
- Texto em português (pt-BR), estruturado com seções e blocos de código.
- Nenhuma instrução destrutiva.
