# Tasks — 002 Persistência de tarefas em arquivo JSON

Referências: `specs/002-persistencia-em-arquivo-json-spec.md` e `specs/002-persistencia-em-arquivo-json-plan.md`.

Cada item é um commit. Nenhuma tarefa começa antes das dependências estarem verdes. Toda tarefa termina com `npm test` e `npm run typecheck` passando.

As tarefas assumem as decisões do plano, incluindo as propostas para as questões em aberto da spec. Se alguma dessas decisões mudar (por exemplo, store assíncrono em vez de síncrono), revisar o escopo de T3–T10 antes de implementar.

---

- [x] **T1 — Erros de persistência no domínio**
  - Arquivos: `src/domain/erros.ts`, `src/tests/domain/tarefa.test.ts` (estende os testes de erros já existentes).
  - Depende de: —
  - Pronto quando `src/tests/domain/tarefa.test.ts` provar: `ErroArquivoTarefasError` expõe `caminho`, `name` e mensagem; `ArquivoTarefasInvalidoError` expõe `caminho`, `motivo`, `name` e mensagem contendo ambos; `ErroIOArquivoTarefasError` expõe `caminho`, `name`, mensagem e preserva `cause` quando fornecida; `IdTarefaDuplicadoError` expõe `id`, `name` e mensagem; `TarefaNaoEncontradaError` continua com `id`, `name` e mensagem. `npm test` e `npm run typecheck` verdes.
  - Commit sugerido: `feat(domain): erros de persistência de tarefas`

- [x] **T2 — Schemas do arquivo JSON**
  - Arquivos: `src/store/arquivo-tarefas.ts`, `src/tests/store/arquivo-tarefas.test.ts`.
  - Depende de: —
  - Pronto quando `src/tests/store/arquivo-tarefas.test.ts` provar: lista vazia `[]` aceita; lista com tarefa válida aceita; objeto no topo rejeitado; item sem `id`, `titulo` ou `status` rejeitado; campo extra rejeitado (`.strict()`); `status` fora de `open`/`done` rejeitado; `id` vazio rejeitado; ids duplicados rejeitados com mensagem e path do segundo; título aparado no parse. `npm test` e `npm run typecheck` verdes.
  - Commit sugerido: `feat(store): schema do arquivo de tarefas`

- [x] **T3 — Contrato do store e semântica do in-memory**
  - Arquivos: `src/store/tarefa-store.ts`, `src/store/in-memory-tarefa-store.ts`, `src/tests/store/in-memory-tarefa-store.test.ts`.
  - Depende de: T1.
  - Pronto quando a interface `TarefaStore` documentar (sem mudar assinaturas) que `criar` lança `IdTarefaDuplicadoError` para id existente e `salvar` lança `TarefaNaoEncontradaError` para id inexistente. `InMemoryTarefaStore.criar` deve lançar `IdTarefaDuplicadoError` e não alterar a lista; `salvar` deve lançar `TarefaNaoEncontradaError` e não alterar a lista; `remover` continua idempotente. Os testes existentes continuam verdes e os novos cobrem os dois erros. `npm test` e `npm run typecheck` verdes.
  - Commit sugerido: `refactor(store): semântica estrita de criar e salvar`

- [x] **T4 — Service: retentativa de id e `salvar` estrito**
  - Arquivos: `src/service/tarefa-service.ts`, `src/tests/service/tarefa-service.test.ts`.
  - Depende de: T1, T3.
  - Pronto quando `TarefaService.criar` não usar mais `buscarPorId` para pré-checar, tentar até 10 vezes e retentar somente em `IdTarefaDuplicadoError`; o método privado `gerarIdUnico` for removido; e os testes provarem: criação normal; colisão (`store` com `a`, gerador `['a', 'b']`) cria `b`; esgotamento (gerador sempre `a`, `store` com `a`) lança o erro genérico após 10 tentativas sem alterar a lista; erro de arquivo do store (ex.: `ErroIOArquivoTarefasError`) é propagado sem retentativa; `concluir` propaga `TarefaNaoEncontradaError` lançado por `salvar` (store fake que retorna a tarefa em `buscarPorId` e lança em `salvar`). Testes da 001 continuam verdes. `npm test` e `npm run typecheck` verdes.
  - Commit sugerido: `refactor(service): retenta id duplicado e propaga salvar estrito`

- [x] **T5 — `JsonTarefaStore`: leitura, escrita atômica e CRUD**
  - Arquivos: `src/store/json-tarefa-store.ts`, `src/tests/store/json-tarefa-store.test.ts`.
  - Depende de: T1, T2, T3.
  - Pronto quando `src/tests/store/json-tarefa-store.test.ts` provar: `CAMINHO_PADRAO_ARQUIVO_TAREFAS` é absoluto e termina em `data/tarefas.json`; `listar`/`buscarPorId` com arquivo ausente retornam `[]`/`undefined` sem criar `data/` nem o arquivo; `criar` cria `data/` e o arquivo, grava lista JSON com 2 espaços e newline final e preserva a ordem de criação; nova instância do store com o mesmo caminho lê o estado persistido; `salvar` persiste o status e lança `TarefaNaoEncontradaError` para id inexistente sem alterar o arquivo; `remover` persiste e é no-op para id inexistente sem regravar; `criar` com id duplicado lança `IdTarefaDuplicadoError` e preserva o arquivo; arquivo vazio, JSON inválido, objeto no topo, item inválido e id duplicado lançam `ArquivoTarefasInvalidoError` e preservam o conteúdo; erro de IO (ex.: caminho que é diretório) lança `ErroIOArquivoTarefasError` sem alterar dados; `listar`/`buscarPorId` devolvem cópias; a escrita usa temporário + `rename`, não deixa `*.tmp-*` após sucesso e mantém o arquivo existente quando a operação falha. `npm test` e `npm run typecheck` verdes.
  - Observação: o lock entre processos entra na T6; esta tarefa entrega o store funcional em um único processo.
  - Commit sugerido: `feat(store): store JSON com escrita atômica`

