# Data Model — War room web do OpsPilot

**Feature**: `018-war-room-web`
**Data**: 2026-12-17

Este documento descreve as entidades da UI e os modelos de dados de fronteira (payloads HTTP e configuração CORS). Não há novas tabelas SQLite nesta feature.

## 1. Evento de trace tipado (`TraceEvent`)

União discriminada por `type`, espelhando o domínio atual (`src/agents/strategy.ts`). Todo evento tem `node` (nó de origem). Campos extras de tipos futuros são preservados.

| `type` | Campos além de `type`/`node` | Exibição na UI |
|--------|------------------------------|----------------|
| `thought` | `content: string` | Raciocínio (texto) |
| `action` | `tool: string`, `args: Record<string, unknown>`, `content?: string` | Ferramenta, argumentos (JSON seguro) e conteúdo opcional |
| `observation` | `content: string`, `tool?: string` | Observação e ferramenta opcional |
| `plan` | `steps: string[]`, `content?: string` | Passos numerados e conteúdo opcional |
| `critique` | `content: string` | Crítica (texto) |
| `route` | `route: string`, `reason: string`, `source?: string` | Rota, motivo e origem da decisão |
| `fallback` | `from: string`, `to: string` | Origem → destino do fallback |
| `answer` | `content: string` | Resposta final (texto) |
| desconhecido | quaisquer campos | Fallback genérico: tipo, `node` e campos textuais/JSON seguro |

**Invariantes**:
- A ordem dos eventos no array é preservada na renderização (`<ol>`).
- Trace vazio/ausente em resposta de assistente exibe estado vazio explicativo.
- Nenhum campo é renderizado como HTML; tudo é exibido como texto.
- Evento sem `node` ou com campo obrigatório inválido é tratado como evento genérico/desconhecido, sem quebrar o painel.

## 2. Mensagens do `/chat`

### 2.1 Requisição `POST {apiUrl}/chat` (`ChatRequest`)

| Campo | Tipo | Obrigatório | Regra |
|-------|------|-------------|-------|
| `message` | string | sim | trim não vazio; limite do backend (4000 caracteres) |
| `conversationId` | string | não | enviado apenas quando a conversa atual já recebeu um `conversationId` |

Campos `strategy`, `reflect` e `userId` não são expostos nesta interface.

### 2.2 Resposta `200` — sucesso (`ChatSuccess`)

| Campo | Tipo | Obrigatório | Observação |
|-------|------|-------------|------------|
| `requestId` | string | sim | Correlação da requisição; exibido/associado à mensagem |
| `answer` | string | sim | Resposta do copiloto |
| `trace` | `TraceEvent[]` | sim (pode ser vazio) | Trace completo da resposta |
| `metrics` | objeto | não | Preservado sem renderização obrigatória |
| `conversationId` | string | não | Atualiza o `conversationId` ativo da conversa |

### 2.3 Resposta `202` — aprovação pendente (`ChatPending`)

| Campo | Tipo | Obrigatório | Observação |
|-------|------|-------------|------------|
| `requestId` | string | não (recomendado) | Correlação |
| `approval.id` | string não vazio | sim | Identificador usado na decisão |
| `approval.description` | string não vazia | sim | Descrição legível da ação pendente |
| `trace` | `TraceEvent[]` | não | Preservado no cartão e exibível via "Ver raciocínio" |
| `metrics` | objeto | não | Preservado |

Sem `approval.id` ou `approval.description` → `202` malformado: erro tratado na conversa (sem cartão acionável).

### 2.4 Requisição de decisão `POST {apiUrl}/approvals/{approvalId}` (`ApprovalDecisionRequest` / `ApprovalDecisionResponse`)

| Campo | Tipo | Regra |
|-------|------|-------|
| `decision` | `"approve" \| "deny"` | obrigatório |

O `approvalId` é codificado na URL (`encodeURIComponent`). Resposta `2xx` pode conter:

| Campo | Tipo | Obrigatório | Observação |
|-------|------|-------------|------------|
| `requestId` | string | não | Correlação |
| `status` | string | não | Ex.: `approved`/`denied` |
| `answer` | string | não | Se presente, vira mensagem de assistente no histórico |
| `trace` | `TraceEvent[]` | não | Trace da ação concluída (se houver `answer` ou trace próprio) |
| `metrics` | objeto | não | Preservado |

