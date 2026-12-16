# Quickstart: Orçamento de Contexto por Seção (ContextBuilder)

**Feature**: `013-context-section-budget` | **Date**: 2026-12-15

Guia de validação end-to-end. Todos os cenários automatizados são offline e determinísticos; nenhum acessa rede externa, modelo real ou `.env`.

## Prerequisites

- Node.js 24 LTS e dependências instaladas (`npm install`).
- Nenhum serviço externo, banco persistente ou chave de API é necessário para os testes.

Referências:

- [Contrato interno do builder](./contracts/context-builder.md)
- [Contrato das variáveis de ambiente](./contracts/context-budget-env.md)
- [Modelo de dados](./data-model.md)

---

## 1. Gates estáticos e suíte

```bash
npm run typecheck
npm test
```

Expected:

- `tsc --noEmit` sem erros.
- `node:test` passa integralmente, incluindo os testes existentes de histórico, métricas e sumarização.
- Testes novos presentes:
  - `src/tests/context-builder.test.ts`
  - `src/tests/chat-context-budget.test.ts`

---

## 2. Tetos baixos cortam na ordem certa (US2)

```bash
node --import tsx --test src/tests/context-builder.test.ts
```

Expected:

- Janela com mensagens `m1..m6` e teto baixo retém apenas as mais recentes, em ordem cronológica (`m5`, `m6` ou subconjunto), descartando `m1` primeiro e nunca dividindo uma mensagem.
- Memórias com scores `[0.9, 0.8, 0.7]` e teto baixo descartam primeiro a de score `0.7`; empate descarta o item que aparece depois na ordem recebida.
- Resumo maior que o teto é truncado preservando o início e com `estimateTokens <= teto`.
- Teto `0` omite a seção; lista vazia omite o bloco.
- Entradas congeladas (`Object.freeze`) não são mutadas e builds repetidos são idênticos.

---

## 3. System e pedido atual intocados (US1)

Expected nos testes do builder e de integração:

- `prompt` contém o pedido atual completo byte a byte, mesmo maior que qualquer teto.
- `strategy.systemPrompt` permanece completo no breakdown e não é alterado.
- Ordem canônica: resumo, histórico, memórias, pedido atual.

---

## 4. Configuração via ambiente (US3)

```bash
node --import tsx --test src/tests/context-builder.test.ts
```

Expected:

- Sem variáveis: `{ summary: 200, window: 1200, memories: 300 }`.
- `CONTEXT_BUDGET_SUMMARY=40`, `CONTEXT_BUDGET_WINDOW=60`, `CONTEXT_BUDGET_MEMORIES=20`: valores aplicados.
- Valores `-1`, `abc`, `1.5`, `""` ou ausentes caem no padrão da seção sem lançar.

---

## 5. Aplicação a todas as estratégias (US1)

```bash
node --import tsx --test src/tests/chat-context-budget.test.ts
```

Expected:

- `react`, `plan-and-execute`, `reflect:react` e `reflect:plan-and-execute` recebem o mesmo `objective` orçado para as mesmas entradas.
- Reflexão reutiliza o prompt orçado nas tentativas seguintes.
- `metrics.contextBreakdown` reflete somente resumo/janela/memórias retidos (`history` agregando resumo + janela, conforme contrato), `total` é a soma exata, e `historyMessages` permanece o total carregado do store.
- Com budgets padrão e entradas pequenas, o prompt é idêntico ao formato anterior (sem regressão nos testes existentes).
