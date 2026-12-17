# Quickstart — Validação do Rastreio Persistido e Logs JSON

**Feature**: `016-persist-trace-logs`
**Data**: 2026-12-16

Guia de validação end-to-end que prova que o recurso funciona. Não contém código de implementação completo; refere-se a `data-model.md` e `contracts/` para detalhes.

## Pré-requisitos

- Projeto OpsPilot com dependências instaladas (`npm install`).
- Banco SQLite operacional acessível (testes usam `:memory:`; rodar localmente usa o banco existente).
- Servidor em execução (`npm run dev`) ou testes via `npm run test`.

## Cenário 1 — Requisição com `requestId` no corpo e cabeçalho `X-Request-Id`

**Objetivo**: validar que o `requestId` é aceito, correlacionado a métricas, trace e linha de log JSON.

1. Enviar `POST /chat` com corpo JSON contendo `requestId: "req-123"` e cabeçalho `X-Request-Id: req-123`.
2. Verificar resposta `200` do turno.
3. Consultar `GET /requests/req-123`.
4. Resultado esperado: registro em `requests` com `requestId = req-123`, métricas presentes, e `trace` com os eventos do turno ordenados por `sequence`.
5. Capturar a saída do logger durante o turno: verificar que cada evento gerou exatamente uma linha JSON válida, contendo apenas metadados (`requestId`, nó, tipo, carimbo, nível) e nenhum campo de payload.

## Cenário 2 — `requestId` apenas no cabeçalho `X-Request-Id`

**Objetivo**: validar que o cabeçalho é fonte canônica quando o corpo não envia `requestId`.

1. Enviar `POST /chat` sem `requestId` no corpo, com `X-Request-Id: req-header`.
2. Verificar resposta `200`.
3. Consultar `GET /requests/req-header`.
4. Resultado esperado: registro encontrado com `requestId = req-header`.

## Cenário 3 — `requestId` ausente (geração automática)

**Objetivo**: validar que o sistema gera um identificador quando nenhum é informado.

1. Enviar `POST /chat` sem `requestId` no corpo e sem `X-Request-Id`.
2. Verificar resposta `200`.
3. O sistema deve ter gerado um `requestId` automaticamente; o registro existe em `requests` e os eventos em `trace_events` estão vinculados a esse identificador gerado.

## Cenário 4 — `requestId` diferente no corpo e no cabeçalho

**Objetivo**: validar que o cabeçalho `X-Request-Id` é a fonte canônica.

1. Enviar `POST /chat` com `requestId: "req-body"` no corpo e `X-Request-Id: req-header` no cabeçalho.
2. Verificar resposta `200`.
3. Consultar `GET /requests/req-header` (cabeçalho) → registro encontrado.
4. Consultar `GET /requests/req-body` (corpo) → não encontrado (`404`) ou redirecionado para o canônico, conforme comportamento definido.

## Cenário 5 — `GET /requests/:id` para `requestId` inexistente

**Objetivo**: validar que não expor dados de outras requisições.

1. Chamar `GET /requests/nao-existe`.
2. Resultado esperado: resposta `404` indicando não encontrado, sem expor dados internos ou de outras requisições.

## Cenário 6 — Isolamento de requisições concorrentes

**Objetivo**: validar que `requestId`s distintos não se misturam.

1. Enviar duas requisições `POST /chat` concorrentes com `requestId`s distintos (ex.: `req-a` e `req-b`).
2. Consultar `GET /requests/req-a` e `GET /requests/req-b`.
3. Resultado esperado: cada consulta retorna apenas o registro e trace da própria requisição, sem mistura de eventos.

## Cenário 7 — `requestId` com formato inválido

**Objetivo**: validar rejeição amigável.

1. Enviar `POST /chat` com `requestId` vazio ou com caracteres não permitidos (ou `GET /requests/:id` com `:id` inválido).
2. Resultado esperado: resposta `400` com erro de validação amigável, sem expor detalhes internos.

## Como executar os testes automatizados

- Suíte completa: `npm run test` (`node:test` via `tsx`, testes em `src/tests/**`).
- Typecheck: `npm run typecheck` (`tsc --noEmit`).
- Testes específicos deste recurso: `npm run test -- obs-logger sqlite-trace-store requests-controller http-chat-request-id` (ou nomes de arquivo conforme implementação).

## Critérios de sucesso (validação)

- 100% das requisições com `requestId` produzem registro em `requests` e ao menos um evento em `trace_events` vinculados ao `requestId`.
- 100% das linhas de log JSON contêm exatamente um objeto JSON por evento, apenas metadados, nenhum payload.
- 100% das consultas `GET /requests/:id` existentes retornam registro + trace ordenado cronologicamente.
- 100% dos eventos em `trace_events` têm `node` preenchido.
- 100% das consultas para `requestId` inexistente retornam `404` sem expor dados de outras requisições.
