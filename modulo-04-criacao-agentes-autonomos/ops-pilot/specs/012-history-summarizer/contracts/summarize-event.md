# Contract: Evento `"summarize"` — US3 (observabilidade)

**Feature**: `012-history-summarizer` | **Date**: 2026-12-14

Contrato de emissão do evento de sumarização, consumido por pipelines externos e logs estruturados. Não altera nenhum endpoint existente; é um canal de observabilidade adicional.

## Formato do payload

```ts
export interface SummarizeEvent {
  type: "summarize";
  conversationId: string;
  messageCount: number;
  tokenEstimate: number;
  createdAt: string;
}
```

| Campo | Tipo | Obrigatório | Regra | Origem |
|-------|------|-------------|-------|--------|
| `type` | literal `"summarize"` | sim | Sempre o mesmo valor para todos os eventos desse tipo | FR-008 |
| `conversationId` | string | sim | UUID da conversa resumida; não nulo nem vazio | FR-008 |
| `messageCount` | inteiro | sim | ≥ 8; número de mensagens condensadas neste batch | FR-002, FR-008 |
| `tokenEstimate` | inteiro | sim | ≥ 0; tamanho estimado do resumo resultante em tokens (`ceil(chars/4)`) | FR-008 |
| `createdAt` | string | sim | ISO 8601 UTC gerado no momento da escrita (`new Date().toISOString()`) | FR-008 |

## Canais de emissão

O evento é escrito nos seguintes canais **simultaneamente**:

| Canal | Formato | Quando disponível |
|-------|---------|-------------------|
| stdout JSON line | `{ ...SummarizeEvent }\n` (uma linha) | Após persistência bem-sucedida |
| In-memory callback | Função injetada via opção do serviço | Apenas durante testes (`emitSummarize(event, onEmit)`) |

O callback é opcional; a emissão em stdout acontece após uma persistência bem-sucedida. Falha ao transportar o evento não desfaz o resumo já persistido nem falha a resposta de chat.

## Gatilho de emissão

Um evento é emitido **exatamente uma vez** por cada batch válido de sumarização:

- Trigger: após persistir o novo resumo (`INSERT OR REPLACE` em `conversation_summaries`).
- Nunca emitido quando:
  - A conversa tem ≤ HISTORY_WINDOW mensagens (nenhum batch saiu).
  - Já existe um resumo e nenhuma nova mensagem foi adicionada desde o último ponto de summarization.
  - O modelo de sumarização falhou (catch silencioso).
- Zero eventos emitidos por requisições subsequentes à mesma conversa sem novas trocas de mensagem.

Exemplo SC-003 validado: conversar com ≤ 8 mensagens por request → contador de eventos = 0.

## Privacidade e conteúdo

- O payload contém **apenas** dados de metadados estruturados.
- NUNCA inclui texto do resumo (`text`), conteúdo de mensagens bruto, nomes de usuários, ferramentas executadas ou quaisquer segredos.
- Para inspecionar o texto do resumo, use o endpoint `GET /conversations/:id/summary` descrito em `contracts/summary-read.md`.

## Consumo externo

Consumidores esperam:

```json
{
  "type": "summarize",
  "conversationId": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "messageCount": 8,
  "tokenEstimate": 147,
  "createdAt": "2026-12-14T10:22:00.000Z"
}
```

- Cada linha é JSON independente (JSON Lines format).
- Ordem cronológica garantida pelo timestamp; consumidores devem usar `createdAt` para ordenar se necessário.
- Eventos são imutáveis; regeneração cria um novo registro com carimbo mais recente.
