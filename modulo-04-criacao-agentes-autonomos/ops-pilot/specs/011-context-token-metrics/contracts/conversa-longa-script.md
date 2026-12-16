# Contract: `scripts/conversa-longa.sh`

**Feature**: `011-context-token-metrics` | **Date**: 2026-12-14

Script bash de validação manual. Conduz uma conversa de múltiplos turnos no `POST /chat`, reutilizando o mesmo `conversationId`, e imprime o `promptTokens` de cada turno.

## Requisitos do ambiente

- `bash`
- `curl`
- `jq`
- Servidor OpsPilot em execução com `POST /chat` disponível

O script não lê `.env`, não imprime segredos e não exige chave de API própria.

## Configuração

| Variável | Obrigatória | Default | Regra |
|----------|-------------|---------|-------|
| `BASE_URL` | não | `http://localhost:3000` | URL base do servidor; barra final é normalizada |
| `TURNS` | não | `8` | inteiro `>= 1`; valores inválidos falham antes de qualquer requisição |

- `userId` é fixo em `u-longa` para a demonstração.
- `strategy` e `reflect` não são configurados; o chat usa os defaults existentes.
- A primeira requisição não envia `conversationId`; a resposta fornece o id, reutilizado nos turnos seguintes.
- As mensagens são distintas e cicladas se `TURNS` exceder a lista interna.

## Saída

### stdout

Exatamente uma linha por turno:

```text
turno 1: promptTokens=123
turno 2: promptTokens=456
turno 3: promptTokens=n/a
```

- `<n>` é 1-based.
- `<valor>` é o inteiro retornado em `metrics.promptTokens`.
- `n/a` representa `metrics.promptTokens === null`.
- Nenhuma linha extra é impressa em stdout.

### stderr

Informações auxiliares e erros:

```text
conversa=conv-123
```

ou

```text
erro: servidor inacessível em http://localhost:3000
```

## Exit codes

| Código | Situação |
|--------|----------|
| `0` | todos os turnos concluídos e impressos |
| `1` | configuração inválida, dependência ausente, servidor inacessível, status diferente de `200`, JSON inválido, contrato de resposta violado ou falha de `curl`/`jq` |

## Falhas de contrato

O script deve falhar, com mensagem em stderr e exit code `1`, quando:

- `curl` não conseguir conectar.
- A resposta HTTP não for `200`.
- O corpo não for JSON válido.
- `conversationId` estiver ausente na primeira resposta.
- `metrics` estiver ausente.
- `metrics.promptTokens` estiver ausente.
- `metrics.promptTokens` não for `null` nem inteiro `>= 0`.
- `TURNS` não for inteiro `>= 1`.
- `jq` ou `curl` não estiverem instalados.

## Exemplo

```bash
BASE_URL=http://localhost:3000 TURNS=3 bash scripts/conversa-longa.sh
```

Saída esperada em stdout:

```text
turno 1: promptTokens=812
turno 2: promptTokens=947
turno 3: promptTokens=1104
```

Saída esperada em stderr:

```text
conversa=conv-123
```

## Teste automatizado

O contrato é coberto por `src/tests/conversa-longa-script.test.ts`:

- Sobe um servidor local com `node:http` que responde `POST /chat`.
- Executa o script com `execFile("bash", ...)` e `BASE_URL`/`TURNS` no ambiente.
- Verifica exatamente `N` linhas em stdout, no formato `turno <n>: promptTokens=<valor>`.
- Verifica `n/a` quando a resposta traz `promptTokens: null`.
- Verifica exit code não zero para status `500`, JSON inválido, `conversationId` ausente e `metrics.promptTokens` ausente.
- Não usa rede externa, modelo real ou `.env`.
