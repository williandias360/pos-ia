# Tasks — 001 Gerenciamento de tarefas

Referências: `specs/001-gerenciamento-de-tarefas-spec.md` e `specs/001-gerenciamento-de-tarefas-plan.md`.

Cada item é um commit. Nenhuma tarefa começa antes das dependências estarem verdes. Toda tarefa termina com `npm test` e `npm run typecheck` passando.

- [x] **T1 — Domínio de tarefas**
  - Arquivos: `src/domain/tarefa.ts`, `src/domain/erros.ts`, `src/tests/domain/tarefa.test.ts`.
  - Depende de: —
  - Pronto quando `src/tests/domain/tarefa.test.ts` provar: título é aparado; vazio/só espaços é rejeitado; 200 caracteres aceito e 201 rejeitado; campo extra rejeitado; filtro assume `all` por padrão, aceita `open`/`done` e rejeita valor inválido; `TarefaNaoEncontradaError` expõe `id`, `name` e mensagem. `npm test` e `npm run typecheck` verdes.
  - Commit sugerido: `feat(domain): tipos, schemas e erros de tarefa`

- [x] **T2 — Store in-memory**
  - Arquivos: `src/store/tarefa-store.ts`, `src/store/in-memory-tarefa-store.ts`, `src/tests/store/in-memory-tarefa-store.test.ts`.
  - Depende de: T1.
  - Pronto quando `src/tests/store/in-memory-tarefa-store.test.ts` provar: criar/listar preserva a ordem de inserção; buscar por id existente e inexistente; salvar substitui; remover exclui; `listar` devolve novo array e cópias (mutar o retorno não altera o store). `npm test` e `npm run typecheck` verdes.
  - Commit sugerido: `feat(store): store in-memory de tarefas`

- [x] **T3 — Serviço de tarefas e composição**
  - Arquivos: `src/service/gerar-id.ts`, `src/service/tarefa-service.ts`, `src/tests/service/tarefa-service.test.ts`, `src/app.ts`, `src/tests/app.test.ts`.
  - Depende de: T1, T2.
  - Pronto quando `src/tests/service/tarefa-service.test.ts` provar: criar grava `status: "open"` com o id gerado; colisão de id gera novo id; listar `all`/`open`/`done` na ordem de criação; concluir `open → done`; concluir `done` é idempotente; concluir/remover id inexistente lança `TarefaNaoEncontradaError`; remover exclui da listagem. `src/tests/app.test.ts` prova que duas chamadas de `criarServicoTarefas()` têm stores isolados. `npm test` e `npm run typecheck` verdes.
  - Commit sugerido: `feat(service): regras de gerenciamento de tarefas`

- [x] **T4 — Camada HTTP**
  - Arquivos: `src/http/erros.ts`, `src/http/rotas.ts`, `src/http/server.ts`, `src/tests/http/server.test.ts`.
  - Depende de: T3.
  - Pronto quando `src/tests/http/server.test.ts` (servidor real em `listen(0)` + `fetch`) provar: `POST /tarefas` 201 com título aparado; 400 para título vazio, acima de 200, campo extra e JSON malformado; 413 para corpo acima de 1 MB; `GET /tarefas` 200 com `{ tarefas }` e filtros `all`/`open`/`done`; 400 para filtro inválido; `POST /tarefas/:id/concluir` 200 e idempotente; 404 para id inexistente; `DELETE /tarefas/:id` 204 e 404 para id inexistente; 404 para rota desconhecida; 405 para método não permitido; 500 para erro inesperado sem vazar stack. `npm test` e `npm run typecheck` verdes.
  - Commit sugerido: `feat(http): rotas de tarefas`

- [x] **T5 — Entrada HTTP**
  - Arquivos: `src/index.ts`.
  - Depende de: T4.
  - Pronto quando `npm run dev` subir em `127.0.0.1:3000` e um smoke manual com `curl` confirmar criação (`201`), listagem (`200`) e conclusão (`200`). `npm run typecheck` verde.
  - Commit sugerido: `feat(http): sobe servidor na porta 3000`

- [x] **T6 — Comandos da CLI**
  - Arquivos: `src/cli/comandos.ts`, `src/tests/cli/comandos.test.ts`.
  - Depende de: T3.
  - Pronto quando `src/tests/cli/comandos.test.ts` provar: `criar` aceita título com espaços; `listar` usa `all` por padrão e aceita `open`/`done`; `concluir` e `remover` funcionam por id; título ausente, filtro inválido, id ausente e comando desconhecido retornam erro sem `encerrar`; linha vazia é ignorada; `ajuda` lista os comandos; `sair` retorna `encerrar: true`. `npm test` e `npm run typecheck` verdes.
  - Commit sugerido: `feat(cli): comandos de tarefas`

- [x] **T7 — REPL da CLI**
  - Arquivos: `src/cli.ts`.
  - Depende de: T6.
  - Pronto quando `npm run cli` abrir o prompt e um smoke manual confirmar, na mesma sessão: criar, listar, concluir e remover; erro mantém a sessão ativa; `sair` e `Ctrl+D` encerram. `npm run typecheck` verde.
  - Commit sugerido: `feat(cli): sessão interativa de tarefas`

- [x] **T8 — Documentação e verificação final**
  - Arquivos: `README.md`.
  - Depende de: T5, T7.
  - Pronto quando o README não afirmar mais que `src/` está vazio e documentar: como rodar API/CLI/testes, rotas HTTP, comandos da CLI e a limitação de dados in-memory. `npm test` e `npm run typecheck` verdes na árvore completa.
  - Commit sugerido: `docs: documenta API e CLI de tarefas`
