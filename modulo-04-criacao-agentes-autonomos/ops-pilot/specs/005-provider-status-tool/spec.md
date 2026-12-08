# Feature Specification: Status de Provedores Externos

**Feature Branch**: `005-provider-status-tool`

**Created**: 2026-12-03

**Status**: Draft

**Input**: User description: "Tool de status de provedores externos: check_provider_status em src/agents/tools.ts consultando a statuspage pública do provedor via API statuspage.io (sem chave): github e cloudflare. Parâmetro provider (enum github | cloudflare, default github, .describe explicando). Descrição orientada a quando usar: suspeita de problema externo, 'é o nosso ou do provedor?', dependência fora do ar. Resiliência: timeout de 5s, falha de rede ou 5xx com uma nova tentativa, resposta validada, qualquer falha final vira string de erro legível como resultado da tool (erro é observação, nunca lançar exceção). Retorno compacto (indicador + descrição, uma linha). Fetch injetável; testes cobrem sucesso, timeout e resposta inválida sem rede."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Consultar o status de um provedor externo (Priority: P1)

Como plantonista, durante um incidente, quero perguntar ao agente qual é o estado atual de um provedor externo (GitHub ou Cloudflare), para decidir se o problema é nosso ou da dependência e agir no lugar certo.

**Why priority**: É o valor central da entrega: dar ao agente uma fonte objetiva e atual sobre dependências externas, reduzindo diagnóstico no achismo e escalonamentos no time errado.

**Independent Test**: Invocar a ferramenta com uma fonte de status falsa que devolve um estado conhecido para `github` e para `cloudflare`; verificar que o resultado é uma única linha com o indicador e a descrição, e que a chamada sem `provider` usa `github`.

**Acceptance Scenarios**:

1. **Given** a ferramenta disponível, **When** o agente chama sem informar `provider`, **Then** a consulta usa `github`.
2. **Given** um provedor com status disponível, **When** a ferramenta é chamada com `provider=github` ou `provider=cloudflare`, **Then** o resultado traz o indicador e a descrição textual do estado atual.
3. **Given** um estado conhecido (por exemplo, operacional, degradado ou indisponível), **When** o resultado é lido, **Then** ele é suficiente para o agente responder se o problema está no provedor, sem precisar de outra consulta.
4. **Given** uma descrição longa devolvida pelo provedor, **When** o resultado é montado, **Then** ele continua compacto, em uma linha, para não inflar o contexto do modelo.

---

### User Story 2 - Falhas externas não derrubam o agente (Priority: P2)

Como plantonista, quero que indisponibilidade, lentidão ou resposta inesperada do status page vire uma observação legível, para que o agente continue raciocinando e nunca interrompa o atendimento por causa de uma dependência de diagnóstico.

**Why priority**: A ferramenta é usada justamente quando algo está errado; se ela lançar exceção ou travar, transforma um incidente em dois.

**Independent Test**: Usar uma fonte de status falsa que simula timeout, erro de rede, erro 5xx persistente e resposta inválida; verificar que cada caso retorna uma string de erro compreensível como resultado da ferramenta, sem exceção escapar.

**Acceptance Scenarios**:

1. **Given** uma tentativa que não responde em 5 segundos, **When** a consulta é feita, **Then** ela é abortada e tratada como falha.
2. **Given** falha de rede ou resposta 5xx na primeira tentativa, **When** a consulta é feita, **Then** exatamente uma nova tentativa é realizada.
3. **Given** falha persistente após a nova tentativa, **When** a consulta termina, **Then** o resultado é uma string de erro legível, indicando que não foi possível consultar o provedor.
4. **Given** resposta com formato diferente do esperado, **When** a consulta é validada, **Then** o resultado também é uma string de erro legível, sem exceção.
5. **Given** qualquer falha descrita acima, **When** a ferramenta retorna, **Then** nenhuma exceção é lançada para fora dela.

---

### User Story 3 - O modelo sabe quando e como usar a ferramenta (Priority: P3)

Como desenvolvedor do agente, quero que a ferramenta tenha nome, parâmetro e descrição que deixem explícito quando consultar o status externo, para que o modelo a escolha no momento certo e não a confunda com as ferramentas de alertas e incidentes.

**Why priority**: Uma ferramenta correta mas mal descrita é chamada na hora errada ou com argumentos inválidos; a descrição faz parte do contrato com o modelo.

**Independent Test**: Inspecionar a descrição e o schema da ferramenta e verificar que ela declara a finalidade, os gatilhos de uso, quando não usar, o enum de provedores, o default e o formato do resultado.

**Acceptance Scenarios**:

1. **Given** a descrição da ferramenta, **When** ela é lida, **Then** fica claro que serve para suspeita de problema externo, para responder "é o nosso ou do provedor?" e para dependência fora do ar.
2. **Given** a descrição da ferramenta, **When** ela é lida, **Then** fica claro que ela não abre, resolve ou lista incidentes e alertas.
3. **Given** o parâmetro `provider`, **When** o schema é inspecionado, **Then** os valores aceitos são `github` e `cloudflare`, o default é `github` e há descrição do seu significado.
4. **Given** um valor de `provider` fora do enum, **When** a ferramenta é chamada, **Then** a validação de fronteira rejeita a entrada antes de qualquer consulta externa.

---

### Edge Cases