### 2.5 Payload de erro (`ErrorPayload`)

Formato compatível com o backend existente:

```json
{
  "code": "INVALID_BODY",
  "message": "mensagem legível",
  "issues": [{ "path": "message", "message": "...", "code": "..." }]
}
```

A UI valida o payload com `zod`; usa `message` apenas quando presente e segura, e cai em mensagem genérica por status caso contrário. Nunca exibe stack trace.

## 3. Estado do chat na UI

### 3.1 `ChatState`

| Campo | Tipo | Observação |
|-------|------|------------|
| `conversationId` | `string \| null` | Atualizado quando resposta `200` traz `conversationId` |
| `messages` | `ChatItem[]` | Ordem cronológica de exibição |
| `sending` | boolean | `true` durante requisição de chat; bloqueia novo envio e nova conversa |
| `error` | `UiError \| null` | Erro de chat pendente de retry (mantém rascunho) |
| `lastAttempt` | string \| null | Texto usado no retry |

### 3.2 `ChatItem` (união)

- **Mensagem do operador (`role: "user"`)**: `{ id, content }`.
- **Mensagem do assistente (`role: "assistant"`)**: `{ id, content, requestId?, trace: TraceEvent[], metrics?, traceOpen: boolean }`.
- **Cartão de aprovação (`role: "approval"`)**: ver seção 4.

### 3.3 Transições

| Evento | De | Para | Efeito |
|--------|----|------|--------|
| `submitMessage(draft)` | `sending=false`, draft não vazio | `sending=true` | Inicia requisição; rascunho permanece visível até sucesso/`202` |
| resposta `200` | `sending=true` | `sending=false` | Adiciona mensagem `user` + `assistant`; atualiza `conversationId`; limpa rascunho/erro; `traceOpen=false` |
| resposta `202` válida | `sending=true` | `sending=false` | Adiciona mensagem `user` + cartão de aprovação `pending`; limpa rascunho/erro |
| resposta `202` malformada | `sending=true` | `sending=false`, `error` | Não cria cartão acionável; mantém rascunho e permite retry |
| falha de chat (rede/HTTP/parse) | `sending=true` | `sending=false`, `error` | Mantém rascunho; nenhuma mensagem de assistente; botão "Tentar novamente" reenvia o mesmo texto |
| retry | `sending=false`, `error`, draft | `sending=true` | Reenvia `lastAttempt`; limpa erro ao iniciar |
| nova conversa | `sending=false` | estado inicial | Limpa `messages`, `conversationId`, `error`, `lastAttempt`; desabilitado enquanto `sending=true` |

**Invariantes**:
- No máximo uma requisição de chat em andamento por vez.
- Mensagem vazia/só espaços não gera requisição e mostra erro junto ao campo.
- O rascunho não é perdido quando a requisição falha.
- `conversationId` antigo nunca é enviado após "Nova conversa".

## 4. Aprovação pendente (`ApprovalCardState`)

| Campo | Tipo | Observação |
|-------|------|------------|
| `id` | string | Identificador do cartão/mensagem |
| `approvalId` | string | Identificador da aprovação no backend |
| `requestId` | string? | Correlação |
| `description` | string | Texto legível da ação pendente |
| `state` | `"pending" \| "submitting" \| "approved" \| "denied" \| "error"` | Estados do cartão |
| `decision` | `"approve" \| "deny" \| null` | Última decisão escolhida (usada no retry) |
| `error` | string \| null | Mensagem de falha do envio da decisão |
| `trace` | `TraceEvent[]` | Opcional, vindo do `202` |
| `result` | `{ answer?: string; trace?: TraceEvent[]; requestId?: string; metrics?: unknown } \| null` | Resultado da decisão |
| `traceOpen` | boolean | Controle "Ver raciocínio" do cartão (quando há trace) |

### Transições

