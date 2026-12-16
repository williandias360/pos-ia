# Quickstart: Sumarização de Histórico (Pruning)

**Feature**: `012-history-summarizer` | **Date**: 2026-12-14

Guia de validação end-to-end. Os cenários automatizados são offline e determinísticos; nenhum cenário acessa rede externa, modelo real ou `.env`.

## Prerequisites

- Node.js 24 LTS e dependências instaladas (`npm install`).
- `bash`, `curl` e `jq` para a validação manual com servidor local.
- Para testes com servidor fake: módulo `node:http` já disponível no runtime.

Referências:

- [Contrato de leitura do summary](./contracts/summary-read.md)
- [Contrato do evento summarize](./contracts/summarize-event.md)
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
- Nenhum novo arquivo em `data/` é criado pela suíte (stores usam `":memory:"` ou memória).
- Os testes novos incluem:
  - `src/tests/history-summary.test.ts`
  - `src/tests/chat-context-summary.test.ts`
  - `src/tests/summary-controller.test.ts`
  - `src/tests/summarize-event.test.ts`
  - Persistência em `src/tests/conversation-store.test.ts`
  - Novos helpers em `src/tests/helpers/conversation-store.ts` com seed de summarization

---

## 2. Sumarização sincronizada por batch de 8 (US1)

Executar os testes unitários:

```bash
node --import tsx --test src/tests/history-summary.test.ts
```

Expected:

- Resumos gerados quando pelo menos 8 mensagens novas saíram da janela de 8 (normalmente no início do turno 9, após 16 mensagens persistidas); nada antes desse limite.
- Texto condensando até aproximadamente 150 tokens em tópicos telegráficos, preservando decisões, fatos, incidentes e pendências conforme `SUMMARIZER_PROMPT`.
- Mesclagem funciona quando há resumo prévio de turno anterior.
- Resumo não é recalculado em requests subsequentes até outras 8 mensagens saírem da janela.
- Falha de sumarização (model unavailable) permite que chat continue normal — zero regressões.

---

## 3. Injeção do resumo no contexto do próximo turno (US1 + FR-007)

```bash
node --import tsx --test src/tests/chat-context-summary.test.ts
```

Expected:

- O prompt composto inclui bloco `[Resumo da conversa anterior]` antes do histórico recente.
- Mensagens ativas (≤ 8) aparecem intactas após o resumo.
- Tamanho total do prompt ≤ janela máxima de contexto do modelo.
- Sem duplicação de conteúdo entre resumo e histórico ativo.

---

## 4. Consulta de summary via endpoint HTTP (US2)

Com servidor rodando:

```bash
curl -s http://localhost:3000/conversations/<id>/summary | jq .
```

Expected (resumo ativo):

```json
{
  "text": "Usuário investigou checkout e proxy reverso...",
  "createdAt": "2026-12-14T10:22:00.000Z",
  "tokenEstimate": 147
}
```

Expected (sem resumo ainda):

```json
null
```

- Resposta ≤ 50 ms em 95% dos chamadas sob carga normal.
- Conversa inexistente retorna 200 com `null`, sem expor erro interno.

---

## 5. Observabilidade via evento `"summarize"` (US3)

Executar teste de eventos:

```bash
node --import tsx --test src/tests/summarize-event.test.ts
```

Expected:

- Exatamente um evento emitido após cada atualização válida, quando pelo menos 8 mensagens novas saíram da janela.
- Payload contém `{ type, conversationId, messageCount, tokenEstimate, createdAt }`; NUNCA texto do resumo nem raw messages.
- Zero eventos para conversas ≤ 8 mensagens ou sem novas trocas desde o último ponto.
- `messageCount` ≥ 8 em todos os eventos emitidos.

---

## 6. Concorrência e isolamento

```bash
node --import tsx --test src/tests/history-summary.test.ts
```

Expected:

- Requisições concorrentes à mesma conversa geram e emitem no máximo um evento para o mesmo lote.
- Conversas diferentes mantêm watermarks independentes.
- O watermark persiste junto ao resumo; nenhuma mensagem é removida da tabela de histórico.

---

## 7. Compatibilidade e regressão

```bash
npm test
```

Expected:

- Todos os testes passam, incluindo `http-chat.test.ts`, `chat-history.test.ts`, `learning-chat.test.ts` e os novos testes de resumo.
- `HISTORY_WINDOW` permanece consistente com a spec (8); assert antigo corrigido.
- Arena, bench, MCP, CLIs continuam intactos — nenhuma mudança neles.
- `data/` não muda (nenhuma migration em disco na suíte de testes).
- Nenhuma mensagem bruta, segredo ou PII vaza pelo summary endpoint ou evento.

## Resultados observados

Após implementação, `npm run typecheck` concluiu sem erros e `npm test` passou com **420 testes**. A suíte não acessa rede externa nem cria arquivos de dados; sumarização usa modelo fake determinístico nos testes.
