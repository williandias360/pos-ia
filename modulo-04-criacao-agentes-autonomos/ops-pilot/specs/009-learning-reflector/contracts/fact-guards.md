# Contrato: Normalização e Barreira de Segredos

**Feature**: `009-learning-reflector`

## Normalização do fato aprendido

```ts
export const MAX_LEARNED_FACT_LENGTH = 500;

export function normalizeLearnedFact(raw: unknown): string | undefined;
```

Regras, nesta ordem:

1. Se `raw` não for `string`, retorna `undefined`.
2. Aplica `trim`; se o resultado for vazio, retorna `undefined`.
3. Se contiver `\n` ou `\r`, retorna `undefined`.
4. Se o comprimento após trim for maior que `500`, retorna `undefined`.
5. Caso contrário, retorna o texto trimado, preservando espaços internos, acentos, caixa e idioma.

| Entrada | Resultado |
|---------|-----------|
| `"  Prefiro alertas por serviço  "` | `"Prefiro alertas por serviço"` |
| `"   "` | `undefined` |
| `null` / `123` | `undefined` |
| `"linha 1\nlinha 2"` | `undefined` |
| `"a".repeat(500)` | aceito |
| `"a".repeat(501)` | `undefined` |

A normalização não remove bullets, não colapsa espaços internos e não altera caixa. Essas transformações pertencem apenas à comparação de esquecimento.

## Comparação para esquecimento

```ts
export function normalizeFactForComparison(fact: string): string;
export function factsMatch(a: string, b: string): boolean;
```

Algoritmo:

1. `trim`.
2. Remove um prefixo `-`, `*` ou `•` seguido de espaço.
3. Colapsa `\s+` em um único espaço.
4. `toLowerCase`.

`factsMatch` compara os dois resultados e exige igualdade exata. Se qualquer lado normalizar para vazio, não há correspondência.

## Barreira de segredos

```ts
export function containsSecret(fact: string): boolean;
```

A barreira é determinística, pura e roda **depois** da normalização e **antes** de `remember`, independentemente de `hasLearning`.

### Categorias obrigatórias

| Categoria | Padrões/indicadores |
|-----------|---------------------|
| Senha | `senha`, `password`, `passwd`, `pwd` |
| Token/chave | `token`, `api key`, `api_key`, `api-key`, `secret`, `client secret`, `private key` |
| Credencial | `credencial`, `credential`, `cookie de sessão`, `session cookie` |
| Cabeçalho | `Authorization: Bearer ...`, `Authorization: Basic ...`, `Bearer <token>` |
| Chave privada | `-----BEGIN ... PRIVATE KEY-----` |
| JWT | três segmentos base64url iniciados por `eyJ` |
| Prefixos conhecidos | `sk-`, `ghp_`, `gho_`, `github_pat_`, `xoxb-`, `xoxp-`, `xoxa-`, `xoxr-`, `xoxs-` |
| Connection string | `scheme://usuario:senha@host` |
| Alta entropia | token contínuo com 32+ caracteres, letras e dígitos, entropia estimada alta |

### Alta entropia

Um token é suspeito quando:

- tem 32 caracteres ou mais;
- não contém espaços;
- é composto apenas por letras, dígitos, `+`, `/`, `=`, `_` ou `-`;
- contém ao menos uma letra e um dígito;
- tem entropia de Shannon estimada acima de `3.5` bits por caractere.

A checagem é conservadora: falso positivo é preferível a gravar um segredo.

## Contenção

- Fato rejeitado não é gravado.
- O motivo (`secret`) é interno ao serviço; não vai para a resposta HTTP.
- A mensagem original e o fato candidato não aparecem em erro, log ou trace.
- A barreira não consulta rede, banco ou modelo.

## Testes mínimos

- Cada categoria de segredo acima tem um caso positivo.
- Fatos comuns (`"Prefiro alertas agrupados por serviço."`, `"Trabalho no time de checkout."`) passam.
- Limite de 500 e rejeição de multilinha.
- Normalização de bullet, caixa e espaços para esquecimento.
- Nenhuma mensagem de erro contém o segredo usado no teste.
