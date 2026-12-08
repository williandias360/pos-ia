# Implementation Plan: Status de Provedores Externos

**Branch**: `005-provider-status-tool` | **Date**: 2026-12-03 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/005-provider-status-tool/spec.md`

**Note**: This template is filled in by the `/speckit.plan` command; its definition describes the execution workflow.

## Summary

Adicionar a ferramenta `check_provider_status` ao agente de plantão para consultar o estado atual de provedores externos (GitHub e Cloudflare) em suas páginas públicas de status, sem chave de API. A ferramenta responde em uma linha compacta (`provedor: indicador — descrição`) e transforma timeout, falha de rede, 5xx, 4xx e resposta inválida em observações legíveis, sem lançar exceção para o modelo. A chamada HTTP fica em um serviço com `fetch` injetável, timeout de 5s por tentativa e exatamente uma nova tentativa em falha de rede/timeout/5xx; os testes usam um `fetch` falso e não acessam a rede.

## Technical Context

**Language/Version**: Node.js 24 LTS, TypeScript ESM com `strict: true`

**Primary Dependencies**: `zod` (fronteira e validação da resposta), `@langchain/core` (`tool`), `fetch` global e `AbortSignal.timeout` nativos do Node; sem dependência npm nova

**Storage**: N/A — a feature não persiste dados; consulta somente leitura à página pública de status

**Testing**: `node:test` via `tsx`, com `fetch` falso injetado; nenhum teste acessa a rede real

**Target Platform**: Runtime Node.js do servidor HTTP e da CLI de arena/bench do OpsPilot

**Project Type**: Single project (serviço HTTP + agente LangChain)

**Performance Goals**: Resultado em uma única chamada; pior caso limitado a ~10s (duas tentativas de até 5s), sem espera indefinida

**Constraints**: Sem chave/credencial; timeouts por tentativa; exatamente uma nova tentativa em falha de rede/timeout/5xx; 4xx e resposta inválida não são repetidos; resultado em uma linha compacta; nenhuma exceção escapa da ferramenta

**Scale/Scope**: 2 provedores (`github`, `cloudflare`), 1 ferramenta nova; sem cache, histórico ou persistência

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Princípio | Aderência |
|-----------|-----------|
| 1. Camadas explícitas / domínio sem IO | IO HTTP concentrado em `src/services/provider-status-service.ts`; `src/agents/tools.ts` apenas valida a entrada, chama o serviço e traduz o resultado. Formatação e validação de payload são funções puras. |
| 2. Validação na fronteira com zod | `provider` é enum zod com default `github`; a resposta externa é validada por `providerStatusPayloadSchema` antes de virar saída. |
| 3. Erros são domínio | Falhas previsíveis viram `ProviderStatusError` com códigos estáveis (`PROVIDER_STATUS_TIMEOUT`, `PROVIDER_STATUS_NETWORK`, `PROVIDER_STATUS_HTTP`, `PROVIDER_STATUS_INVALID_RESPONSE`), traduzidas pela ferramenta em uma linha legível. |
| 4. Teste é parte da tarefa | Novos testes em `src/tests/provider-status.test.ts` e `src/tests/provider-status-tool.test.ts`; `tool-descriptions.test.ts` é ajustado ao novo contrato de saída. `npm run typecheck` e `npm test` permanecem verdes. |
| 5. Segurança por padrão | Endpoints públicos, sem segredo, sem `.env`, sem leitura de credenciais; nenhuma ação destrutiva. |
| 6. Spec antes de código | Spec `spec.md` aprovada e este plano derivado dela. |
| 7. Pequeno e reversível | Uma ferramenta, um serviço e testes; sem migração de dados nem alteração de contrato existente. |
| 8. Funções puras | `formatProviderStatus`, normalização de descrição e schema de validação são puros; o efeito de rede fica isolado atrás de `FetchLike`. |
| 9. Persistência SQLite | Não se aplica: a feature é somente leitura de status externo e não cria schema, query ou estado persistido. |
| Stack obrigatória | Node 24, TypeScript ESM strict, zod, `node:test` via `tsx`; `fetch`/`AbortSignal.timeout` são nativos. |

**Gate result**: PASS — nenhuma violação; `Complexity Tracking` fica vazio.

**Re-check pós-design (Phase 1)**: PASS — o design final manteve IO isolado no serviço, validação zod na fronteira e no payload, erros de domínio traduzidos na tool, nenhuma dependência nova e nenhuma persistência. Nenhum gate precisou de justificativa em `Complexity Tracking`.

## Project Structure

### Documentation (this feature)

```text
specs/005-provider-status-tool/
├── plan.md              # This file (/speckit.plan command output)
├── research.md          # Phase 0 output (/speckit.plan command)
├── data-model.md        # Phase 1 output (/speckit.plan command)
├── quickstart.md        # Phase 1 output (/speckit.plan command)
├── contracts/           # Phase 1 output (/speckit.plan command)
│   └── provider-status-tool.md
└── tasks.md             # Phase 2 output (/speckit.tasks command - NOT created by /speckit.plan)
```

### Source Code (repository root)

```text
src/
├── agents/
│   ├── errors.ts                 # + ProviderStatusError
│   └── tools.ts                  # + check_provider_status e schema do provider
├── services/
│   └── provider-status-service.ts  # NOVO: fetch injetável, timeout, retry, validação, formatação
└── tests/
    ├── provider-status.test.ts       # NOVO: serviço (sucesso, timeout, rede, 5xx, 4xx, inválido)
    ├── provider-status-tool.test.ts  # NOVO: ferramenta (default, saída, erro como observação)
    └── tool-descriptions.test.ts     # AJUSTE: contrato de saída específico da nova tool
```

**Structure Decision**: Projeto único. O IO HTTP vai para a camada de serviço para manter `src/agents/tools.ts` fino e o domínio puro, seguindo o princípio 1 da constitution. A ferramenta é registrada em `createAgentTools` e recebe o `fetch` injetável por opções, preservando as chamadas existentes `createAgentTools(store)`.

## Complexity Tracking

> **Fill ONLY if Constitution Check has violations that must be justified**

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| (nenhuma) | — | — |
