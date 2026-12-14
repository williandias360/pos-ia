# Contract: Prompt Composition and History Metric

**Feature**: `007-persistent-conversation` | **Type**: Pure function + metrics contract

## Purpose

Definir como as últimas mensagens da conversa entram no prompt e como `historyMessages` é contabilizado, sem acoplar as estratégias à persistência.

## Constants

```ts
// Definida em src/store/conversation-store.ts
export const HISTORY_WINDOW = 12;
```

O default de `lastMessages` e o limite superior de `historyMessages` derivam dessa constante. `composeHistory` não precisa dela: recebe o array já limitado.

## `composeHistory`

```ts
export function composeHistory(
  messages: ReadonlyArray<{ role: "user" | "assistant"; content: string }>,
  objective: string,
): string;
```

### Behavior

| Entrada | Saída |
|---------|-------|
| `messages = []` | exatamente `objective` |
| `messages = [user: "a", assistant: "b"]` | bloco de histórico + `objective` |
| mensagens já em ordem cronológica | preserva a ordem recebida |
| `objective` vazio | permitido pela função; a fronteira HTTP já rejeita mensagem vazia |

### Format

```text
[Histórico recente da conversa]
Usuário: a
Assistente: b

[Pedido atual]
<objective>
```

- Papel `user` → rótulo `Usuário:`.
- Papel `assistant` → rótulo `Assistente:`.
- Linhas em branco separam o bloco de histórico do pedido atual.
- Nenhum conteúdo é escapado, resumido ou truncado pela função; o limite de 12 é aplicado antes, pelo store.
- A função não acessa banco, relógio, ambiente ou modelo.

### Purity

- Não muta o array nem as mensagens.
- Não muta `objective`.
- Mesma entrada produz sempre a mesma saída.
- Sem histórico, devolve a mesma string de `objective` (identidade, não uma cópia alterada).

## Ordering

1. `chat-service` carrega `lastMessages(conversationId)` (default 12).
2. O store devolve em ordem cronológica crescente.
3. `composeHistory` preserva essa ordem.
4. `applyReflectionFeedback` pode anexar feedback **depois** do objetivo composto, na reexecução da reflexão.

## `historyMessages`

```ts
// Em src/services/chat-service.ts
export interface ChatMetrics extends RunMetrics {
  llmCalls: number;
  latencyMs: number;
  historyMessages: number;
}
```

### Rules

- `RunMetrics` e as estratégias continuam com apenas `llmCalls` e `latencyMs`; `ChatMetrics` adiciona o campo na borda de chat.
- `chat-service` define o valor final como `history.length`, onde `history` é o array retornado por `lastMessages`, e devolve `{ ...result.metrics, historyMessages }`.
- Valores possíveis: `0..12`.
- A mensagem atual do usuário não está em `history`, pois é gravada somente após a execução.
- A resposta do assistente também não entra na contagem do turno.
- Com `reflect: true`, o valor é definido uma única vez e não é somado por tentativa.
- `sumMetrics`, usado pela reflexão, permanece inalterado e opera apenas sobre `llmCalls`/`latencyMs`.

### Examples

| Cenário | `historyMessages` |
|---------|-------------------|
| primeiro turno de conversa nova | `0` |
| segundo turno | `2` |
| conversa com 5 turnos anteriores | `10` |
| conversa com 7 turnos anteriores (14 mensagens) | `12` |
| conversa existente vazia | `0` |
| reflexão ativada após 4 mensagens | `4` |

## Integration Points

| Camada | Responsabilidade |
|--------|------------------|
| `SqliteConversationStore.lastMessages` | aplica janela e ordem cronológica |
| `composeHistory` | formata bloco de histórico + objetivo |
| `chat-service` | carrega histórico, chama composição, executa estratégia, define `historyMessages`, grava turno |
| `withReflection` | reexecuta a estratégia com o objetivo já composto; não altera a contagem |
| `chat-controller` | devolve `historyMessages` dentro de `metrics` |

## Non-goals

- Sumarização de histórico.
- Truncamento por tokens ou caracteres.
- Histórico de mensagens de sistema/ferramentas.
- Configuração da janela por requisição.
