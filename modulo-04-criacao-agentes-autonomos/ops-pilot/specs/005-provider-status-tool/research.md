# Phase 0 Research: Status de Provedores Externos

**Feature**: `005-provider-status-tool` | **Date**: 2026-12-03

Todas as decisões abaixo resolvem os pontos em aberto do `Technical Context`. Não restam `NEEDS CLARIFICATION`.

---

## D-001 — Cliente HTTP nativo

**Decision**: Usar `fetch` global do Node 24 e `AbortSignal.timeout(5000)` por tentativa, sem adicionar `axios`, `undici` como dependência direta ou qualquer biblioteca de status page.

**Rationale**: `fetch` e `AbortSignal.timeout` já existem no runtime alvo e cobrem timeout e cancelamento sem dependência nova. Isso mantém o `package.json` enxuto e alinhado à stack obrigatória.

**Alternatives considered**:
- `axios`: adiciona dependência e um segundo modelo de erro/cancelamento.
- `undici` explícito: desnecessário, pois o `fetch` global já é a implementação do Node.
- SDK da statuspage: inexistente/desnecessário para dois endpoints públicos.

---

## D-002 — IO na camada de serviço, não na tool

**Decision**: Criar `src/services/provider-status-service.ts` com a chamada HTTP, retry, validação e formatação. `src/agents/tools.ts` apenas valida `provider`, delega ao serviço e devolve a linha resultante.

**Rationale**: O princípio 1 da constitution exige camadas explícitas e domínio sem IO. Manter a tool fina preserva o padrão MVC e facilita testar o comportamento de rede isoladamente.

**Alternatives considered**:
- Implementar tudo dentro de `tools.ts`: mistura IO com a borda do agente e dificulta testes sem tocar em LangChain.
- Um "model" de provider: não há persistência nem entidade de domínio rica; um serviço é a camada mínima adequada.

---

## D-003 — `fetch` injetável via tipo estrutural

**Decision**: Definir um tipo mínimo `FetchLike` compatível com o `fetch` global:

```ts
interface HttpStatusResponse {
  status: number;
  ok: boolean;
  json(): Promise<unknown>;
}
type FetchLike = (url: string, init: { signal: AbortSignal }) => Promise<HttpStatusResponse>;
```

`ProviderStatusDeps.fetchImpl` defaults para `globalThis.fetch`. `createAgentTools(opsStore, options)` aceita `providerStatusFetch?: FetchLike` para testes da tool.

**Rationale**: O tipo estrutural aceita o `fetch` real e permite fakes triviais, sem `mock` de módulo nem rede. Mantém as chamadas existentes `createAgentTools(store)` funcionando.

**Alternatives considered**:
- Tipar como `typeof fetch`: funciona, mas obriga o fake a construir um `Response` completo e dificulta simular timeout/erro.
- Injetar via variável de módulo: esconde dependência e quebra isolamento entre testes.

---

## D-004 — Política de timeout e retry

**Decision**: Cada tentativa recebe um novo `AbortSignal.timeout(5000)`. Máximo de 2 tentativas (original + 1 retry). Retry apenas para falha de rede, timeout (`AbortError`/`TimeoutError`) e HTTP 5xx. HTTP 4xx e payload inválido falham imediatamente, sem retry.

**Rationale**: Cumpre FR-005/FR-006 e limita o pior caso a ~10s. Não repetir 4xx evita insistir em erro de contrato; não repetir payload inválido evita mascarar mudança de formato.

**Alternatives considered**:
- Backoff exponencial: desnecessário para uma única repetição.
- Retry em 4xx: não melhora o resultado e aumenta latência.
- Timeout total de 5s: reduziria a segunda tentativa; a spec fixa 5s por tentativa.

---

## D-005 — Validação da resposta com zod

**Decision**: Validar o corpo JSON com:

```ts
const providerStatusPayloadSchema = z.object({
  status: z.object({
    indicator: z.string().trim().min(1),
    description: z.string().trim().min(1),
  }),
});
```

Campos extras são descartados pelo comportamento padrão do zod.

**Rationale**: Garante FR-007 e transforma JSON ausente/inválido/campos vazios em falha controlada, sem propagar formato inesperado para o modelo.

**Alternatives considered**:
- Checagem manual de `typeof`: mais código e fácil de esquecer um campo.
- Aceitar qualquer JSON: violaria FR-007 e produziria saídas vazias.

---

## D-006 — Formato compacto de sucesso

**Decision**: Produzir uma única linha no formato `GitHub: none — All Systems Operational`. Normalizar espaços/quebras de linha da descrição para um único espaço e limitar a descrição a 200 caracteres com reticências. Manter o indicador exatamente como o provedor envia.

**Rationale**: Atende FR-008/FR-014 e SC-001 sem traduzir nem reinterpretar o estado. O limite evita que descrições longas inflem o contexto.

**Alternatives considered**:
- Devolver JSON estruturado: mais tokens e menos direto para o modelo.
- Traduzir indicadores para português: introduz perda de fidelidade e mapeamentos ambíguos.
- Sem limite de tamanho: contraria o requisito de retorno compacto.

---

## D-007 — Falha é observação, não exceção

