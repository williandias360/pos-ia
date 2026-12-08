# Contract: `check_provider_status`

**Feature**: `005-provider-status-tool` | **Date**: 2026-12-03

Contrato da ferramenta exposta ao modelo e do serviço interno que a sustenta.

---

## 1. Serviço interno

**Arquivo**: `src/services/provider-status-service.ts`

### 1.1 Tipos exportados

```ts
export type Provider = "github" | "cloudflare";

export interface HttpStatusResponse {
  status: number;
  ok: boolean;
  json(): Promise<unknown>;
}

export type FetchLike = (
  url: string,
  init: { signal: AbortSignal },
) => Promise<HttpStatusResponse>;

export interface ProviderStatusDeps {
  fetchImpl?: FetchLike;   // default: globalThis.fetch
  timeoutMs?: number;      // default: 5000
  maxAttempts?: number;    // default: 2 (1 tentativa + 1 retry)
}

export const PROVIDER_STATUS_ENDPOINTS: Record<Provider, string>;
export const PROVIDER_LABELS: Record<Provider, string>;
export const providerStatusPayloadSchema: z.ZodType<ProviderStatusPayload>;

export function formatProviderStatus(
  provider: Provider,
  payload: ProviderStatusPayload,
): string;

export async function fetchProviderStatus(
  provider: Provider,
  deps?: ProviderStatusDeps,
): Promise<string>;
```

### 1.2 Comportamento

| Situação | Tentativas | Resultado |
|----------|------------|-----------|
| HTTP 2xx + payload válido | 1 | string de uma linha: `<Label>: <indicator> — <description>` |
| HTTP 2xx + payload inválido | 1 | lança `ProviderStatusError` (`PROVIDER_STATUS_INVALID_RESPONSE`) |
| JSON inválido | 1 | lança `ProviderStatusError` (`PROVIDER_STATUS_INVALID_RESPONSE`) |
| HTTP 4xx | 1 | lança `ProviderStatusError` (`PROVIDER_STATUS_HTTP`) |
| HTTP 5xx na 1ª tentativa | 2 | se a 2ª for 2xx válida, sucesso; senão `PROVIDER_STATUS_HTTP` |
| Erro de rede na 1ª tentativa | 2 | se a 2ª for 2xx válida, sucesso; senão `PROVIDER_STATUS_NETWORK` |
| Timeout na 1ª tentativa | 2 | se a 2ª for 2xx válida, sucesso; senão `PROVIDER_STATUS_TIMEOUT` |

- Cada tentativa usa um novo `AbortSignal.timeout(timeoutMs)`.
- `fetchProviderStatus` **lança** `ProviderStatusError` em falha final; a tool traduz para string.
- URLs vêm exclusivamente de `PROVIDER_STATUS_ENDPOINTS`; `provider` não é interpolado em URL.

### 1.3 Formatação de sucesso

```text
GitHub: none — All Systems Operational
Cloudflare: minor — Partially Degraded Service
```

Regras:
- label do provedor + `": "` + indicador bruto + `" — "` + descrição;
- descrição com `\s+` normalizado para um espaço e `trim`;
- descrição truncada em 200 caracteres, com `…`;
- resultado sem `\n`, `\r` ou tab.

---

## 2. Ferramenta do agente

**Arquivo**: `src/agents/tools.ts`

### 2.1 Nome

`check_provider_status`

### 2.2 Fábrica

```ts
export interface CreateAgentToolsOptions {
  providerStatusFetch?: FetchLike;
  providerStatusTimeoutMs?: number;
}

export function createAgentTools(
  opsStore: OpsStore,
  options?: CreateAgentToolsOptions,
): StructuredToolInterface[];
```

- `createAgentTools(store)` continua válido; sem opções, usa `fetch` global e 5000ms.
- `providerStatusFetch` permite testes sem rede.

### 2.3 Schema de entrada

```ts
export const providerStatusProviderSchema = z.enum(["github", "cloudflare"]);

export const checkProviderStatusInputSchema = z.object({
  provider: providerStatusProviderSchema
    .default("github")
    .describe(
      "Provedor externo a consultar: github (GitHub) ou cloudflare (Cloudflare). Default: github.",
    ),
});
```

- `provider` inválido é rejeitado pelo zod antes de qualquer chamada.
- Ausente usa `github`.

### 2.4 Saída

**Sucesso** — string de uma linha:

```text
GitHub: none — All Systems Operational
```

**Falha** — string de uma linha, sem exceção:

```text
Não foi possível consultar o status do GitHub: tempo esgotado (5s) após 2 tentativas.
Não foi possível consultar o status do Cloudflare: HTTP 503 após 2 tentativas.
Não foi possível consultar o status do GitHub: HTTP 404.
Não foi possível consultar o status do GitHub: resposta inválida.
```

- A tool nunca lança exceção para fora.
- A saída não é JSON `{ok:true}`; é texto compacto por decisão de contrato.
- Erros não expõem stack trace, URL interna ou corpo bruto da resposta.

### 2.5 Descrição (seis regras)

A descrição da tool MUST declarar:

1. **Finalidade**: consultar o status atual de um provedor externo.
2. **Quando usar**: suspeita de problema externo, dependência fora do ar, para responder "é o nosso ou do provedor?".
3. **Quando não usar**: para listar alertas (`list_alerts`), listar incidentes (`list_incidents`), abrir (`open_incident`) ou resolver (`resolve_incident`) incidentes internos.
4. **Campos**: `provider` com enum `github | cloudflare`, default `github`, e significado descrito.
5. **Limites**: timeout de 5s por tentativa, no máximo uma nova tentativa em falha de rede/timeout/5xx; 4xx e resposta inválida não são repetidos.
6. **Retorno/erros**: uma linha compacta com indicador e descrição; falhas retornam linha de erro legível e nunca exceção.

### 2.6 Exemplos de invocação

```json
{ "provider": "github" }
```

```json
{ "provider": "cloudflare" }
```

```json
{}
```

→ trata como `github`.

### 2.7 Erros esperados

| Código | Quando | Observação devolvida |
|--------|--------|----------------------|
| `PROVIDER_STATUS_TIMEOUT` | 5s esgotado nas duas tentativas | `... tempo esgotado (5s) após 2 tentativas.` |
| `PROVIDER_STATUS_NETWORK` | erro de transporte nas duas tentativas | `... falha de rede após 2 tentativas.` |
| `PROVIDER_STATUS_HTTP` | 4xx ou 5xx persistente | `... HTTP <status>.` |
| `PROVIDER_STATUS_INVALID_RESPONSE` | JSON inválido ou payload fora do schema | `... resposta inválida.` |
