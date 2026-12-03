# Feature Specification: Camada Reflection para Estratégias de Raciocínio

**Feature Branch**: `002-reflection-layer`

**Created**: 2026-11-30

**Status**: Draft

**Input**: User description: "Camada Reflection: withReflection(strategy, opts) decora qualquer ReasoningStrategy: executa a base; um crítico (mesmo modelo, saída estruturada {approved, feedback}) avalia a resposta contra as observações do trace; se reprovar, regenera com feedback no contexto; para em approved ou maxReflections (default 2). Evento "critique" no trace; métricas somam as chamadas extras. Arena: reflect:react e reflect:plan-and-execute"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Revisão automática de respostas ReAct (Priority: P1)

Como plantonista, ao executar a estratégia ReAct na arena, quero que um crítico automático revise a resposta contra as observações das ferramentas e peça correção quando a resposta não estiver sustentada, para que eu possa confiar no resultado antes de agir.

**Why this priority**: É o núcleo da camada. Sem a revisão automática, respostas sem suporte nas observações podem induzir ações operacionais erradas.

**Independent Test**: Com uma estratégia base roteirizada e um crítico roteirizado, executar a estratégia refletida e verificar que a base roda, o crítico avalia, a reprovação dispara regeneração com feedback, a aprovação encerra e o trace/métricas registram o trabalho extra.

**Acceptance Scenarios**:

1. **Given** uma resposta base aprovada pelo crítico, **When** a estratégia refletida executa, **Then** o resultado base é retornado e um evento `critique` é registrado.
2. **Given** uma resposta base reprovada uma vez e aprovada após regeneração, **When** a estratégia refletida executa, **Then** a resposta é regenerada com o feedback no contexto, dois eventos `critique` são registrados e as métricas incluem as chamadas extras.
3. **Given** um crítico que sempre reprova e `maxReflections` igual a 2, **When** a estratégia refletida executa, **Then** ela para após 2 reflexões e retorna a última resposta com o feedback e o aviso de orçamento esgotado.

---

### User Story 2 - Reflection sobre qualquer estratégia, incluindo Plan-and-Execute (Priority: P2)

Como operador, quero aplicar a mesma camada de reflexão a qualquer estratégia, incluindo Plan-and-Execute, sem alterar o contrato da estratégia, para manter o comportamento consistente entre os modos de raciocínio.

**Why this priority**: Reutilização é o que torna a camada útil para todas as estratégias e evita uma implementação separada para cada uma.

**Independent Test**: Decorar uma estratégia fake e a estratégia Plan-and-Execute com um crítico roteirizado; verificar que o nome refletido é estável, que eventos `plan`, `action` e `observation` são preservados e que a reflexão funciona do mesmo jeito.

**Acceptance Scenarios**:

1. **Given** qualquer estratégia, **When** ela é decorada, **Then** a estratégia resultante expõe um nome `reflect:<nome-base>` e mantém o mesmo contrato de entrada e resultado.
2. **Given** um resultado Plan-and-Execute com eventos `plan` e `observation`, **When** o crítico reprova a resposta, **Then** o trace original do plano é preservado e os eventos `critique` são anexados na ordem de execução.
3. **Given** `maxReflections` igual a 0, **When** a estratégia refletida executa, **Then** o resultado base é retornado sem chamadas ao crítico.

---

### User Story 3 - Comparar estratégias refletidas na arena (Priority: P3)

Como operador, quero selecionar `reflect:react` e `reflect:plan-and-execute` na arena e ver os eventos `critique` e as métricas, para comparar as versões refletidas com as versões base sobre o mesmo objetivo.

**Why this priority**: Dá visibilidade e permite medir o custo/benefício da reflexão. Depende das histórias anteriores para existir.

**Independent Test**: Executar a arena com `--strategies reflect:react,reflect:plan-and-execute` e um modelo roteirizado; verificar duas seções, o mesmo objetivo, eventos `critique` e métricas com as chamadas extras.

**Acceptance Scenarios**:

1. **Given** a arena, **When** solicito `reflect:react`, **Then** a seção mostra a resposta refletida, o trace com `critique` e as métricas somadas.
2. **Given** os dois nomes refletidos, **When** executo ambos, **Then** eles recebem o mesmo objetivo e as mesmas opções.
3. **Given** um nome refletido desconhecido, **When** executo a arena, **Then** ela falha antes de executar qualquer estratégia e lista os nomes válidos.

---

### Edge Cases