**Decision**: O serviço lança `ProviderStatusError` (subclasse de `DomainError`) com código por motivo. A tool `check_provider_status` captura qualquer erro e retorna uma string de uma linha, por exemplo `Não foi possível consultar o status do GitHub: tempo esgotado (5s) após 2 tentativas.` Nenhuma exceção escapa da tool.

**Rationale**: Cumpre FR-009 e o princípio 3 da constitution (falhas previsíveis viram classes de erro traduzidas na borda), ao mesmo tempo em que o modelo recebe uma observação utilizável.

**Alternatives considered**:
- Retornar `{ok:false,...}` JSON: contraria o pedido explícito de string legível e uma linha.
- Engolir o erro sem classe: perde código estável e testabilidade.
- Deixar a exceção propagar: interromperia o agente no pior momento.

---

## D-008 — Schema da ferramenta

**Decision**: `providerStatusProviderSchema = z.enum(["github", "cloudflare"])`; `checkProviderStatusInputSchema` com `provider` default `"github"` e `.describe()` explicando que é o provedor externo consultado e os valores aceitos.

**Rationale**: Cumpre FR-002/FR-003/FR-011 e o padrão de validação de fronteira com zod. O default `github` segue a spec.

**Alternatives considered**:
- Enum sem default: obrigaria o modelo a escolher sempre e quebraria FR-003.
- String livre: permitiria provedores não suportados e chamadas inválidas.

---

## D-009 — Descrição da ferramenta e teste de descrições

**Decision**: Descrever a tool com finalidade, quando usar (suspeita de problema externo, "é o nosso ou do provedor?", dependência fora do ar), quando não usar (alertas/incidentes internos) e formato de saída (uma linha; falha vira observação). Ajustar `tool-descriptions.test.ts`: o teste genérico de `{ok:true}`/`ok:false` passa a excluir `check_provider_status`, que ganha asserção própria sobre retorno em linha única e ausência de `{ok}`.

**Rationale**: O teste atual assume que toda tool retorna JSON `{ok,...}`. A nova tool tem contrato deliberadamente diferente (string compacta), então o teste precisa refletir o contrato real em vez de forçar JSON.

**Alternatives considered**:
- Fazer a tool retornar `{ok:true,status:"..."}`: violaria o requisito de retorno compacto em uma linha.
- Remover o teste genérico: perderia a garantia das seis regras para as demais tools.

---

## D-010 — Sem cache, sem persistência

**Decision**: Cada chamada faz uma nova consulta; não há cache, histórico, tabela SQLite nem escrita em disco.

**Rationale**: A spec trata o status como leitura pontual do estado atual. Persistir status externo adicionaria schema e invalidação sem requisito.

**Alternatives considered**:
- Cache curto em memória: poderia devolver estado velho justamente durante um incidente.
- Histórico em SQLite: fora do escopo e exigiria migração.

---

## D-011 — Registro de provedores

**Decision**: Constante `PROVIDER_STATUS_ENDPOINTS` mapeando `github` e `cloudflare` para as URLs públicas, e `PROVIDER_LABELS` para exibição (`GitHub`, `Cloudflare`). O tipo `Provider` deriva do registro.

**Rationale**: Centraliza a configuração, evita strings duplicadas e deixa a adição de um provedor futuro como uma mudança local.

**Alternatives considered**:
- URLs inline na tool: espalha configuração e dificulta teste.
- Configuração por ambiente: desnecessária para endpoints públicos fixos.

---

## D-012 — Testes sem rede

**Decision**: Testes do serviço usam um `fetch` falso programável para simular sucesso, timeout, erro de rede, 5xx, 4xx, JSON inválido e payload fora do schema. Testes da tool injetam o mesmo fake via `createAgentTools`. Nenhum teste depende de GitHub/Cloudflare estarem no ar.

**Rationale**: Cumpre FR-012 e SC-005, mantendo a suíte determinística e rápida.

**Alternatives considered**:
- `nock`/interceptação de HTTP: dependência extra e ainda acoplada ao runtime.
- Chamadas reais em teste: não determinísticas e sujeitas a rate limit.

---

## D-013 — Timeout simulado nos testes

**Decision**: Simular timeout fazendo o fake rejeitar com um erro nomeado `TimeoutError`/`AbortError` (ou `DOMException`), sem esperar 5 segundos reais. O teste também verifica que um `AbortSignal` foi passado ao fetch.

**Rationale**: Valida o caminho de timeout sem tornar a suíte lenta.

**Alternatives considered**:
- `timeoutMs` muito baixo com fetch real: ainda depende de rede e é instável.
- `fake timers`: `node:test` não oferece fake timers nativos equivalentes sem dependência.

---

## D-014 — Sem alteração nas demais tools

**Decision**: A nova tool é adicionada ao array retornado por `createAgentTools`, sem mudar assinaturas, schemas ou comportamento das tools de alertas, incidentes e runbooks.

**Rationale**: Mantém o escopo pequeno e reversível (princípio 7) e evita regressão nas histórias já entregues.

**Alternatives considered**:
- Refatorar o formato de retorno de todas as tools para linhas compactas: fora do escopo e quebraria testes/contratos existentes.