| Evento | De | Para | Regra |
|--------|----|------|-------|
| clicar Aprovar/Negar | `pending` | `submitting` | Define `decision`; desabilita ambos os botões |
| resposta `2xx` | `submitting` | `approved`/`denied` | Estado final corresponde à decisão; `result` preenchido; se houver `answer`, adiciona mensagem de assistente com trace |
| falha (rede/HTTP/parse) | `submitting` | `error` | Mantém `decision`; exibe erro e "Tentar novamente" |
| clicar "Tentar novamente" | `error` | `submitting` | Reenvia a mesma `decision` (não permite trocar a decisão após falha) |
| clicar novamente durante `submitting` | `submitting` | `submitting` | Ignorado; não dispara segunda requisição |
| qualquer ação em `approved`/`denied` | final | final | Botões ausentes/desabilitados; nenhum reenvio |

**Invariantes**:
- Um cartão só sai de `pending`/`error` para `submitting` se houver `approvalId` não vazio.
- No máximo uma decisão em voo por cartão; cartões diferentes são independentes.
- Erros `404`/`409` (aprovação inexistente/já resolvida) são exibidos como erro claro e o cartão não é marcado como concluído.

## 5. Configuração da API (`ApiSettings`)

| Campo | Tipo | Regra |
|-------|------|-------|
| `apiUrl` | string | URL absoluta `http`/`https`, sem espaços nas pontas, sem barra final sobrando, sem credenciais (`user:pass@`) |
| `defaultApiUrl` | string | `VITE_API_URL` normalizada ou `http://localhost:3000` |
| `storageKey` | constante | `opspilot.war-room.api-url` |
| `validationError` | string \| null | Erro inline associado ao campo (`aria-invalid`/`aria-describedby`) |
| `dialogOpen` | boolean | Controla o diálogo da engrenagem |

**Regras de normalização/validação** (`normalizeApiUrl`):
- `trim()`; vazio → erro.
- `new URL(raw)` deve ter protocolo `http:` ou `https:`; rejeitar `javascript:`, `file:`, dados etc.
- Rejeitar credenciais (`username`/`password` não vazios).
- Remover barras finais do caminho (`/` → vazio; `/api///` → `/api`).
- Preservar caminho base (ex.: `https://host/api`).
- Persistência tolera `localStorage` indisponível/lançando exceção (usa valor em memória e informa que não foi possível persistir, se aplicável).
- Salvar aplica imediatamente; cancelar/fechar descarta edição e mantém a URL ativa; restaurar padrão grava o `defaultApiUrl`.

## 6. Configuração CORS (backend) — `CorsConfig`

| Campo | Valor |
|-------|-------|
| `CorsConfig.envVar` | `OPSPILOT_CORS_ORIGINS` (lista separada por vírgulas) |
| `CorsConfig.defaultOrigins` | `http://localhost:5173`, `http://127.0.0.1:5173`, `http://localhost:4173`, `http://127.0.0.1:4173` (quando a variável está ausente) |
| `CorsConfig.emptyValue` | String vazia explícita → nenhuma origem permitida |
| `CorsConfig.normalization` | trim, descartar vazios, remover `/` final, deduplicar |
| `CorsConfig.methods` | `GET`, `POST`, `DELETE`, `OPTIONS` |
| `CorsConfig.allowedHeaders` | `Content-Type`, `X-Request-Id` |
| `CorsConfig.exposedHeaders` | `X-Request-Id` |
| `CorsConfig.credentials` | Não habilitadas |
| `CorsConfig.wildcard` | `*` só quando configurado explicitamente na allowlist |
| `CorsConfig.vary` | `Origin` quando houver `Origin` na requisição |

**Invariantes**:
- Requisição de origem permitida recebe `Access-Control-Allow-Origin: <origem>` ecoada.
- Origem não permitida nunca recebe `Access-Control-Allow-Origin`.
- Preflight `OPTIONS` de origem permitida responde `204` com cabeçalhos CORS; de origem negada responde `204` sem eles.
- Respostas de erro (`400`, `404`, `422`, `500`, `503`, `504`) de origem permitida também carregam os cabeçalhos CORS.
- Requisições sem `Origin` (curl, testes internos, MCP) não são afetadas.
