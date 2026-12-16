# Quickstart: Instrumentação de Contexto e Tokens

**Feature**: `011-context-token-metrics` | **Date**: 2026-12-14

Guia de validação end-to-end. Os cenários automatizados são offline e determinísticos; o cenário manual de conversa longa usa um servidor real já configurado.

## Prerequisites

- Node.js 24 LTS e dependências instaladas (`npm install`).
- `bash`, `curl` e `jq` para o script de conversa longa.
- Para o cenário manual com modelo real, a configuração de ambiente do servidor já existente. Nunca versionar ou imprimir segredos.

Referências:

- [Contrato HTTP do chat](./contracts/http-chat-metrics.md)
- [Contrato do módulo de tokens](./contracts/context-tokens.md)
- [Contrato do script](./contracts/conversa-longa-script.md)
- [Modelo de dados](./data-model.md)

---

## 1. Gates estáticos e suíte

```bash
npm run typecheck
npm test
```

Expected:

- `tsc --noEmit` sem erros.
- `node:test` passa integralmente.
- Nenhum arquivo novo em `data/` é criado pela suíte.
- Os testes novos incluem:
  - `src/tests/tokens.test.ts`
  - `src/tests/token-usage.test.ts`
  - `src/tests/chat-token-metrics.test.ts`
  - `src/tests/chat-context-breakdown.test.ts`
  - `src/tests/conversa-longa-script.test.ts`

---

## 2. Estimativa de tokens (US2)

Executar os testes unitários:

```bash
node --import tsx --test src/tests/tokens.test.ts
```

Expected:

- `estimateTokens("") === 0`
- `estimateTokens("abcd") === 1`
- `estimateTokens("abcde") === 2`
- `estimateTokens("abcdefghi") === 3`
- Textos com acentos e quebras de linha não lançam.
- `estimateContextBreakdown` retorna todos os campos, com `total` igual à soma.
- Fonte ausente vale `0`, nunca `undefined`.
- O mesmo input produz o mesmo breakdown.

---

## 3. Usage real e breakdown no `/chat` (US1 e US2)

Executar o teste de integração:

```bash
node --import tsx --test src/tests/chat-token-metrics.test.ts src/tests/chat-context-breakdown.test.ts
```

Expected:

- Resposta `200` contém `metrics.promptTokens` e `metrics.contextBreakdown`.
- `promptTokens` soma o usage de todas as chamadas do turno.
- Sem usage reportado, `promptTokens` é `null`, não uma estimativa.
- Usage parcial soma apenas os valores reportados.
- `promptTokens: 0` permanece `0`.
- `contextBreakdown.system`, `history`, `memories` e `request` refletem os textos do turno.
- `contextBreakdown.total` é a soma dos quatro campos.
- Requisições concorrentes não misturam usage nem breakdown.
- Respostas de erro não contêm as novas métricas.

Validação manual com servidor real:

```bash
curl -s http://localhost:3000/chat \
  -X POST \
  -H 'Content-Type: application/json' \
  -d '{"message":"Liste os alertas em disparo."}' \
  | jq '.metrics'
```

Expected (exemplo):

```json
{
  "llmCalls": 2,
  "latencyMs": 1840,
  "historyMessages": 0,
  "promptTokens": 1234,
  "contextBreakdown": {
    "system": 180,
    "history": 0,
    "memories": 0,
    "request": 12,
    "total": 192
  }
}
```

Observações:

- `promptTokens` pode ser `null` se o provedor/modelo não reportar usage.
- `promptTokens` inclui instruções internas e schemas de ferramentas; o breakdown não, então os valores podem divergir.
- O breakdown é uma estimativa; não é usado como fallback de `promptTokens`.

---

## 4. Conversa longa (US3)

Com o servidor em execução:

```bash
BASE_URL=http://localhost:3000 TURNS=3 bash scripts/conversa-longa.sh
```

Expected em stdout:

```text
turno 1: promptTokens=812
turno 2: promptTokens=947
turno 3: promptTokens=1104
```

Expected em stderr:

```text
conversa=conv-123
```

- Exatamente três linhas em stdout.
- A mesma conversa é reutilizada nos três turnos.
- Se um turno não tiver usage real, a linha correspondente mostra `promptTokens=n/a` e o script continua.
- O script não lê `.env` e não imprime segredos.

Variação com `TURNS` maior que a lista interna:

```bash
TURNS=10 bash scripts/conversa-longa.sh
```

Expected: 10 linhas, com as mensagens cicladas.

---

## 5. Falhas do script

Servidor inacessível:

```bash
BASE_URL=http://127.0.0.1:1 TURNS=1 bash scripts/conversa-longa.sh
echo $?
```

Expected:

- Mensagem de erro em stderr.
- Exit code diferente de `0`.

Configuração inválida:

```bash
TURNS=0 bash scripts/conversa-longa.sh
echo $?
```

Expected:

- Erro antes de qualquer requisição.
- Exit code diferente de `0`.

Contrato quebrado (servidor de teste responde sem `metrics.promptTokens`):

- Erro em stderr.
- Exit code diferente de `0`.
- Nenhuma linha de sucesso para o turno inválido.

---

## 6. Concorrência e isolamento

```bash
node --import tsx --test src/tests/chat-token-metrics.test.ts
```

Expected:

- Requisições simultâneas com usages distintos retornam cada uma o próprio `promptTokens`.
- Nenhum breakdown contém dados de outra conversa.
- Nenhum contador global é compartilhado.

---

## 7. Compatibilidade

- `POST /chat` continua retornando `answer`, `trace`, `metrics` e `conversationId`.
- `llmCalls`, `latencyMs` e `historyMessages` permanecem.
- `promptTokens` e `contextBreakdown` são aditivos e aparecem somente em respostas `200`.
- `src/arena.ts`, `src/bench.ts`, CLIs e `src/mcp/` não passam a expor as novas métricas.
- Nenhuma migração de SQLite é necessária.

---

## 8. Resultados observados na implementação (2026-12-14)

Execução real da suíte após a implementação:

```text
npm run typecheck   # sem erros
npm test            # tests 401 / pass 401 / fail 0
```

- Baseline antes da feature: 347 testes verdes.
- Novos testes: `tokens.test.ts` (9), `token-usage.test.ts` (10), `chat-token-metrics.test.ts` (8), `chat-context-breakdown.test.ts` (6), `conversa-longa-script.test.ts` (8), além de casos novos em `react`, `reflection`, `plan-and-execute` e `history`.
- `data/` permaneceu intocado; a suíte usa stores em memória e servidores em porta efêmera.

Validação manual do script contra um stub local (`node:http`):

```text
$ BASE_URL=http://127.0.0.1:3111 TURNS=3 bash scripts/conversa-longa.sh
conversa=conv-demo          # stderr
turno 1: promptTokens=500   # stdout
turno 2: promptTokens=n/a   # stdout
turno 3: promptTokens=1500  # stdout
$ echo $?
0
```

- Exit code `0` no caminho feliz, `1` em servidor inacessível, HTTP 500, JSON inválido, contrato incompleto e `TURNS` inválido.
- `bash -n scripts/conversa-longa.sh` sem erros de sintaxe.
- Contrato do `/chat` verificado como aditivo: `llmCalls`, `latencyMs`, `historyMessages` preservados; `promptTokens` e `contextBreakdown` novos.
- Arena, bench, CLIs e MCP não foram alterados.
