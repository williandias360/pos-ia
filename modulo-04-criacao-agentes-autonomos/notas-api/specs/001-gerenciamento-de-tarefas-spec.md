# Spec 001 — Gerenciamento de tarefas

## 1. Contexto/problema

O projeto precisa de um domínio simples de tarefas para acompanhar atividades pendentes. Hoje não existe forma de registrar, consultar, concluir ou descartar tarefas.

Tarefas são **independentes de notas**: não pertencem a uma nota nem exigem que exista uma. O gerenciamento deve estar disponível por dois pontos de entrada equivalentes:

- **HTTP**, para integração com outras ferramentas;
- **CLI interativa**, para uso local em uma sessão.

A CLI não é um cliente HTTP: ela acessa as mesmas camadas de service/store da aplicação e deve funcionar mesmo com o servidor HTTP desligado. O store é in-memory, então os dados vivem apenas enquanto o processo está ativo e são descartados ao encerrá-lo.

## 2. User Stories

- **US-1** — Como pessoa usuária da CLI, quero criar uma tarefa informando um título, para registrar algo que preciso fazer.
- **US-2** — Como pessoa usuária da CLI, quero listar todas as tarefas ou filtrar por abertas/concluídas, para saber o que falta e o que já foi feito.
- **US-3** — Como pessoa usuária da CLI, quero concluir uma tarefa, para marcar que ela foi feita.
- **US-4** — Como pessoa usuária da CLI, quero remover uma tarefa, para descartar itens que não quero mais acompanhar.
- **US-5** — Como cliente de integração, quero executar as mesmas operações via HTTP, para automatizar o gerenciamento de tarefas a partir de outras ferramentas.
- **US-6** — Como pessoa desenvolvedora, quero que CLI e HTTP tenham comportamento equivalente, para não precisar aprender duas regras diferentes.

## 3. Requisitos funcionais

- **RF-1** — O sistema deve permitir criar uma tarefa a partir de um título. Toda tarefa criada recebe um identificador único e inicia com status `open`.
- **RF-2** — O título é obrigatório, deve ser aparado (espaços nas extremidades removidos) e, após o aparo, não pode ser vazio. O limite máximo é de 200 caracteres.
- **RF-3** — Títulos inválidos devem ser rejeitados com erro de validação, sem criar a tarefa.
- **RF-4** — O sistema deve permitir listar tarefas com filtro `all` (padrão), `open` ou `done`. Cada item listado deve exibir identificador, título e status.
- **RF-5** — A listagem deve apresentar as tarefas na ordem de criação, da mais antiga para a mais recente.
- **RF-6** — Um filtro diferente de `all`, `open` ou `done` deve ser rejeitado com erro de validação.
- **RF-7** — O sistema deve permitir concluir uma tarefa pelo identificador, mudando o status de `open` para `done`.
- **RF-8** — Concluir uma tarefa que já está `done` deve ser idempotente: responder com sucesso e não alterar o estado.
- **RF-9** — Concluir um identificador que não corresponde a nenhuma tarefa deve resultar em erro de tarefa não encontrada.
- **RF-10** — O sistema deve permitir remover uma tarefa pelo identificador, independentemente do status.
- **RF-11** — Remover um identificador que não corresponde a nenhuma tarefa deve resultar em erro de tarefa não encontrada.
- **RF-12** — Depois de removida, a tarefa não deve aparecer em nenhuma listagem nem poder ser concluída.
- **RF-13** — As quatro operações (criar, listar, concluir, remover) devem estar disponíveis tanto via HTTP quanto via CLI, com as mesmas regras de negócio e os mesmos erros de domínio.
- **RF-14** — A CLI deve operar como sessão interativa: permanece ativa entre operações e mantém o estado em memória até ser encerrada, sem exigir o servidor HTTP em execução.
- **RF-15** — Erros de validação e de negócio devem ser reportados de forma legível nas duas interfaces. Na CLI, um erro não deve encerrar a sessão. No HTTP, a resposta deve usar o status adequado ao tipo de erro.
- **RF-16** — Não há persistência durável nesta feature: encerrar o processo descarta todas as tarefas.
- **RF-17** — Tarefas não devem depender de notas nem exigir qualquer operação prévia no domínio de notas.

## 4. Critérios de aceite (EARS)

