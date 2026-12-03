# Contract: Arena CLI

**Feature**: `001-reasoning-strategies`
**Type**: Command-line interface

## Purpose

Run one or more reasoning strategies over the same objective and print each strategy's answer, trace and metrics.

## Usage

```bash
npm run arena -- [objective] [options]
```

The `--` separator is required when invoking through npm so flags reach the script.

## Arguments and Options

| Argument/Option | Type | Default | Rules |
|-----------------|------|---------|-------|
| `objective` (positional) | string | `Priorize os alertas em disparo, abra incidentes para os críticos e resolva os que já foram tratados.` | Non-empty when provided; max 2.000 chars |
| `--strategies <names>` | comma-separated string | all registered | Names must be `react` and/or `plan-and-execute`; duplicates are de-duplicated |
| `--max-iterations <n>` | integer | `8` | `1..32`; Plan-and-Execute additionally caps at 8 steps |
| `--help` | flag | — | Prints usage and exits 0 |

## Validation and Failure Behavior

1. Parse arguments with `node:util parseArgs`; unknown flags are rejected.
2. Validate the objective, strategy names and iteration limit with zod **before** creating a model or running any strategy.
3. If any strategy name is unknown, list the valid names and exit without partial execution.
4. If `--max-iterations` is zero, negative, non-integer or greater than 32, exit without partial execution.
5. Missing `OPENROUTER_API_KEY`/`OPENROUTER_MODEL` fails before the first strategy starts.

## Output Format

The arena prints one section per strategy, in the order requested (or registry order when omitted):

```text
=== react ===
Resposta:
<answer>

Trace:
1. thought: ...
2. action: list_alerts({"status":"firing"})
3. observation: ...
4. answer: ...

Métricas:
- chamadas de LLM: 3
- latência: 1240 ms
```

Rules:

- Strategy sections are separated by a blank line.
- Trace formatting is produced by the shared pure formatter and is deterministic for the same events.
- Metrics always include LLM calls and latency.
- O script npm da arena carrega `.env` automaticamente via `--env-file-if-exists=.env`; a CLI apenas lê as variáveis já presentes no ambiente.
- The arena does not print secrets or raw environment values.

## Exit Codes

| Code | Meaning |
|------|---------|
| `0` | All strategies completed (even if a strategy hit its iteration limit) |
| `1` | Domain/configuration error (unknown strategy, invalid limit, missing model config, unexpected failure) |
| `2` | Usage error from argument parsing (unknown flag, missing value) |

## Examples

Run both strategies with the default objective:

```bash
npm run arena -- --strategies react,plan-and-execute
```

Run only ReAct with a custom objective and a lower limit:

```bash
npm run arena -- "Investigue os alertas em disparo e proponha ações." --strategies react --max-iterations 3
```

Run all registered strategies with the default limit:

```bash
npm run arena -- "Reduza o ruído de alertas e resolva incidentes obsoletos."
```

## Guarantees

- All selected strategies receive the exact same objective and options.
- Strategy selection is validated as a whole before any run starts.
- The CLI is the only presentation layer; strategies do not write to stdout.
- The CLI never reads `.env`; configuration comes from exported environment variables.
