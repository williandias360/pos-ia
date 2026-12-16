# Research: Orçamento de Contexto por Seção (ContextBuilder)

**Feature**: `013-context-section-budget` | **Date**: 2026-12-15

Nenhum `[NEEDS CLARIFICATION]` permaneceu; a spec fixou defaults (200/1200/300), regras de corte, desempate e imutabilidade de system/pedido atual. As decisões abaixo registram como implementar dentro dos padrões existentes do OpsPilot.

---

## Decision 1 — Localização e formato da configuração

**Decision**: Criar `src/context/context-builder.ts` exportando `parseContextBudget(env = process.env)` com schema zod para:
- `CONTEXT_BUDGET_SUMMARY` → padrão `200`
- `CONTEXT_BUDGET_WINDOW` → padrão `1200`
- `CONTEXT_BUDGET_MEMORIES` → padrão `300`

Cada variável deve representar um inteiro não negativo (string de dígitos). Ausente, negativa, fracionária ou não numérica cai no padrão daquela seção, sem lançar erro. `runChat` aceita `env?: NodeJS.ProcessEnv` para injeção em testes.

**Rationale**: Zod já é a ferramenta padrão de validação na fronteira (constituição, princípio 2); validar cada variável isoladamente garante que uma configuração inválida não derrube as outras seções nem o turno. Injeção de env evita mutação global de `process.env` em testes concorrentes (`node:test` executa testes em paralelo por arquivo/contexto).

**Alternatives considered**:
- `Number(process.env.X)` direto: aceita `"1e3"`, `""` (vira 0) e `" 12 "` de forma ambígua; rejeitado.
- Configuração via arquivo JSON: adiciona IO e caminho de deploy; contrato pedido é env `CONTEXT_BUDGET_*`.

---

## Decision 2 — Semântica de truncamento do resumo

**Decision**: O resumo é um único bloco. Se `estimateTokens(summary) > budget`, truncar para no máximo `budget * 4` code points (`Array.from(text).slice(0, budget * 4).join("")`), preservando o início. Se o texto resultante for vazio (trim), omitir o bloco.

**Rationale**: `estimateTokens` é `ceil(codePoints / 4)`; limitar a `budget * 4` code points garante exatamente `estimateTokens <= budget` e é seguro para Unicode/emoji. Preservar o início mantém tópicos iniciais do resumo (decisões/fatos costumam vir primeiro). Bloco único não pode ser descartado por inteiro sem perda mais grave que o truncamento.

**Alternatives considered**:
- Descartar o resumo inteiro quando excede: perda total de memória condensada; rejeitado.
- Truncar por caracteres UTF-16: pode partir surrogate pairs e divergir da contagem por code points; rejeitado.

---

## Decision 3 — Seleção da janela de mensagens

**Decision**: Manter a ordem cronológica recebida. Enquanto `sum(estimateTokens(content)) > budget`, remover a primeira mensagem (mais antiga) por inteiro. Se a janela ficar vazia, omitir o bloco.

**Rationale**: Atende diretamente "corta as mais antigas" e a indivisibilidade de mensagens (FR-009/Edge Case). O histórico já tem no máximo 8 mensagens por padrão, tornando o loop trivial.

**Alternatives considered**:
- Truncar a mensagem mais antiga para caber: quebraria o conteúdo e a fronteira de mensagem; rejeitado pela spec.
- Manter as mais antigas e cortar as recentes: contraria a intenção de contexto recente; rejeitado.

---

## Decision 4 — Seleção de memórias por score

**Decision**: Receber memórias como `{ fact: string; score: number }` (já vindas do `recall`). Normalizar (`trim`, descartar vazias) preservando score e ordem. Enquanto a soma estimada dos fatos remanescentes exceder o teto: encontrar o menor score; em empate, escolher o maior índice (mais ao final na ordem recebida); remover esse item. Manter a ordem relativa dos que ficam. Se o array ficar vazio, omitir o bloco.

**Rationale**: Implementa literalmente "corta menor score" com desempate determinístico (FR-010/FR-011). A ordem de `recall` já é score desc com desempate estável, então remover o fim entre empatados é consistente com a ordenação existente. A remoção iterativa reavalia o total após cada descarte, inclusive quando um item grande sozinho excede o teto.

