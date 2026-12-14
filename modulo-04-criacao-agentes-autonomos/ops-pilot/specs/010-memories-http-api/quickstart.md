# Quickstart: API HTTP de Memórias

**Feature**: `010-memories-http-api` | **Date**: 2026-12-11

Guia de validação end-to-end. Os cenários offline usam `FakeMemoryStore` ou `SqliteMemoryStore(":memory:")` com embeddings fake; nenhum deles baixa modelo ou acessa rede.

## Prerequisites

- Node.js 24 LTS e dependências instaladas (`npm install`).
- Nenhum banco externo: `node:sqlite` é built-in.
- Para o cenário manual com o servidor real, é necessário cache local do modelo de embeddings ou acesso à rede na primeira execução.
- Nunca versionar segredos; o servidor não usa chave de API para memória.

---

## 1. Suíte determinística (offline)

```bash
npm run typecheck
npm test
```

Expected:

- `tsc --noEmit` sem erros.
- `node:test` passa integralmente: os 302 testes da linha de base mais os novos desta feature, incluindo:
  - `src/tests/memory-schemas.test.ts`
  - `src/tests/memory-service.test.ts`
  - `src/tests/memory-list.test.ts`
  - `src/tests/memory-api-create.test.ts`
  - `src/tests/memory-api-list.test.ts`
  - `src/tests/memory-api-delete.test.ts`
  - `src/tests/memory-api-errors.test.ts`
- Nenhum arquivo novo em `data/` durante a suíte.

---

## 2. Criar memória manualmente (US1)

Servidor:

```bash
npm run dev
```

Requisição:

```bash
curl -s -o /tmp/create.json -w '%{http_code}\n' \
  http://localhost:3000/memories \
  -X POST \
  -H 'Content-Type: application/json' \
  -d '{"userId":"u-42","fact":"Prefere os alertas críticos primeiro."}'
```

Expected:

- Status `201`.
- `/tmp/create.json` contém `{ "memory": { "id", "userId": "u-42", "fact", "createdAt" }, "created": true }`.
- `id` e `createdAt` foram gerados pelo servidor.

Repetir a mesma requisição:

- Status `200`.
- `created: false`.
- `memory.id` é o mesmo da primeira resposta.
- Nenhuma linha nova é criada.

Fato sensível:

```bash
curl -s -o /tmp/secret.json -w '%{http_code}\n' \
  http://localhost:3000/memories \
  -X POST \
  -H 'Content-Type: application/json' \
  -d '{"userId":"u-42","fact":"Minha senha é hunter2"}'
```

Expected:

- Status `422`.
- Corpo `{ "code": "SENSITIVE_MEMORY_FACT", "message": "O fato informado não pode ser armazenado." }`.
- O fato e o segredo não aparecem na resposta.
- `GET /memories?userId=u-42` não mostra a linha.

Entradas inválidas (cada uma deve retornar `400` e não gravar):

| Corpo | Motivo |
|-------|--------|
| `{"fact":"x"}` | `userId` ausente |
| `{"userId":"   ","fact":"x"}` | `userId` vazio |
| `{"userId":"u-42","fact":"   "}` | `fact` vazio |
| `{"userId":"u-42","fact":"a\nb"}` | `fact` multilinha |
| `{"userId":"u-42","fact":"<501 chars>"}` | `fact` acima de 500 |

---

## 3. Listar memórias do usuário (US2)

Semear duas memórias para `u-42` e uma para `u-99` (via `POST /memories` ou aprendizado automático).

```bash
curl -s 'http://localhost:3000/memories?userId=u-42&limit=20'
```

Expected:

- Status `200`.
- `{ "memories": [ ... ] }` com apenas memórias de `u-42`.
- Ordem da mais recente para a mais antiga; empate por `id` crescente.
- Cada item contém apenas `id`, `userId`, `fact`, `createdAt`.
- Nenhum item de `u-99`, nenhum embedding, score ou similaridade.

Usuário sem memórias:

```bash
curl -s 'http://localhost:3000/memories?userId=u-vazio'
```

Expected: `200 { "memories": [] }`.

Limite:

- Ausente → no máximo 50.
- `limit=1` → no máximo 1.
- `limit=0`, `limit=-1`, `limit=1.5`, `limit=201`, `limit=abc` → `400`.

`userId` ausente → `400`.

---

## 4. Esquecer por identificador (US3)

Use um `id` retornado pela listagem de `u-42`:

```bash
curl -s -o /tmp/delete.json -w '%{http_code}\n' \
  'http://localhost:3000/memories/<memoryId>?userId=u-42' \
  -X DELETE
```

Expected:

- Status `200`.
- `{ "removed": true }`.
- A listagem de `u-42` não mostra mais o item.
- Memórias de `u-99` continuam intactas.
- Um turno posterior de chat com `userId=u-42` não recebe o fato removido no recall.

