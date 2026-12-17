# Feature Specification: Estatísticas agregadas de requisições

**Feature**: `017-request-stats`
**Created**: 2026-12-17
**Status**: Draft
**Input**: "Crie GET /stats?since=24 sobre requests: total, erros, tokens, custo (:free=0), p50/p95, por rota e modelo"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Visão agregada da operação (Priority: P1)

Um operador de plantão consulta `GET /stats?since=24` e recebe, para as requisições das últimas 24 horas, o total de requisições, o número de erros, o total de tokens de prompt, o custo estimado, os percentis de latência p50/p95 e as mesmas métricas quebradas por rota e por modelo.

**Why this priority**: É a forma direta de acompanhar volume, erros, consumo e custo da operação sem inspecionar requisição por requisição.

**Independent Test**: Popular a tabela `requests` (e os eventos de rota em `trace_events`) com requisições dentro e fora da janela e verificar que `GET /stats?since=24` retorna apenas as requisições dentro da janela, com os agregados e as quebras por rota e modelo corretos.

**Acceptance Scenarios**:

1. **Given** requisições `completed` e `failed` dentro da janela, **When** `GET /stats?since=24` é chamado, **Then** `total`, `errors`, `tokens`, `cost`, `latencyMs.p50` e `latencyMs.p95` refletem apenas essas requisições.
2. **Given** requisições mais antigas que a janela, **When** `GET /stats?since=24` é chamado, **Then** elas não entram em nenhum agregado.
3. **Given** o parâmetro `since` ausente, **When** `GET /stats` é chamado, **Then** a janela padrão é de 24 horas.
4. **Given** `since` inválido (não inteiro, zero, negativo ou acima do máximo), **When** `GET /stats` é chamado, **Then** a resposta é `400` com código `INVALID_QUERY` e issues de validação.
5. **Given** requisições de modelos com sufixo `:free`, **When** as estatísticas são calculadas, **Then** o custo dessas requisições é `0`.
6. **Given** requisições com rotas diferentes (ou sem evento de rota), **When** as estatísticas são calculadas, **Then** `byRoute` agrupa por rota e usa `unknown` quando não há rota.
7. **Given** requisições com modelos diferentes (ou sem modelo), **When** as estatísticas são calculadas, **Then** `byModel` agrupa por modelo e usa `unknown` quando não há modelo.

### Edge Cases

- Métricas ausentes, nulas ou com tipos inesperados não devem quebrar o cálculo; campos inválidos contam como `0`/`unknown`.
- Janela sem nenhuma requisição retorna agregados zerados e listas vazias.
- Requisição sem evento `route` em `trace_events` entra no grupo `unknown`.
- `tokens` considera `metrics.promptTokens` (tokens de prompt reportados); quando ausente, conta `0`.
- Latência considera `metrics.latencyMs`; quando ausente/inválida, conta `0`.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST expor `GET /stats` com o parâmetro de consulta `since` expresso em horas.
- **FR-002**: O sistema MUST agregar, para as requisições cujo `created_at` está dentro da janela, `total`, `errors` (status `failed`), `tokens` (soma de `metrics.promptTokens`) e `cost`.
- **FR-003**: O sistema MUST calcular os percentis `p50` e `p95` de `metrics.latencyMs`.
- **FR-004**: O sistema MUST quebrar os mesmos agregados por rota (`byRoute`) e por modelo (`byModel`).
- **FR-005**: O sistema MUST considerar custo `0` para modelos cujo nome termina em `:free` e MUST calcular o custo dos demais modelos a partir da taxa configurável de preço por milhão de tokens.
- **FR-006**: O sistema MUST validar `since` como inteiro positivo, com máximo de 8760 horas, usando `24` como padrão quando ausente; entradas inválidas MUST retornar `400` com código `INVALID_QUERY`.
- **FR-007**: O sistema MUST delimitar a janela por `requests.created_at` e MUST derivar a rota do primeiro evento `route` da requisição em `trace_events`, usando `unknown` quando ausente.
- **FR-008**: O cálculo agregado MUST ser uma função pura, tolerante a métricas inválidas, e não MUST alterar os registros persistidos.

### Key Entities *(include if feature involves data)*

- **Requisição (`requests`)**: registro de métricas por `requestId`, com `created_at`, `status` e `metrics` (JSON).
- **Evento de rota (`trace_events` com `type = 'route'`)**: payload contendo `route` (`react`, `planExecute`, `reflect`), usado para a quebra por rota.
- **Estatísticas**: agregado da janela com `total`, `errors`, `tokens`, `cost`, `latencyMs.p50`, `latencyMs.p95`, `byRoute` e `byModel`.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% das chamadas `GET /stats?since=N` retornam apenas requisições com `created_at` dentro das últimas `N` horas.
- **SC-002**: 100% dos modelos terminados em `:free` aparecem com custo `0` nos agregados.
- **SC-003**: 100% das requisições com status `failed` são contabilizadas em `errors`.
- **SC-004**: 100% das chamadas com `since` inválido retornam `400 INVALID_QUERY`, sem executar agregação.
- **SC-005**: Os percentis p50/p95 são determinísticos para o mesmo conjunto de latências.

## Assumptions

- `since` é medido em horas e a janela é `[agora - since horas, agora]`.
- O custo é uma estimativa em USD calculada sobre tokens de prompt, com taxa configurável por milhão de tokens; modelos `:free` custam `0`.
- A rota é obtida do primeiro evento `route` em `trace_events`; sem evento, a requisição entra em `unknown`.
- Percentis usam a definição nearest-rank sobre os valores ordenados; conjunto vazio resulta em `0`.