- [x] **T6 — Lock entre processos e concorrência**
  - Arquivos: `src/store/json-tarefa-store.ts`, `src/tests/store/json-tarefa-store.test.ts`, `src/tests/store/json-tarefa-store-concorrencia.test.ts`, `src/tests/store/fixtures/criar-tarefas.ts`.
  - Depende de: T5.
  - Pronto quando toda mutação adquirir `data/tarefas.json.lock` antes de ler e liberar no `finally`, inclusive em erro; lock obsoleto (PID morto ou mtime acima do limite) for removido e a operação prosseguir; lock de processo vivo fizer a operação esperar e o timeout lançar `ErroIOArquivoTarefasError` com mensagem legível; os tempos do lock forem configuráveis no construtor (defaults: 5 s de espera, 10 ms de intervalo, 10 s de idade para lock obsoleto) para testes determinísticos; e `src/tests/store/json-tarefa-store-concorrencia.test.ts` provar que dois processos filhos criam 20 tarefas cada no mesmo arquivo e, ao final, existem 40 tarefas, 40 ids únicos e todos os prefixos presentes, sem perda. `npm test` e `npm run typecheck` verdes.
  - Commit sugerido: `feat(store): lock entre processos para o arquivo de tarefas`

- [x] **T7 — Composição em `src/app.ts`**
  - Arquivos: `src/app.ts`, `src/tests/app.test.ts`.
  - Depende de: T4, T5. (T6 pode ser concluída antes ou depois; a ordem sugerida é antes, para deixar o store completo.)
  - Pronto quando `criarServicoTarefas()` sem argumentos usar `JsonTarefaStore` com o caminho padrão; `criarServicoTarefas({ caminhoArquivo })` usar o caminho informado; `criarServicoTarefas({ store })` usar o store injetado; e, quando ambos forem passados, `store` tiver precedência. `src/tests/app.test.ts` deve provar: dois serviços com o mesmo caminho compartilham dados; caminhos distintos isolam; store injetado tem precedência; nenhum teste usa o `data/tarefas.json` real. Testes de composição da 001 atualizados. `npm test` e `npm run typecheck` verdes.
  - Commit sugerido: `feat(app): compõe serviço com store JSON`

- [x] **T8 — HTTP: tradução de erros de arquivo e persistência**
  - Arquivos: `src/http/erros.ts`, `src/tests/http/server.test.ts`.
  - Depende de: T7.
  - Pronto quando `responderErro` traduzir `ErroArquivoTarefasError` para `500` com `{ "erro": "falha ao acessar o armazenamento de tarefas" }`, registrar o detalhe no stderr e não expor o caminho absoluto. `src/tests/http/server.test.ts` deve continuar verde usando store in-memory ou arquivo temporário (nunca o real) e cobrir: criar via HTTP, subir novo servidor com o mesmo caminho e ver a tarefa; arquivo inválido → `GET` e `POST` retornam `500` com a mensagem genérica e o arquivo permanece inalterado; erro de IO → `500`. `npm test` e `npm run typecheck` verdes.
  - Commit sugerido: `feat(http): traduz erros de arquivo e cobre persistência`

- [x] **T9 — CLI: erros de arquivo e integração CLI/API**
  - Arquivos: `src/tests/cli/comandos.test.ts`, `src/tests/service/persistencia.test.ts` (novo).
  - Depende de: T5, T7.
  - Pronto quando `src/tests/cli/comandos.test.ts` provar que `executarLinha` com um `JsonTarefaStore` apontando para arquivo inválido retorna `erro: true`, `encerrar: false` e mensagem legível para `listar` e `criar`, sem alterar o arquivo; e `src/tests/service/persistencia.test.ts` provar, com duas instâncias de `TarefaService`/`JsonTarefaStore` no mesmo caminho (simulando CLI e API): criar em A → listar em B; concluir em B → listar em A com `done`; remover em A → B não vê; nova instância após “reinício” vê o estado persistido. Testes CLI existentes continuam verdes. `npm test` e `npm run typecheck` verdes.
  - Observação: não é necessário alterar `src/cli/comandos.ts`; o `catch` genérico já transforma os novos erros em `Erro: <mensagem>` com `encerrar: false`.
  - Commit sugerido: `test(cli): cobre persistência e erros de arquivo`

- [x] **T10 — `.gitignore`, README e verificação final**
  - Arquivos: `.gitignore` (na raiz de `notas-api`), `README.md`.
  - Depende de: T6, T8, T9.
  - Pronto quando `.gitignore` ignorar `data/` e `git check-ignore data/tarefas.json` confirmar; o README documentar o caminho `data/tarefas.json`, o compartilhamento CLI/API, a persistência entre sessões, a escrita atômica e o lock (em resumo), o comportamento com arquivo inválido e o fato de os dados serem locais e ignorados pelo Git; o README não afirmar mais que os dados são apenas in-memory e os exemplos estiverem atualizados. Executar o smoke manual do plano (seção 5.4): API cria → CLI vê; CLI cria → API vê; reinício da API mantém as tarefas; arquivo inválido → HTTP `500` e CLI mostra erro com a sessão ativa; limpar `data/` ao final. `npm test` e `npm run typecheck` verdes; nenhum teste tocou o `data/tarefas.json` real. Se o smoke revelar falha, corrigir em commit separado antes de marcar a tarefa como pronta.
  - Commit sugerido: `docs: documenta persistência em arquivo JSON`
