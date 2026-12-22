# Contrato HTTP — API consumida pela war room

**Feature**: `018-war-room-web`
**Data**: 2026-12-17
**Consumidor**: `web/` (`web/src/lib/api-client.ts`)
**Base URL**: definida por `VITE_API_URL` (fallback `http://localhost:3000`) ou sobrescrita pela engrenagem (persistida em `localStorage`)

> O backend existente já implementa `POST /chat` com respostas `200` e erros. O tratamento de `202` e o endpoint de decisão `POST /approvals/:id` são o **contrato assumido** para a experiência de aprovação da war room; o gatilho de negócio e a continuidade da ação no backend estão fora do escopo desta feature (ver `spec.md`, Assumptions).

## 1. `POST {apiUrl}/chat`

### Requisição

```http
POST {apiUrl}/chat HTTP/1.1
Content-Type: application/json
Accept: application/json

{
  "message": "liste os incidentes abertos",
  "conversationId": "conv-123"
}
```

| Campo | Tipo | Obrigatório | Regra |
|-------|------|-------------|-------|
| `message` | string | sim | Não vazio/só espaços; máximo 4000 caracteres (validação do backend) |
| `conversationId` | string | não | Enviado apenas em turnos após a primeira resposta que o retornou |

Campos `strategy`, `reflect`, `userId` não são enviados pela war room nesta versão.

### Resposta `200` — sucesso

```json
{
  "requestId": "req-1",
  "answer": "Existem 2 incidentes abertos.",
  "trace": [
    { "type": "thought", "node": "react", "content": "Vou listar os alertas." },
    { "type": "action", "node": "react", "tool": "list_alerts", "args": { "status": "open" } },
    { "type": "observation", "node": "react", "tool": "list_alerts", "content": "[]" },
    { "type": "answer", "node": "resposta", "content": "Existem 2 incidentes abertos." }
  ],
  "metrics": { "llmCalls": 1, "latencyMs": 120 },
  "conversationId": "conv-123"
}
```

Regras de consumo:
- Validar com `zod`: `requestId`, `answer`, `trace` (array; eventos desconhecidos preservados) obrigatórios; `metrics`/`conversationId` opcionais.
- Exibir `answer` como texto; oferecer "Ver raciocínio" com o `trace` na ordem recebida.
- Guardar `conversationId` para o próximo turno.
- Resposta `200` com JSON inválido ou campos obrigatórios ausentes → erro de resposta malformada (mensagem tratada, sem travar).

### Resposta `202` — aprovação pendente

```json
{
  "requestId": "req-2",
  "approval": {
    "id": "apr-9",
    "description": "Resolver o incidente inc-123 (severidade alta) no checkout."
  },
  "trace": [
    { "type": "action", "node": "react", "tool": "resolve_incident", "args": { "incidentId": "inc-123" } }
  ],
  "metrics": { "llmCalls": 1, "latencyMs": 80 }
}
```

Regras de consumo:
- `approval.id` (string não vazia) e `approval.description` (string não vazia) são obrigatórios para renderizar o cartão acionável.
- `requestId`, `trace` e `metrics` são opcionais.
- `202` sem `approval` válido → erro tratado na conversa; nenhum cartão acionável é criado.
- O cartão exibe a descrição e os botões "Aprovar" e "Negar"; se houver `trace`, o cartão pode oferecer "Ver raciocínio".

### Erros (`4xx`/`5xx`)

Formato esperado (compatível com o backend atual):

```json
{
  "code": "INVALID_BODY",
  "message": "message não pode ser vazio.",
  "issues": [{ "path": "message", "message": "message não pode ser vazio.", "code": "too_small" }]
}
```

A UI lê `message` somente se o payload validar como objeto com `message: string` não vazia; caso contrário usa mensagem genérica por status. Nunca exibe stack trace nem campos internos.

| Status | Contexto | Mensagem na UI (pt-BR) |
|--------|----------|------------------------|
| `400` | Validação/JSON inválido | Usa `message` seguro quando houver; senão "A mensagem não pôde ser enviada. Verifique os dados e tente novamente." |
| `404` | Conversa inexistente | Usa `message` seguro; senão "A conversa não foi encontrada. Inicie uma nova conversa." |
| `422` | Estratégia inválida/regra de domínio | Usa `message` seguro; senão "A solicitação não pôde ser processada." |
| `503` | Modelo indisponível | "O modelo está indisponível no momento. Tente novamente." |
| `504` | Timeout do chat | "O copiloto demorou demais para responder. Tente novamente." |
| `500` | Erro interno | "Ocorreu um erro interno. Tente novamente." |
| rede/CORS | `fetch` rejeitou | "Não foi possível conectar à API. Verifique a URL configurada e tente novamente." |
| JSON inválido | Resposta não parseável | "Resposta inválida da API. Tente novamente." |

Para todos os erros de chat: o rascunho digitado é preservado e é oferecido "Tentar novamente".

## 2. `POST {apiUrl}/approvals/{approvalId}` — decisão de aprovação (contrato assumido)

### Requisição

```http
POST {apiUrl}/approvals/apr-9 HTTP/1.1
Content-Type: application/json
Accept: application/json

{ "decision": "approve" }
```

| Campo | Tipo | Regra |
|-------|------|-------|
| `decision` | `"approve" \| "deny"` | Obrigatório; um dos dois valores |
| URL | `approvalId` | Codificado com `encodeURIComponent` |

### Resposta `2xx` — decisão registrada

```json
{
  "requestId": "req-2",
  "status": "approved",
  "answer": "Incidente inc-123 resolvido.",
  "trace": [{ "type": "answer", "node": "resposta", "content": "Incidente inc-123 resolvido." }],
  "metrics": { "llmCalls": 1, "latencyMs": 90 }
}
```

Regras de consumo:
- Qualquer `2xx` confirma a decisão: o cartão vai para `approved` (se `decision = "approve"`) ou `denied` (se `decision = "deny"`), sem reenviar.
- Se `answer` estiver presente (string não vazia), adicionar mensagem de assistente ao histórico com `trace` (se presente) e "Ver raciocínio".
- `requestId`, `status`, `metrics` são opcionais/tolerados.

### Erros

- `404`/`409`: aprovação inexistente ou já resolvida → cartão em `error` com mensagem clara ("Esta aprovação não está mais pendente.") e botão "Tentar novamente" (reenvia a mesma decisão).
- `4xx`/`5xx`/rede/JSON inválido: cartão em `error`, mantém `decision`, permite "Tentar novamente"; nunca marca como aprovado/negado.
- Envio duplicado: enquanto a requisição está em andamento, cliques adicionais são ignorados e ambos os botões ficam desabilitados.

## 3. CORS

As chamadas acima podem partir de origem diferente da API (ex.: `http://localhost:5173` → `http://localhost:3000`). O backend deve atender ao contrato em [http-cors.md](./http-cors.md). A UI envia `Content-Type: application/json` e trata rejeição de `fetch` como erro de comunicação amigável.