### Criação

- **CA-1** — Quando um título válido for informado para criação, o sistema deve criar a tarefa com status `open` e um identificador único.
- **CA-2** — Quando o título for vazio ou contiver apenas espaços, o sistema deve rejeitar a criação com erro de validação e não deve criar a tarefa.
- **CA-3** — Quando o título, após o aparo, exceder 200 caracteres, o sistema deve rejeitar a criação com erro de validação e não deve criar a tarefa.
- **CA-4** — Quando o título tiver espaços nas extremidades, o sistema deve armazená-lo sem esses espaços.

### Listagem

- **CA-5** — Quando a listagem for solicitada sem filtro, o sistema deve retornar todas as tarefas.
- **CA-6** — Quando a listagem for solicitada com filtro `all`, o sistema deve retornar todas as tarefas.
- **CA-7** — Quando a listagem for solicitada com filtro `open`, o sistema deve retornar apenas as tarefas com status `open`.
- **CA-8** — Quando a listagem for solicitada com filtro `done`, o sistema deve retornar apenas as tarefas com status `done`.
- **CA-9** — Quando a listagem for solicitada com um filtro desconhecido, o sistema deve rejeitar a operação com erro de validação.
- **CA-10** — Quando houver tarefas no resultado, a listagem deve exibir identificador, título e status de cada uma.
- **CA-11** — Quando não houver tarefas no filtro, o sistema deve retornar uma listagem vazia, sem erro.
- **CA-12** — Quando a listagem for solicitada, o sistema deve ordenar as tarefas da mais antiga para a mais recente.

### Conclusão

- **CA-13** — Quando a conclusão de uma tarefa `open` for solicitada pelo identificador, o sistema deve alterar seu status para `done`.
- **CA-14** — Quando a conclusão de uma tarefa já `done` for solicitada, o sistema deve responder com sucesso sem alterar o estado.
- **CA-15** — Quando a conclusão for solicitada com um identificador inexistente, o sistema deve responder com erro de tarefa não encontrada.

### Remoção

- **CA-16** — Quando a remoção de uma tarefa existente for solicitada, o sistema deve removê-la.
- **CA-17** — Quando uma tarefa for removida, ela não deve mais aparecer em listagens nem aceitar conclusão.
- **CA-18** — Quando a remoção for solicitada com um identificador inexistente, o sistema deve responder com erro de tarefa não encontrada.

### Interfaces

- **CA-19** — Quando uma operação for executada via HTTP, o sistema deve aplicar as mesmas regras de validação e de negócio definidas nesta spec.
- **CA-20** — Quando uma operação for executada via CLI, o sistema deve aplicar as mesmas regras de validação e de negócio definidas nesta spec.
- **CA-21** — Quando a CLI for iniciada sem o servidor HTTP em execução, o sistema deve permitir executar todas as operações normalmente.
- **CA-22** — Quando ocorrer um erro de validação ou de negócio na CLI, o sistema deve exibir uma mensagem legível e manter a sessão ativa.
- **CA-23** — Quando ocorrer um erro de validação ou de negócio no HTTP, o sistema deve responder com status adequado e uma mensagem legível.
- **CA-24** — Quando a CLI for encerrada, o sistema deve descartar as tarefas mantidas em memória.

## 5. Fora de escopo

- Editar o título de uma tarefa existente.
- Reabrir tarefa concluída (`done` → `open`).
- Persistência durável (arquivo, banco de dados) ou compartilhamento de dados entre processos distintos.
- Compartilhar dados entre a CLI e um servidor HTTP rodando em outro processo.
- Autenticação, autorização ou multiusuário.
- Prioridade, prazo, descrição, tags, responsável ou anexos.
- Busca, paginação ou ordenação configurável.
- Notificações, lembretes ou integração com calendário.
- Interface web ou gráfica.
- Vínculo entre tarefas e notas.
- Histórico, auditoria ou soft delete.

## 6. Questões em aberto

1. Confirmar o limite de **200 caracteres** para o título (RF-2).
2. Confirmar que concluir uma tarefa já concluída deve ser **idempotente** (RF-8), em vez de retornar erro de conflito.
3. A remoção na CLI deve pedir **confirmação** antes de apagar? A proposta atual é remover imediatamente, já que os dados são efêmeros.
