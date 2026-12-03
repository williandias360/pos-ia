# Quickstart: Camada Reflection

**Feature**: `002-reflection-layer` | **Date**: 2026-11-30

Guia de validação end-to-end. Cenários 1 e 2 são offline; 3 e 4 exigem OpenRouter.

## Prerequisites

- Node.js 24 LTS e dependências instaladas (`npm install`).
- `npm run seed` executado ao menos uma vez (`data/ops-store.json`).
- Para os cenários live: `OPENROUTER_API_KEY` e `OPENROUTER_MODEL` em `.env` ou exportados.
  Os scripts npm carregam `.env` automaticamente via `--env-file-if-exists=.env`.

---

## 1. Suíte determinística (offline)

```bash
npm run typecheck
npm test
```

Expected: `tsc --noEmit` sem erros; `node:test` com todos os testes passando, incluindo `reflection.test.ts`.

Cobertura mínima esperada em `src/tests/reflection.test.ts`:

| Cenário | Resultado |
|---------|-----------|
| Aprovação imediata | 1 `critique`, 0 regenerações, `reflection.approved = true` |
| Reprovação → aprovação | 2 `critique`, 1 regeneração, feedback no input da base |
| Reprovação contínua (`maxReflections = 2`) | 2 `critique`, `exhausted = true` |
| `maxReflections = 0` | 0 `critique`, resposta base, `attempts = 0` |
| `maxReflections = -1` ou `1.5` | `InvalidReflectionLimitError` |
| Crítico devolve JSON inválido | `CriticOutputError` |
| Trace | eventos base preservados, `critique` na ordem, último `answer` |
| Métricas | soma exata base + crítico + regenerações |
| Estratégia fake | nome `reflect:fake`, contrato inalterado |
| Plan-and-Execute | `plan`/`action`/`observation` preservados |

---

## 2. Comparar base e refletida na arena (live)

```bash
npm run arena -- "quantos alertas criticos estão disparando" \
  --strategies react,reflect:react
```

Expected:

- Duas seções: `=== react ===` e `=== reflect:react ===`.
- Mesmo objetivo nas duas.
- A seção refletida contém ao menos um `critique` no trace.
- Métricas da refletida ≥ métricas da base (inclui crítico e eventual regeneração).
- `reflect:react` termina com `answer`.

---

## 3. Plan-and-Execute refletido

```bash
npm run arena -- "priorize os alertas em disparo" \
  --strategies plan-and-execute,reflect:plan-and-execute \
  --max-iterations 4
```

Expected:

- A seção refletida preserva eventos `plan`, `action` e `observation`.
- Eventos `critique` aparecem depois do trace da execução avaliada.
- O limite de iterações da base continua valendo (`--max-iterations`).

---

## 4. Guardrails de CLI

```bash
# Nome desconhecido: falha antes de executar
npm run arena -- "x" --strategies reflect:unknown; echo "exit=$?"

# Ajuda: exit 0
npm run arena -- --help; echo "exit=$?"
```

Expected:

- Nome desconhecido → `UNKNOWN_STRATEGY`, exit `1`, lista com os quatro nomes válidos.
- `--help` → exit `0`.

---

## 5. Referências

- Contrato do decorador e do crítico: [`contracts/reflection.md`](./contracts/reflection.md)
- Delta da arena: [`contracts/arena-cli.md`](./contracts/arena-cli.md)
- Entidades e transições: [`data-model.md`](./data-model.md)
- Decisões técnicas: [`research.md`](./research.md)

---

## 6. Resultados da implementação

**Data**: 2026-12-01

| Verificação | Resultado |
|-------------|-----------|
| `npm run typecheck` | exit `0`, sem erros |
| `npm test` | **55 testes**, 55 passando, 0 falhas |
| `src/tests/reflection.test.ts` | 13 cenários (helper, erros, aprovação, regeneração, esgotamento, `maxReflections=0`, límite inválido, crítico malformado, prompt do crítico, ReAct com feedback, contrato genérico, Plan-and-Execute) |
| `src/tests/arena.test.ts` | +5 cenários (constantes, nomes refletidos, validação, execução padrão, seção com `critique`) |
| `npm run arena -- --help` | exit `0`, lista os quatro nomes |
| `--strategies reflect:bogus` | exit `1`, `UNKNOWN_STRATEGY` listando os quatro nomes |

### Execução live

```bash
npm run arena -- "quantos alertas criticos estão disparando" \
  --strategies react,reflect:react --max-iterations 6
```

- `react` → 2 chamadas de LLM, resposta com 1 alerta crítico (`alert-001`).
- `reflect:react` → 3 chamadas (2 da base + 1 do crítico), evento `critique` aprovando a resposta e `answer` final.

```bash
npm run arena -- "priorize os alertas em disparo" \
  --strategies reflect:plan-and-execute --max-iterations 2
```

- 8 chamadas de LLM (planner, executor, replanner e crítico).
- Trace preserva `plan`, `action`, `observation`, `critique` e termina em `answer`.
- O crítico aprovou a resposta priorizada.
