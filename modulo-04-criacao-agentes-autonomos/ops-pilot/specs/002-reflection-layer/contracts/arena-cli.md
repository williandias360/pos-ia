# Contract Delta: Arena CLI — nomes refletidos

**Feature**: `002-reflection-layer` | **Type**: CLI delta sobre `specs/001-reasoning-strategies/contracts/arena-cli.md`

Este documento apenas registra o que muda na arena. Todo o restante do contrato original continua válido.

## Usage

```bash
npm run arena -- "<objetivo>" --strategies reflect:react,reflect:plan-and-execute
```

## Strategy names

| Nome | Disponível | Padrão (sem `--strategies`) |
|------|-----------|------------------------------|
| `react` | sim | sim |
| `plan-and-execute` | sim | sim |
| `reflect:react` | sim | não |
| `reflect:plan-and-execute` | sim | não |

### Regras

1. Sem `--strategies`, a arena executa apenas `react` e `plan-and-execute`.
2. `--strategies` aceita qualquer subconjunto dos quatro nomes.
3. A lista é deduplicada preservando a ordem informada.
4. **Todos** os nomes são validados antes de construir o modelo e antes de executar qualquer estratégia.
5. Nome desconhecido → `UnknownStrategyError`, exit `1`, mensagem listando os quatro nomes válidos.
6. Objetivo e `--max-iterations` são idênticos para todas as estratégias selecionadas.

## Output

Cada estratégia produz uma seção no formato já existente:

```text
=== reflect:react ===
Resposta:
<answer>

Trace:
1. thought: ...
2. action: list_alerts({...})
3. observation [list_alerts]: ...
4. critique: <feedback>
5. answer: <answer>

Métricas:
- chamadas de LLM: <base + crítico + regenerações>
- latência: <soma> ms
```

### Garantias

- Seções na ordem de `--strategies` (ou ordem padrão).
- Eventos `critique` visíveis via `formatTrace`.
- Métricas já somadas; nenhum campo novo na saída.
- Nenhum segredo é impresso.
- `.env` é carregado pelo script npm (`--env-file-if-exists=.env`), não pela CLI.

## Exit codes

| Code | Meaning |
|------|---------|
| `0` | Todas as estratégias executaram |
| `1` | Configuração de modelo, nome desconhecido, limite inválido ou erro de domínio |
| `2` | Argumento de CLI malformado |

## Example

```bash
npm run arena -- "quantos alertas criticos estão disparando" \
  --strategies react,reflect:react
```

Espera-se duas seções com o mesmo objetivo; a seção `reflect:react` mostra ao menos um `critique` e métricas maiores ou iguais às da base.
