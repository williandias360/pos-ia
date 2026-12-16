# Contrato: Variáveis de Ambiente `CONTEXT_BUDGET_*`

**Feature**: `013-context-section-budget` | **Date**: 2026-12-15

Configuração operacional dos tetos de contexto. Lida em tempo de turno por `parseContextBudget`; nunca persistida.

| Variável | Seção | Padrão | Unidade | Descrição |
|----------|-------|--------|---------|-----------|
| `CONTEXT_BUDGET_SUMMARY` | Resumo | `200` | tokens estimados | Teto do texto do resumo; excedente removido do final |
| `CONTEXT_BUDGET_WINDOW` | Janela de mensagens | `1200` | tokens estimados | Teto do histórico recente; mensagens mais antigas descartadas por inteiro |
| `CONTEXT_BUDGET_MEMORIES` | Memórias | `300` | tokens estimados | Teto dos fatos recuperados; menor score descartado primeiro |

## Regras de parsing

- Valor válido: string composta somente por dígitos (`/^\d+$/`), representando inteiro ≥ 0 dentro do intervalo seguro (`Number.isSafeInteger`).
- `0` é válido: a seção correspondente é omitida do prompt.
- Valor ausente, vazio, com espaços, sinal, casas decimais, texto ou acima do intervalo seguro → usa o padrão daquela seção.
- Configuração inválida nunca falha o turno nem afeta outras seções.
- `system` e pedido atual não têm variável de teto: são sempre intocados.

## Exemplo

```bash
CONTEXT_BUDGET_SUMMARY=40 \
CONTEXT_BUDGET_WINDOW=60 \
CONTEXT_BUDGET_MEMORIES=20 \
npm run dev
```

Efeito: prompt montado com resumo ≤ 40 tokens, janela ≤ 60 tokens (mais antigas cortadas) e memórias ≤ 20 tokens (menor score cortado), mantendo `system` e pedido atual completos.
