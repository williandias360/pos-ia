# Contrato HTTP — CORS do backend

**Feature**: `018-war-room-web`
**Data**: 2026-12-17
**Implementação prevista**: `src/http/cors.ts`, registrado em `createApp` (`src/http/server.ts`)

## Configuração

| Item | Regra |
|------|-------|
| Variável | `OPSPILOT_CORS_ORIGINS` |
| Formato | Origens separadas por vírgula (`http://host:porta,https://app.exemplo.com`) |
| Ausente (`undefined`) | Padrão local: `http://localhost:5173`, `http://127.0.0.1:5173`, `http://localhost:4173`, `http://127.0.0.1:4173` |
| Presente e vazia (`""` ou só vírgulas/espaços) | Nenhuma origem permitida |
| Normalização | `trim`, remover `/` final, descartar vazios, deduplicar |
| Wildcard | `*` permitido somente se configurado explicitamente; sem credenciais |
| Credenciais | Não habilitadas (`Access-Control-Allow-Credentials` nunca é enviado) |

## Cabeçalhos para origem permitida

Toda resposta a uma requisição que tenha `Origin` na allowlist (inclusive erros) inclui:

```http
Access-Control-Allow-Origin: http://localhost:5173
Access-Control-Expose-Headers: X-Request-Id
Vary: Origin
```

Preflight (`OPTIONS`) de origem permitida responde `204` e inclui ainda:

```http
Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS
Access-Control-Allow-Headers: Content-Type, X-Request-Id
Access-Control-Max-Age: 600
```

## Comportamento por cenário

### 1. Preflight permitido

```http
OPTIONS /chat HTTP/1.1
Origin: http://localhost:5173
Access-Control-Request-Method: POST
Access-Control-Request-Headers: content-type

HTTP/1.1 204 No Content
Access-Control-Allow-Origin: http://localhost:5173
Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS
Access-Control-Allow-Headers: Content-Type, X-Request-Id
Access-Control-Expose-Headers: X-Request-Id
Access-Control-Max-Age: 600
Vary: Origin
```

### 2. Requisição real permitida

```http
POST /chat HTTP/1.1
Origin: http://localhost:5173
Content-Type: application/json

HTTP/1.1 200 OK
Access-Control-Allow-Origin: http://localhost:5173
Access-Control-Expose-Headers: X-Request-Id
Vary: Origin
```

### 3. Origem não permitida

- Preflight: `204` **sem** `Access-Control-Allow-Origin` (o navegador bloqueia a requisição real).
- Requisição real: processada normalmente pelo servidor, porém **sem** `Access-Control-Allow-Origin` (CORS não é autorização de servidor; o navegador impede a leitura da resposta). `Vary: Origin` pode estar presente.
- Nunca ecoar uma origem fora da allowlist.

### 4. Resposta de erro de origem permitida

Erros do parser JSON, validações (`400`), não encontrado (`404`), erros de domínio (`422`, `503`, `504`) e erro interno (`500`) também devem carregar:

```http
Access-Control-Allow-Origin: http://localhost:5173
Access-Control-Expose-Headers: X-Request-Id
Vary: Origin
```

Isso é garantido registrando o middleware CORS antes de `express.json()`, das rotas e do middleware de erro.

### 5. Requisição sem `Origin`

Curling/testes internos/MCP seguem o fluxo normal, sem exigência de cabeçalhos CORS.

## Ordem do middleware em `createApp`

1. `app.disable("x-powered-by")`
2. Middleware CORS (calcula/define cabeçalhos e responde `OPTIONS` com `204`)
3. `express.json()`
4. Rotas
5. Middleware de erro

## Funções puras e testes esperados

- `parseCorsOrigins(raw)`:
  - `undefined` → origens padrão locais;
  - lista com espaços/vírgulas extras/barras finais → origens normalizadas e únicas;
  - `""` → `[]`;
  - `*` preservado.
- `resolveCorsHeaders(origin, allowedOrigins)`:
  - sem `Origin` → `{}`;
  - origem permitida → `Access-Control-Allow-Origin` com a origem (ou `*` se configurado wildcard) e `Vary: Origin`;
  - origem negada → apenas `Vary: Origin` (sem allow-origin).
- Integração HTTP (`createApp` + servidor de teste):
  - preflight permitido `204` com métodos/cabeçalhos;
  - origem negada sem `Access-Control-Allow-Origin`;
  - `POST /chat` com origem permitida devolve `Access-Control-Allow-Origin`;
  - `POST /chat` inválido (`400`) com origem permitida também devolve `Access-Control-Allow-Origin`;
  - `OPSPILOT_CORS_ORIGINS` injetada via `env` altera a allowlist usada pelo app.
