# Quickstart: Resiliência de Modelo com Fallback

**Feature**: `015-model-fallback-resilience` | **Date**: 2026-12-16

Guia de validação da feature. Todos os cenários principais são offline e não dependem de `.env`, rede ou banco. Consulte [data-model.md](./data-model.md) e os contratos em [contracts/](./contracts/) para os detalhes de tipos e payloads.

## Pré-requisitos

- Node.js 24 LTS
- Dependências instaladas (`npm install`)
- Nenhuma variável de ambiente real é necessária para os testes; os cenários usam objetos de ambiente e modelos fake

## Comandos de validação

```bash
npm run typecheck
npm test
```

Testes focados:

```bash
node --import tsx --test src/tests/model.test.ts
node --import tsx --test src/tests/model-resilience.test.ts
node --import tsx --test src/tests/production-graph.test.ts
node --import tsx --test src/tests/http-chat-router.test.ts
node --import tsx --test src/tests/chat-errors.test.ts
```

## Cenário 1 — Primário falha e sucede no retry

1. Configure um modelo fake primário que falha na primeira chamada e responde na segunda.
2. Execute um turno de teste.
3. Verifique:
   - resposta `200` com `answer`;
   - nenhum evento `fallback` no trace;
   - `metrics.modelUsed` igual ao nome do modelo primário;
   - nenhuma chamada ao modelo reserva.

**Resultado esperado**: o retry do primário resolve a falha transitória sem degradar o turno.

## Cenário 2 — Primário falha após retry e reserva responde

1. Configure primário sempre falhando e reserva respondendo com sucesso.
2. Execute um turno de teste.
3. Verifique:
   - resposta `200` com a resposta do reserva;
   - exatamente um evento `fallback` com `from`, `to` e `node` preenchidos;
   - `metrics.modelUsed` igual ao modelo reserva;
   - exatamente um `route` e um `answer` final no trace.

**Resultado esperado**: o reserva mantém o atendimento e a degradação fica auditável.

## Cenário 3 — Fallback no roteador e na estratégia

1. Execute um turno com o roteador usando o reserva.
2. Verifique o evento `fallback` com `node: "roteador"`.
3. Execute um turno em que a estratégia escolhida usa o reserva.
4. Verifique o evento `fallback` com o nó da estratégia (`react`, `planExecute` ou `reflect`).

**Resultado esperado**: o nó do evento identifica corretamente onde a troca de modelo ocorreu.

## Cenário 4 — Sem reserva configurado

1. Crie o modelo apenas com `OPENROUTER_API_KEY` e `OPENROUTER_MODEL`.
2. Simule falha do primário em todas as tentativas.
3. Verifique:
   - erro de domínio `ModelUnavailableError` (`MODEL_UNAVAILABLE`);
   - `POST /chat` responde `503` com apenas `{ code, message }`;
   - nenhuma mensagem é persistida na conversa.

**Resultado esperado**: ausência de reserva não quebra a criação do modelo e a falha total é reportada como `503`.

## Cenário 5 — Configuração de fallback opcional

1. Crie o modelo com `OPENROUTER_MODEL_FALLBACK` preenchido e verifique que o wrapper tem um reserva distinto.
2. Repita com a variável ausente, vazia e igual ao primário.
3. Verifique que os três casos não criam reserva distinto e que o primário continua operando com retry.
4. Repita sem `OPENROUTER_API_KEY` ou sem `OPENROUTER_MODEL` e verifique `ModelConfigError`.

**Resultado esperado**: a variável nova é opcional e as obrigatórias continuam validadas.

## Cenário 6 — Precedência de erros e timeout

1. Envie requisições com corpo inválido, conversa inexistente e estratégia desconhecida.
2. Verifique `400`, `404` e `422` antes de qualquer chamada de modelo.
3. Simule um turno que excede o timeout total.
4. Verifique `504 CHAT_TIMEOUT`, não `503`.

**Resultado esperado**: a resiliência de modelo não altera os erros existentes nem a precedência do timeout.

## Critérios de aceite verificáveis

- `npm run typecheck` sem erros.
- `npm test` com toda a suíte verde.
- Nenhum teste acessa `.env`, rede ou banco.
- `metrics.modelUsed` presente em todo `200` do `/chat`.
- Eventos `fallback` sempre com `from`, `to` e `node`.
- `503 MODEL_UNAVAILABLE` apenas quando nenhum modelo consegue responder.