Repetir a mesma remoção:

- Status `404`.
- `{ "code": "MEMORY_NOT_FOUND", "message": "Memória não encontrada." }`.

Tentar remover memória de `u-99` usando `userId=u-42`:

- Status `404`, payload idêntico ao de id inexistente.
- A memória de `u-99` permanece.

Entradas inválidas (cada uma deve retornar `400`):

| Requisição | Motivo |
|------------|--------|
| `DELETE /memories/abc` | `userId` ausente |
| `DELETE /memories/?userId=u-42` | `memoryId` vazio |
| `DELETE /memories/abc?userId=%20%20` | `userId` vazio |
| `DELETE /memories/<201 chars>?userId=u-42` | `memoryId` acima de 200 |

---

## 5. Erros e resiliência

- Corpo não JSON → `400 INVALID_BODY` com `issues[0].code = "invalid_json"`.
- Payload acima do limite do `express.json()` → `400 INVALID_BODY` com `code = "payload_too_large"`.
- Store indisponível (teste com fake que lança) → `500 INTERNAL_ERROR` genérico.
- Nenhuma resposta de erro contém `fact`, `userId`, `memoryId`, SQL ou stack.
- Nenhuma requisição gera rejeição não tratada.

---

## 6. Compatibilidade

- `POST /chat` continua retornando `200 { answer, trace, metrics, conversationId }`.
- Nenhuma métrica nova é adicionada ao chat.
- A API não agenda aprendizado automático.
- `forget_preference` continua sendo o esquecimento por texto no chat.
- `src/arena.ts`, `src/bench.ts`, CLIs e `src/mcp/` permanecem inalterados.
- A tabela `memories` é reutilizada sem migração.

---

## 7. Cenário integrado (manual, opcional)

1. `POST /memories` com um fato inédito para `u-42` → `201`.
2. `POST /chat` com `userId: "u-42"` e uma pergunta relacionada → o prompt inclui `[Memórias relevantes do usuário]` com o fato.
3. `GET /memories?userId=u-42` → o fato aparece.
4. `DELETE /memories/<id>?userId=u-42` → `200`.
5. Repetir o `POST /chat` → o fato não aparece mais no prompt/recall.

Observação: o passo 2 depende do modelo de embeddings real e de acesso à rede/cache na primeira execução. Os testes automatizados cobrem o mesmo fluxo com fakes e `":memory:"`.

---

## 8. Resultado da implementação (2026-12-12)

Validação executada offline, sem `.env`, sem rede e sem download do modelo.

| Item | Resultado |
|------|-----------|
| `npm run typecheck` | sem erros |
| `npm test` | 347 testes, 347 passando, 0 falhas (45 novos) |
| Arquivos em `data/` | inalterados pela suíte (`ops-store.json` e `opspilot.db` mantiveram tamanho e mtime) |
| `src/arena.ts`, `src/bench.ts`, `src/mcp/` | sem alterações de produção |
| `POST /chat` | contrato `200 { answer, trace, metrics, conversationId }` inalterado |
| Rotas registradas | `POST /memories`, `GET /memories`, `DELETE /memories/:memoryId?` |

Cenários observados:

```json
{
  "service": {
    "learned": { "created": true },
    "duplicate": { "created": false },
    "multiline": { "status": "INVALID_MEMORY_INPUT" },
    "secret": { "status": "SENSITIVE_MEMORY_FACT" }
  },
  "sqliteList": {
    "user-a": ["terceiro", "segundo", "primeiro"],
    "user-b": ["de outro usuário"]
  },
  "http": {
    "create": { "status": 201, "keys": ["created", "memory"] },
    "duplicate": { "status": 200, "created": false },
    "secret": { "status": 422, "code": "SENSITIVE_MEMORY_FACT" },
    "list": { "status": 200, "count": 1 },
    "emptyList": { "status": 200, "body": { "memories": [] } },
    "recall": ["Trabalha no time de checkout."],
    "remove": { "status": 200, "body": { "removed": true } },
    "crossUser": {
      "status": 404,
      "body": { "code": "MEMORY_NOT_FOUND", "message": "Memória não encontrada." }
    },
    "unknown": {
      "status": 404,
      "body": { "code": "MEMORY_NOT_FOUND", "message": "Memória não encontrada." }
    },
    "afterDelete": { "memories": [] }
  }
}
```

- O fato criado apareceu em `GET /memories` e em um recall posterior.
- O duplicado retornou `200 created: false` sem criar linha nova.
- O fato multilinha retornou `400`; o fato com senha retornou `422` sem ecoar o conteúdo.
- `DELETE` de memória de outro usuário retornou o mesmo `404` de um id desconhecido.
- Nenhum segredo, fato, `userId`, SQL ou stack apareceu em resposta de erro.
- `DELETE /memories` sem identificador chegou ao controller e retornou `400`, não o `404` padrão do Express.
