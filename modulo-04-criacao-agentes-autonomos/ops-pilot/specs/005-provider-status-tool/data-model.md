# Phase 1 Data Model: Status de Provedores Externos

**Feature**: `005-provider-status-tool` | **Date**: 2026-12-03

Esta feature não possui entidades persistidas. O "modelo" abaixo descreve os tipos em memória, as regras de validação e a máquina de estados de uma consulta. Não há tabela SQLite, migração ou seed.

---

## 1. Tipos de domínio

### `Provider`

```ts
type Provider = "github" | "cloudflare";
```

- **Valores aceitos**: somente os dois literais.
- **Origem**: enum zod na fronteira da tool.
- **Default**: `github` quando omitido.
- **Invariante**: todo `Provider` tem uma entrada em `PROVIDER_STATUS_ENDPOINTS` e em `PROVIDER_LABELS`.

### `ProviderStatusPayload`

```ts
interface ProviderStatusPayload {
  status: {
    indicator: string;
    description: string;
  };
}
```

- **`status.indicator`**: string não vazia, aparada; reportada exatamente como o provedor envia (ex.: `none`, `minor`, `major`, `critical`, `maintenance`).
- **`status.description`**: string não vazia, aparada; texto humano do provedor.
- **Campos extras**: ignorados pelo zod.
- **Invariante**: ausência, vazio ou tipo diferente em qualquer um dos dois campos invalida o payload inteiro.

### `ProviderStatusResult`

```ts
// Sucesso: string de uma linha
type ProviderStatusSuccess = string; // "GitHub: none — All Systems Operational"
```

- **Formato**: `<Label>: <indicator> — <description normalizada>`.
- **Normalização**: `\s+` (incluindo quebras de linha) vira um único espaço; `trim` nas pontas.
- **Limite**: descrição truncada em 200 caracteres, com `…` quando exceder.
- **Invariante**: nunca contém `\n`, `\r` ou tabulações.

### `ProviderStatusFailure`

```ts
type ProviderStatusFailureReason =
  | "timeout"
  | "network"
  | "http"
  | "invalid-response";

interface ProviderStatusFailure {
  provider: Provider;
  reason: ProviderStatusFailureReason;
  attempts: number;
  detail?: string; // ex.: "HTTP 503" ou "resposta fora do schema"
}
```

- **`reason=timeout`**: nenhuma tentativa respondeu em 5s.
- **`reason=network`**: `fetch` rejeitou por erro de transporte.
- **`reason=http`**: resposta 4xx (sem retry) ou 5xx persistente após retry.
- **`reason=invalid-response`**: JSON inválido ou payload fora do schema (sem retry).
- **Invariante**: `attempts` é 1 ou 2; nunca maior que 2.

---

## 2. Registro estático de provedores

| Provider | Label | Endpoint público |
|----------|-------|------------------|
| `github` | `GitHub` | `https://www.githubstatus.com/api/v2/status.json` |
| `cloudflare` | `Cloudflare` | `https://www.cloudflarestatus.com/api/v2/status.json` |

- Sem autenticação, sem chave, sem variável de ambiente.
- O registro é a única fonte de URLs e labels; a tool nunca monta URL por concatenação de entrada do usuário.
- Um `provider` fora do registro é rejeitado pelo zod antes de qualquer IO.

---

## 3. Regras de validação

| Campo | Regra | Origem |
|-------|-------|--------|
| `provider` | enum `github \| cloudflare`; default `github`; `.describe()` obrigatório | spec FR-002, FR-003, FR-011 |
| `status.indicator` | string, `trim`, `min(1)` | spec FR-007 |
| `status.description` | string, `trim`, `min(1)` | spec FR-007 |
| descrição formatada | normalizar espaços, máximo 200 caracteres | spec FR-008, FR-014 |
| linha de saída | sem `\n`, `\r` ou tab | spec FR-008, SC-001 |
| erro final | string não vazia, uma linha | spec FR-009 |

---

## 4. Máquina de estados de uma consulta

```text
início
  │
  ▼
valida provider (zod) ── inválido ──► rejeitado na fronteira (sem IO)
  │ válido
  ▼
tentativa N (N=1)
  │
  ├─ sucesso HTTP 2xx ──► valida payload
  │                         ├─ válido ──► formata linha ──► retorna sucesso
  │                         └─ inválido ─► falha invalid-response (sem retry)
  │
  ├─ HTTP 4xx ──────────► falha http (sem retry)
  │
  ├─ HTTP 5xx ──────────► pode repetir
  │
  ├─ timeout ───────────► pode repetir
  │
  └─ erro de rede ──────► pode repetir
                            │
                            ├─ N=1 e pode repetir ──► tentativa N=2
                            └─ N=2 ─────────────────► falha final formatada
```

- **Retry**: no máximo uma repetição, totalizando 2 tentativas.
- **Timeout**: um novo `AbortSignal.timeout(5000)` por tentativa.
- **Falha final**: a tool captura o `ProviderStatusError` e devolve a linha legível; nenhuma exceção escapa.

---

## 5. Mapeamento para o código

| Tipo / regra | Arquivo |
|--------------|---------|
| `Provider`, endpoints, labels | `src/services/provider-status-service.ts` |
| `providerStatusPayloadSchema` | `src/services/provider-status-service.ts` |
| formatação pura e normalização | `src/services/provider-status-service.ts` |
| `ProviderStatusError` e códigos | `src/agents/errors.ts` |
| `providerStatusProviderSchema`, `checkProviderStatusInputSchema`, tool | `src/agents/tools.ts` |

---

## 6. Fora do modelo

- Nenhuma tabela, coluna, índice, `CHECK` ou seed.
- Nenhum estado persistido entre chamadas.
- Nenhum histórico de indicadores ou cálculo de disponibilidade.
