# Spec 002 — Persistência de tarefas em arquivo JSON

## 1. Contexto/problema

A feature 001 mantém as tarefas apenas em memória. Ao encerrar o processo, todas são perdidas, e a CLI e a API — processos separados — não compartilham o mesmo conjunto de tarefas.

Esta feature adiciona persistência em um único arquivo JSON, compartilhado pelas duas interfaces e mantido entre sessões. As regras de negócio da 001 (criação, listagem, conclusão, remoção, validação e erros) permanecem as mesmas; muda apenas onde o estado vive.

O arquivo fica em `data/tarefas.json`, relativo à raiz do projeto. O caminho é o mesmo para CLI e API, independentemente do diretório de onde o processo foi iniciado.

## 2. User Stories

- **US-1** — Como pessoa usuária da CLI, quero que minhas tarefas continuem existindo depois de fechar e reabrir a CLI, para não perder o que registrei.
- **US-2** — Como cliente HTTP, quero que as tarefas criadas pela API sejam as mesmas vistas pela CLI (e vice-versa), para usar as duas interfaces sobre o mesmo conjunto.
- **US-3** — Como pessoa usuária, quero que alterações feitas em um processo apareçam no outro sem reiniciar, para trabalhar com CLI e API ao mesmo tempo.
- **US-4** — Como pessoa usuária, quero ser avisada se o arquivo estiver corrompido, para não perder dados silenciosamente.
- **US-5** — Como pessoa desenvolvedora, quero que a persistência não altere as regras de negócio existentes, para manter o comportamento da feature 001.

## 3. Requisitos funcionais

- **RF-1** — O sistema deve persistir as tarefas em `data/tarefas.json`, relativo à raiz do projeto, independentemente do diretório de trabalho do processo.
- **RF-2** — O arquivo é a fonte de verdade compartilhada entre CLI e API. Toda operação deve refletir o estado atual do arquivo.
- **RF-3** — Criar, concluir e remover devem gravar a alteração no arquivo antes de reportar sucesso.
- **RF-4** — Uma tarefa cuja operação foi confirmada deve sobreviver ao encerramento e à nova inicialização do processo.
- **RF-5** — Uma alteração feita pela CLI deve ser visível à API na operação seguinte, e vice-versa, sem reiniciar os processos.
- **RF-6** — Cada operação deve considerar o estado mais recente do arquivo no momento em que é executada.
- **RF-7** — Se duas operações de escrita ocorrerem concorrentemente, nenhuma alteração confirmada pode ser perdida.
- **RF-8** — Uma leitura concorrente com uma gravação deve enxergar uma versão completa do arquivo (antes ou depois da gravação), nunca conteúdo parcial.
- **RF-9** — Se a gravação falhar, a operação não deve ser confirmada e o estado anterior do arquivo deve permanecer válido.
- **RF-10** — Se o arquivo não existir, o estado inicial deve ser uma lista vazia; o arquivo e a pasta `data/` devem ser criados na primeira gravação bem-sucedida.
- **RF-11** — Se o arquivo existir mas estiver vazio, com JSON inválido ou com formato inesperado, a operação deve falhar com erro legível e o conteúdo existente deve ser preservado, sem sobrescrita.
- **RF-12** — O formato esperado é uma lista JSON de tarefas. Cada item deve ter identificador não vazio, título válido pelas regras da 001 e status `open` ou `done`; identificadores duplicados tornam o arquivo inválido.
- **RF-13** — Se o arquivo não puder ser lido ou gravado por falta de permissão ou outro erro de IO, a operação deve falhar com erro legível e nenhum dado deve ser alterado.
- **RF-14** — Um novo identificador não pode colidir com identificadores já persistidos.
- **RF-15** — Todas as regras da feature 001 permanecem válidas: título aparado e limitado a 200 caracteres, status inicial `open`, conclusão idempotente, erros de tarefa não encontrada, filtros `all`/`open`/`done` e validação de entrada.
- **RF-16** — A ordem de criação das tarefas deve ser preservada após salvar e recarregar o arquivo.
- **RF-17** — Na CLI, um erro de leitura ou gravação do arquivo deve ser exibido de forma legível e a sessão deve continuar ativa.
- **RF-18** — No HTTP, um erro de leitura ou gravação do arquivo deve resultar em resposta de erro adequada (5xx), sem alterar o arquivo.
- **RF-19** — Nenhuma operação deve reportar sucesso se a persistência correspondente não tiver sido concluída.

## 4. Critérios de aceite (EARS)

### Persistência entre sessões

