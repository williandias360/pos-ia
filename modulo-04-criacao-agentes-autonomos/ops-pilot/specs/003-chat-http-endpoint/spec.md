# Feature Specification: Endpoint HTTP de Chat

**Feature Branch**: `003-chat-http-endpoint`

**Created**: 2026-12-01

**Status**: Draft

**Input**: User description: "POST /chat em src/http/server.ts (ou padrão do express): body: {message, strategy?, reflect?} validado com zod; default react. 200 {answer, trace, metrics}; 400 body inválido (issues do zod); 422 estratégia desconhecida; timeout 180s -> 504; Registry em src/agents/index.ts (nome -> estratégia; reflect aplica withReflection). Teste de integração com estratégia fake deterministica, sem rede"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Receber resposta de chat por HTTP (Priority: P1)

Como cliente do OpsPilot, quero enviar uma mensagem por HTTP e receber a resposta do copiloto junto com o trace e as métricas, para integrar o plantão a outras ferramentas sem usar a CLI.

**Why this priority**: É o valor central da entrega: expor o raciocínio existente como um serviço acessível por qualquer cliente HTTP.

**Independent Test**: Enviar uma mensagem válida para `POST /chat` com uma estratégia fake determinística e verificar que a resposta contém `answer`, `trace` e `metrics`, sem qualquer acesso de rede.

**Acceptance Scenarios**:

1. **Given** um corpo válido com apenas `message`, **When** o cliente envia `POST /chat`, **Then** recebe `200` com `answer`, `trace` e `metrics`, usando a estratégia padrão `react`.
2. **Given** um corpo válido com `strategy` igual a uma estratégia conhecida, **When** o cliente envia `POST /chat`, **Then** a estratégia solicitada é executada e o resultado retorna em `200`.
3. **Given** uma execução concluída, **When** o cliente inspeciona a resposta, **Then** `trace` preserva a ordem dos eventos e `metrics` reflete as chamadas e a latência da execução.
4. **Given** uma mensagem com espaços nas extremidades, **When** o cliente envia `POST /chat`, **Then** a mensagem é normalizada antes da execução.

---

### User Story 2 - Escolher estratégia e ativar reflexão (Priority: P2)

Como operador, quero escolher a estratégia de raciocínio e ativar a camada de reflexão pela própria requisição, para comparar abordagens sem reiniciar o serviço.

**Why this priority**: Torna o endpoint útil para os modos de raciocínio já existentes e para a reflexão, sem exigir configuração por ambiente.

**Independent Test**: Enviar requisições com `strategy` base, com `reflect` verdadeiro e com uma estratégia desconhecida; verificar a estratégia executada e o status de cada resposta.

**Acceptance Scenarios**:

1. **Given** `reflect` ausente, **When** o cliente envia `POST /chat`, **Then** a estratégia base é usada sem reflexão.
2. **Given** `reflect: true`, **When** o cliente envia `POST /chat`, **Then** a estratégia selecionada é executada com a camada de reflexão e o trace inclui os eventos de crítica correspondentes.
3. **Given** `reflect: false`, **When** o cliente envia `POST /chat`, **Then** a estratégia selecionada é executada sem reflexão.
4. **Given** um nome de estratégia desconhecido, **When** o cliente envia `POST /chat`, **Then** recebe `422` com código de erro claro e a lista de estratégias válidas, e nenhuma estratégia é executada.

---

### User Story 3 - Rejeitar entrada inválida e limitar execuções longas (Priority: P3)

Como operador, quero que requisições inválidas sejam rejeitadas com detalhes por campo e que execuções longas não fiquem penduradas indefinidamente, para proteger o serviço e facilitar o diagnóstico.

**Why this priority**: Garante previsibilidade e segurança operacional para clientes automatizados, sem alterar o comportamento das estratégias.

**Independent Test**: Enviar corpos inválidos e uma execução que excede o limite de tempo com estratégia fake; verificar `400` com problemas por campo e `504` no limite de 180 segundos.

**Acceptance Scenarios**:

1. **Given** um corpo sem `message`, **When** o cliente envia `POST /chat`, **Then** recebe `400` com uma lista de problemas de validação indicando o campo e a mensagem.
2. **Given** `message` vazia ou apenas com espaços, **When** o cliente envia `POST /chat`, **Then** recebe `400` com o problema correspondente ao campo `message`.
3. **Given** um tipo inválido em qualquer campo, **When** o cliente envia `POST /chat`, **Then** recebe `400` com os problemas de validação de todos os campos inválidos.
4. **Given** uma execução da estratégia que não termina em 180 segundos, **When** o cliente aguarda a resposta, **Then** recebe `504` com código de timeout e a requisição é encerrada.

---

### Edge Cases