- `maxReflections = 0`: retorna o resultado base sem chamar o crítico.
- Crítico aprova na primeira avaliação: nenhuma regeneração é feita.
- Crítico reprova sempre: a execução para em `maxReflections` com feedback e indicação de esgotamento.
- Trace sem observações: o crítico avalia a resposta contra o objetivo e registra a ausência de evidências no feedback.
- Estratégia base atinge o próprio limite de iterações: a reflexão ainda avalia e pode regenerar, respeitando o limite da base e o orçamento de reflexões.
- Saída estruturada do crítico inválida: falha controlada de domínio, traduzida na borda, sem produzir resposta parcial.
- Regeneração produz um novo trace: os eventos originais são preservados e os novos são anexados após o `critique` correspondente.
- Métricas: somam chamadas de LLM e latência de todas as execuções, sem contagem dupla.
- Nomes refletidos duplicados em `--strategies`: são deduplicados antes da execução.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST oferecer um decorador de reflexão que aceita qualquer estratégia de raciocínio e devolve uma estratégia decorada com nome estável `reflect:<nome-base>`.
- **FR-002**: A estratégia decorada MUST executar a estratégia base primeiro, com a entrada e as opções originais.
- **FR-003**: Um crítico MUST avaliar a resposta atual contra os eventos de observação do trace e devolver um veredito estruturado com `approved` e `feedback`.
- **FR-004**: O crítico MUST usar o mesmo modelo e a mesma configuração da estratégia base, sem configuração separada de modelo.
- **FR-005**: Se a resposta for aprovada, a estratégia decorada MUST retornar o resultado atual sem regeneração.
- **FR-006**: Se a resposta for reprovada e ainda houver orçamento, a estratégia decorada MUST regenerar a resposta com o feedback incluído no contexto.
- **FR-007**: A estratégia decorada MUST parar quando a resposta for aprovada ou quando `maxReflections` (padrão 2) for atingido.
- **FR-008**: `maxReflections` MUST ser um inteiro não negativo; 0 desabilita a reflexão e retorna apenas o resultado base.
- **FR-009**: Cada avaliação do crítico MUST anexar um evento `critique` ao trace com o feedback, na ordem de execução.
- **FR-010**: O trace decorado MUST preservar todos os eventos da base e anexar os eventos de crítica e de regeneração, sem descartar eventos anteriores.
- **FR-011**: As métricas MUST somar chamadas de LLM e latência das execuções base, avaliações do crítico e regenerações.
- **FR-012**: Ao esgotar o orçamento, o resultado MUST incluir a última resposta e o feedback do crítico, com indicação clara de que o limite de reflexões foi atingido.
- **FR-013**: O decorador MUST NOT alterar a semântica de limite de iterações da estratégia base; `maxReflections` é independente.
- **FR-014**: A arena MUST expor `reflect:react` e `reflect:plan-and-execute` como nomes de estratégia selecionáveis.
- **FR-015**: A arena MUST passar o mesmo objetivo e as mesmas opções a todas as estratégias selecionadas e validar todos os nomes antes de executar qualquer uma.
- **FR-016**: A saída da arena MUST mostrar eventos `critique` e métricas que incluam as chamadas extras.
- **FR-017**: `maxReflections` inválido ou saída malformada do crítico MUST falhar com erro de domínio controlado, traduzido na borda.
- **FR-018**: As estratégias base existentes e seus testes MUST permanecer inalterados e verdes.

### Key Entities *(include if feature involves data)*

- **ReflectionOptions**: configuração da camada; contém `maxReflections` (padrão 2). Não inclui modelo separado.
- **CritiqueResult**: veredito do crítico; `approved` (booleano) e `feedback` (texto).
- **ReflectedResult**: resultado da execução refletida; resposta final, trace com eventos `critique`, métricas somadas, número de reflexões usadas e status de aprovação.
- **Strategy registry**: conjunto de nomes base (`react`, `plan-and-execute`) e refletidos (`reflect:react`, `reflect:plan-and-execute`).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% das execuções refletidas com `maxReflections >= 1` registram ao menos um evento `critique`.
- **SC-002**: Uma resposta reprovada é regenerada no máximo `maxReflections` vezes; nenhuma execução ultrapassa esse limite.
- **SC-003**: Em testes determinísticos, as métricas refletidas equivalem à soma das chamadas da base, do crítico e das regenerações.
- **SC-004**: A arena executa `reflect:react` e `reflect:plan-and-execute` sobre o mesmo objetivo; cada seção exibe resposta, trace com `critique` e métricas.
- **SC-005**: As estratégias base continuam disponíveis e todos os testes existentes continuam passando.
- **SC-006**: Nenhuma configuração de modelo adicional é necessária; o crítico reutiliza o modelo da base.
- **SC-007**: Testes determinísticos cobrem aprovação na primeira tentativa, reprovação seguida de aprovação e esgotamento em `maxReflections`.

## Assumptions

- O crítico recebe o objetivo, a resposta atual e os eventos de observação do trace; ele não reexecuta ferramentas.
- A regeneração reutiliza a estratégia base com o feedback anexado ao objetivo/contexto; chamadas de ferramenta podem se repetir.
- `maxReflections` conta ciclos de crítica/regeneração, com padrão 2.
- O padrão da arena permanece `react` e `plan-and-execute`; as variantes refletidas são opt-in via `--strategies` para não dobrar o custo por padrão.
- A reflexão é aditiva e não quebra o contrato `ReasoningStrategy`.
- Os testes usam modelos roteirizados, sem rede e sem banco.
- O mesmo modelo e a mesma chave são usados pela base e pelo crítico.