- **CA-1** — Quando uma tarefa for criada com sucesso, o sistema deve gravá-la no arquivo antes de confirmar a operação.
- **CA-2** — Quando o processo for encerrado e iniciado novamente, o sistema deve restaurar as tarefas a partir do arquivo.
- **CA-3** — Quando uma tarefa for concluída com sucesso, o novo status deve estar no arquivo antes da confirmação.
- **CA-4** — Quando uma tarefa for removida com sucesso, ela não deve mais existir no arquivo.
- **CA-5** — Quando a listagem for solicitada após reiniciar o processo, o sistema deve retornar as tarefas persistidas na ordem de criação.

### Compartilhamento entre CLI e API

- **CA-6** — Quando a CLI criar uma tarefa e a API listar em seguida, o sistema deve incluir a tarefa criada.
- **CA-7** — Quando a API criar uma tarefa e a CLI listar em seguida, o sistema deve incluir a tarefa criada.
- **CA-8** — Quando a CLI concluir uma tarefa e a API listar em seguida, o sistema deve mostrar o status `done`.
- **CA-9** — Quando a API remover uma tarefa e a CLI listar em seguida, o sistema não deve incluir a tarefa removida.
- **CA-10** — Quando qualquer operação for executada, o sistema deve considerar o estado atual do arquivo, não um estado carregado apenas na inicialização.

### Concorrência e integridade

- **CA-11** — Quando duas operações de escrita concorrerem, o sistema deve preservar todas as alterações confirmadas.
- **CA-12** — Quando uma leitura ocorrer durante uma gravação, o sistema deve retornar uma versão completa do arquivo, nunca conteúdo parcial.
- **CA-13** — Quando a gravação falhar, o sistema não deve confirmar a operação e deve manter o estado anterior válido.
- **CA-14** — Quando o arquivo não existir, o sistema deve iniciar com lista vazia e criá-lo na primeira gravação bem-sucedida.

### Arquivo inválido ou inacessível

- **CA-15** — Quando o arquivo estiver vazio, o sistema deve falhar com erro legível e preservar o arquivo.
- **CA-16** — Quando o arquivo contiver JSON inválido, o sistema deve falhar com erro legível e preservar o arquivo.
- **CA-17** — Quando o arquivo tiver formato inesperado (campo ausente, status inválido, id vazio ou id duplicado), o sistema deve falhar com erro legível e preservar o arquivo.
- **CA-18** — Quando o arquivo não puder ser lido ou gravado por permissão ou erro de IO, o sistema deve falhar com erro legível e não alterar dados.
- **CA-19** — Quando ocorrer erro de arquivo na CLI, o sistema deve exibir a mensagem e manter a sessão ativa.
- **CA-20** — Quando ocorrer erro de arquivo no HTTP, o sistema deve responder com erro 5xx e não alterar o arquivo.

### Regras preservadas

- **CA-21** — Quando um título inválido for informado, o sistema deve rejeitar a criação sem gravar nada no arquivo.
- **CA-22** — Quando a conclusão de uma tarefa já concluída for solicitada, o sistema deve responder com sucesso sem duplicar ou alterar o registro persistido.
- **CA-23** — Quando um id inexistente for alvo de conclusão ou remoção, o sistema deve responder com erro de tarefa não encontrada sem alterar o arquivo.
- **CA-24** — Quando uma tarefa for criada, o identificador gerado não deve colidir com nenhum identificador já presente no arquivo.
- **CA-25** — Quando a listagem for filtrada por `open` ou `done`, o sistema deve considerar os status persistidos no arquivo.

## 5. Fora de escopo

- Banco de dados, armazenamento remoto ou sincronização em rede.
- Multiusuário, autenticação ou controle de acesso ao arquivo.
- Migração de dados antigos (não há dados persistidos da versão em memória).
- Backup automático, versionamento ou histórico do arquivo.
- Criptografia ou ofuscação do conteúdo.
- Formato diferente de JSON (YAML, SQLite etc.).
- Compactação, arquivamento ou limpeza automática de tarefas.
- Edição de título e reabertura de tarefa (já fora do escopo da 001).
- Interface web ou gráfica.
- Sincronização em tempo real por push/eventos entre processos.

## 6. Questões em aberto

1. O arquivo `data/tarefas.json` deve ser **ignorado pelo Git**? A proposta é sim, por ser dado local de execução.
2. Se o arquivo estiver inválido no início, o processo deve **recusar iniciar** ou iniciar e falhar apenas nas operações que dependem do arquivo? A proposta é iniciar e falhar por operação, com erro legível.
3. Deve haver **backup automático** antes de sobrescrever o arquivo? A proposta é não nesta feature.
4. Deve existir um **limite de tamanho** para o arquivo? A proposta é não definir limite explícito nesta feature.
5. O arquivo deve ter um **campo de versão de formato** para evolução futura? A proposta é não nesta feature.