- Corpo ausente, vazio ou que não seja JSON válido: rejeitado com `400`, sem executar estratégia.
- `message` com apenas espaços: tratada como vazia e rejeitada com `400`.
- `message` acima do limite máximo: rejeitada com `400`, com problema específico de tamanho.
- `strategy` presente como string vazia ou apenas espaços: rejeitada com `400` por falha de validação do campo.
- `strategy` não vazia mas fora do registry: rejeitada com `422`, sem executar nenhuma estratégia.
- `reflect` com valor que não seja booleano: rejeitado com `400`.
- `strategy` já refletida com `reflect: true`: a reflexão não é aplicada duas vezes.
- Campos desconhecidos no corpo: ignorados, mantendo compatibilidade com clientes que enviam metadados extras.
- Falha inesperada durante a execução da estratégia: retorna erro do servidor sem expor detalhes internos ou segredos.
- Timeout exatamente no limite: a resposta `504` prevalece quando a execução não concluiu a tempo.
- Duas requisições concorrentes: cada uma executa com seu próprio corpo, sem compartilhar resultado ou trace.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O sistema MUST expor `POST /chat` aceitando corpo JSON com `message` obrigatório, `strategy` opcional e `reflect` opcional.
- **FR-002**: O sistema MUST validar o corpo na fronteira antes de qualquer execução, exigindo `message` textual não vazia (após remover espaços nas extremidades) e com no máximo 4000 caracteres.
- **FR-003**: O sistema MUST rejeitar corpos inválidos com `400`, retornando uma lista de problemas de validação com caminho do campo e mensagem legível.
- **FR-004**: Quando `strategy` for omitida, o sistema MUST usar `react` como estratégia padrão.
- **FR-005**: O sistema MUST resolver `strategy` por um registry que associa nomes a estratégias disponíveis.
- **FR-006**: Quando `strategy` não existir no registry, o sistema MUST responder `422` com código de erro e a lista de estratégias válidas, sem executar nenhuma estratégia.
- **FR-007**: Quando `reflect` for verdadeiro, o sistema MUST executar a estratégia selecionada com a camada de reflexão; quando for falso ou omitido, MUST executar a estratégia base.
- **FR-008**: O sistema MUST responder `200` com exatamente `answer`, `trace` e `metrics` para execuções concluídas com sucesso.
- **FR-009**: O sistema MUST preservar no `trace` a ordem dos eventos produzidos pela estratégia e, quando houver reflexão, incluir os eventos de crítica.
- **FR-010**: O sistema MUST limitar cada requisição a 180 segundos de execução e responder `504` quando o limite for excedido.
- **FR-011**: Falhas inesperadas durante a execução MUST responder `500` com código estável, sem expor mensagens internas, segredos ou stack traces.
- **FR-012**: O sistema MUST NOT alterar o contrato, o comportamento ou os testes das estratégias existentes e da camada de reflexão.
- **FR-013**: O sistema MUST incluir testes de integração do endpoint com estratégia fake determinística, executáveis sem rede e sem banco.

### Key Entities *(include if feature involves data)*

- **ChatRequest**: pedido de chat; contém `message` (texto obrigatório), `strategy` (nome opcional de estratégia) e `reflect` (booleano opcional, padrão falso).
- **ChatResponse**: resultado bem-sucedido; contém `answer` (resposta final), `trace` (eventos ordenados do raciocínio) e `metrics` (chamadas e latência).
- **StrategyRegistry**: associação entre nomes de estratégia e estratégias executáveis; a opção `reflect` aplica a camada de reflexão sobre a estratégia escolhida.
- **ErrorResponse**: resposta de falha; contém código estável, mensagem legível e, para validação, a lista de problemas por campo.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% das requisições válidas recebem `200` com `answer`, `trace` e `metrics` preenchidos.
- **SC-002**: 100% dos corpos inválidos recebem `400` com pelo menos um problema de validação por campo inválido, sem executar estratégia.
- **SC-003**: 100% das estratégias desconhecidas recebem `422` antes de qualquer execução.
- **SC-004**: Toda execução que ultrapasse 180 segundos é encerrada com `504` em até 181 segundos.
- **SC-005**: Requisições com `reflect: true` produzem trace com ao menos um evento de crítica e métricas que incluem o trabalho de reflexão.
- **SC-006**: Os testes de integração do endpoint executam de forma determinística, sem rede e sem banco, e passam em conjunto com a suíte existente.
- **SC-007**: Clientes que omitem `strategy` obtêm o mesmo comportamento da estratégia `react` em 100% das requisições.

## Assumptions

- O limite máximo de `message` é 4000 caracteres, seguindo o padrão de entradas textuais já usado no projeto.
- Campos desconhecidos no corpo são ignorados; apenas campos conhecidos são validados e usados.
- O registry contém estratégias base e variantes refletidas; `reflect: true` não decora duas vezes uma estratégia já refletida.
- O timeout de 180 segundos é por requisição e cobre toda a execução da estratégia, incluindo reflexão.
- Autenticação e autorização estão fora do escopo desta iteração; o endpoint é destinado ao uso interno do plantão.
- A validação usa o zod, já adotado como padrão de fronteira do projeto.
- As estratégias, a camada de reflexão, o trace e as métricas existentes são reutilizados sem alteração de contrato.
- Os testes usam estratégias fake determinísticas e não dependem de rede, banco ou variáveis de ambiente de modelo.