- Provedor responde com indicador desconhecido ou vazio: o resultado informa o valor recebido sem quebrar a ferramenta.
- Provedor responde 4xx: não há nova tentativa; o resultado é uma string de erro legível.
- Provedor responde 200 com corpo vazio, JSON inválido ou campos obrigatórios ausentes: o resultado é uma string de erro legível.
- Timeout de 5 segundos nas duas tentativas: o resultado informa a falha após a segunda tentativa, sem travar indefinidamente.
- Falha de rede intermitente: a segunda tentativa pode ter sucesso e o resultado deve ser o status válido.
- `provider` omitido: usa `github`.
- `provider` inválido: rejeitado na fronteira, sem chamada de rede.
- Descrição do provedor muito longa: o resultado é normalizado para uma única linha compacta.
- Duas chamadas seguidas: cada uma consulta o estado atual, sem reaproveitar resultado anterior.
- Provedor fora do ar por completo: o erro retornado é uma observação e o restante do atendimento continua disponível.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST oferecer a ferramenta `check_provider_status` ao agente de plantão.
- **FR-002**: A ferramenta MUST aceitar os provedores `github` e `cloudflare`.
- **FR-003**: O parâmetro `provider` MUST ser um enum com default `github` e MUST ter descrição explicando seu significado.
- **FR-004**: A ferramenta MUST consultar a página pública de status do provedor escolhido, sem exigir chave, token ou credencial.
- **FR-005**: Cada tentativa de consulta MUST ter limite de 5 segundos.
- **FR-006**: Em falha de rede ou resposta 5xx, a ferramenta MUST realizar exatamente uma nova tentativa.
- **FR-007**: A ferramenta MUST validar que a resposta contém um indicador de estado e uma descrição textual antes de montar o resultado.
- **FR-008**: Em sucesso, a ferramenta MUST retornar uma única linha compacta com o indicador e a descrição do estado atual.
- **FR-009**: Em qualquer falha final (timeout, rede, 5xx, 4xx ou resposta inválida), a ferramenta MUST retornar uma string de erro legível como resultado, e MUST NOT lançar exceção para fora da ferramenta.
- **FR-010**: A descrição da ferramenta MUST declarar finalidade, quando usar e quando não usar, incluindo a distinção em relação a alertas e incidentes.
- **FR-011**: A validação de fronteira MUST rejeitar um `provider` fora do enum antes de qualquer consulta externa.
- **FR-012**: A fonte de consulta MUST ser substituível em testes, e os testes MUST cobrir sucesso, timeout e resposta inválida sem realizar acesso real à rede.
- **FR-013**: A ferramenta MUST NOT abrir, resolver ou alterar incidentes e alertas; sua única responsabilidade é reportar o estado de um provedor externo.
- **FR-014**: O resultado MUST ser compacto o bastante para não inflar o contexto do modelo, mesmo quando a descrição do provedor for longa.

### Key Entities

- **Provedor externo**: dependência cujo estado é consultado; valores suportados `github` e `cloudflare`.
- **Estado do provedor**: indicador atual (por exemplo, operacional, manutenção, degradado, crítico ou desconhecido) e descrição textual fornecida pelo provedor.
- **Resultado da ferramenta**: em sucesso, uma linha com provedor, indicador e descrição; em falha, uma linha de erro legível.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Em condições normais, o plantonista obtém o estado de um provedor em uma única chamada, com o resultado em uma linha.
- **SC-002**: O pior caso de espera por uma consulta é de aproximadamente 10 segundos (duas tentativas de até 5 segundos), sem espera indefinida.
- **SC-003**: 100% dos cenários de timeout, falha de rede, 5xx persistente e resposta inválida resultam em observação legível, com zero exceções não tratadas.
- **SC-004**: 100% das chamadas com `provider` inválido são rejeitadas sem gerar tráfego externo.
- **SC-005**: A suíte de testes da ferramenta é determinística e passa sem qualquer acesso real à rede.
- **SC-006**: O agente consegue responder "é o nosso ou do provedor?" usando apenas o resultado da ferramenta, sem consulta adicional.

## Assumptions

- Os provedores suportados nesta entrega são apenas `github` e `cloudflare`; novos provedores ficam para uma evolução futura.
- As páginas públicas de status seguem o formato padrão de status page e não exigem autenticação.
- "Uma nova tentativa" significa exatamente uma repetição adicional, totalizando no máximo duas tentativas por chamada.
- A nova tentativa cobre falha de rede e respostas 5xx; respostas 4xx e respostas inválidas não são repetidas, mas também viram observação legível.
- O limite de 5 segundos é por tentativa, não para o total da ferramenta.
- O indicador é reportado como o provedor o envia; não há tradução, normalização semântica ou cálculo de SLA.
- Não há cache, histórico ou persistência dos estados consultados; cada chamada reflete o estado atual.
- O texto do resultado e das mensagens de erro segue o português usado nas demais ferramentas do projeto.
- A ferramenta é adicionada ao conjunto existente de ferramentas do agente, sem alterar o comportamento das ferramentas de alertas, incidentes e runbooks.

## Out of Scope

- Consulta autenticada a APIs privadas de provedores.
- Provedores além de `github` e `cloudflare`.
- Cache, histórico, alertas automáticos ou abertura automática de incidentes a partir do estado do provedor.
- Cálculo de SLA, disponibilidade acumulada ou métricas históricas.
- Notificações ao plantonista por mudança de estado do provedor.