**Alternatives considered**:
- Ordenar por score e incluir greedily os que cabem: em `[400, 50]` com teto 300 manteria a memória de menor score (50) e descartaria a de maior; contraria "corta menor score".
- Truncar fato: quebra a unidade da memória e pode alterar o texto usado por `forget_preference`; rejeitado.

---

## Decision 5 — Composição do prompt e aplicação a todas as estratégias

**Decision**: `buildContext(input)` retorna `{ prompt, breakdown, sections }`. O prompt segue o formato atual:
1. `[Resumo da conversa anterior]\n<resumo retido>` (se houver)
2. `[Histórico recente da conversa]\nUsuário: ...\nAssistente: ...` (se houver)
3. `[Memórias relevantes do usuário]\n- ...` (se houver)
4. `[Pedido atual]\n<objetivo>` (sempre; se não houver blocos opcionais, retorna só o objetivo como hoje)

Como o `systemPrompt` não faz parte do texto do objetivo (é configurado na estratégia), ele não é concatenado pelo builder; apenas compõe o breakdown e é imutável por construção. `runChat` chama o builder uma vez após `selectStrategy` e passa o prompt como `objective` para `strategy.run`; a reflexão recebe o mesmo `input.objective` em todas as tentativas.

**Rationale**: Todos os caminhos de chat (React, plano e execução, refletidos) passam por `runChat`, então a centralização garante FR-001 sem alterar assinaturas das estratégias. `composePrompt` continua existindo como wrapper para chamadas diretas/testes, delegando à mesma lógica de formatação (sem budgets quando usado isoladamente, ou com defaults).

**Alternatives considered**:
- Builder dentro de cada estratégia: duplicaria lógica e permitiria divergência; rejeitado.
- Mover orçamento para dentro dos agentes LangGraph: os prompts internos de planner/executor têm papéis próprios e não carregam o contexto da conversa; o contexto do usuário chega apenas via `objective`.

---

## Decision 6 — Breakdown de contexto compatível

**Decision**: Manter `ContextBreakdown` com os campos atuais (`system`, `history`, `memories`, `request`, `total`). `history` = tokens estimados do resumo retido + tokens estimados das mensagens retidas na janela. `memories` = soma dos fatos retidos. `system` e `request` inalterados. `total` = soma exata.

**Rationale**: O contrato público de `/chat` (feature 011) e os testes existentes esperam exatamente esse formato; a feature 012 já dobra o resumo em `history`. Manter o formato evita quebra de clientes e garante FR-015 ao refletir apenas o que foi montado no prompt.

**Alternatives considered**:
- Adicionar campo `summary` ao breakdown: quebra asserts de chaves e contrato HTTP; rejeitado nesta feature.
- Recalcular breakdown a partir do texto final do prompt: contaria cabeçalhos e rótulos, divergindo da definição atual por fonte; rejeitado.

---

## Decision 7 — Estratégia de testes determinísticos

**Decision**:
- Unitários em `src/tests/context-builder.test.ts`: budget explícito com tetos baixos; identidades das mensagens/fatos retidos; verificação de `estimateTokens` de cada seção ≤ teto; resumo truncado; empate de score; teto 0; lista vazia; imutabilidade (`Object.freeze`); defaults e valores inválidos via env.
- Integração em `src/tests/chat-context-budget.test.ts`: `runChat`/HTTP com estratégias fake e registry de agentes simulados; mesmo prompt orçado para `react`, `plan-and-execute`, `reflect:react`, `reflect:plan-and-execute`; `systemPrompt` e mensagem do usuário preservados; breakdown coerente.
- Ajustar `FakeMemoryStore` para aceitar scores explícitos via `recallHandler` existente ou campo opcional, sem alterar comportamento padrão (scores atuais).

**Rationale**: Cobre todos os FRs e SCs com custo baixo e sem chamadas de rede; tetos baixos tornam os cortes visíveis sem textos gigantes.

**Alternatives considered**:
- Testar apenas via HTTP: dificultaria isolar casos de empate e orçamento zero; unitários + integração dão cobertura precisa.
