# notas-api

API de tarefas construída com Node.js, TypeScript e Zod. As mesmas operações estão disponíveis via **HTTP** e via **CLI interativa**, compartilhando as camadas de domínio, service e store.

## Funcionalidades

- Criar tarefa com título.
- Listar todas, abertas (`open`) ou concluídas (`done`).
- Concluir tarefa.
- Remover tarefa.
- Tarefas independentes de notas.
- Dados em memória: são descartados ao encerrar o processo.

## Tecnologias

- [Node.js](https://nodejs.org/) 24 — runtime
- [TypeScript](https://www.typescriptlang.org/) — ESM strict
- [tsx](https://github.com/esbuild-kit/tsx) — execução de TypeScript
- [zod](https://zod.dev/) — validação na fronteira
- `node:test` — testes
- `node:http` e `node:readline/promises` — HTTP e CLI sem frameworks

## Estrutura do projeto

```text
notas-api/
├── .githooks/pre-commit        # typecheck + testes antes do commit
├── .opencode/commands/         # comandos /especificar, /planejar, /tarefas, /implementar
├── AGENTS.md                   # instruções do projeto para o OpenCode
├── opencode.json               # permissões e schema
├── specs/                      # constitution + spec, plan e tasks da feature
├── src/
│   ├── app.ts                  # composição: store + service
│   ├── cli.ts                  # REPL
│   ├── index.ts                # entrada HTTP
│   ├── cli/comandos.ts         # parser e dispatcher testável
│   ├── domain/                 # tipos, schemas zod e erros
│   ├── http/                   # rotas, servidor e tradução de erros
│   ├── service/                # regras de negócio
│   ├── store/                  # interface + store in-memory
│   └── tests/                  # testes espelhando as camadas
├── package.json
└── tsconfig.json
```

## Como inicializar

```bash
npm install
npm run typecheck
```

### API HTTP

```bash
npm run dev
```

Sobe em `http://127.0.0.1:3000`.

### CLI

```bash
npm run cli
```

### Testes

```bash
npm test
```

## API HTTP

Base: `http://127.0.0.1:3000`. Corpo e respostas em JSON. Erros usam `{ "erro": "mensagem" }`.

| Método | Rota | Sucesso | Erros |
| --- | --- | --- | --- |
| `POST` | `/tarefas` | `201` + tarefa criada | `400` validação/JSON inválido; `413` corpo > 1 MB |
| `GET` | `/tarefas?status=all\|open\|done` | `200` + `{ "tarefas": [...] }` | `400` filtro inválido |
| `POST` | `/tarefas/:id/concluir` | `200` + tarefa concluída | `404` não encontrada |
| `DELETE` | `/tarefas/:id` | `204` sem corpo | `404` não encontrada |

Rota desconhecida → `404`; método não permitido em rota conhecida → `405`.

Exemplos:

```bash
curl -s -X POST http://127.0.0.1:3000/tarefas \
  -H 'Content-Type: application/json' \
  -d '{"titulo":"Comprar leite"}'

curl -s http://127.0.0.1:3000/tarefas
curl -s 'http://127.0.0.1:3000/tarefas?status=open'
curl -s -X POST http://127.0.0.1:3000/tarefas/<id>/concluir
curl -s -X DELETE http://127.0.0.1:3000/tarefas/<id>
```

## CLI

Comandos disponíveis na sessão interativa:

| Comando | Descrição |
| --- | --- |
| `criar <título>` | Cria uma tarefa com status `open`. |
| `listar [all\|open\|done]` | Lista tarefas; o padrão é `all`. |
| `concluir <id>` | Muda o status para `done` (idempotente). |
| `remover <id>` | Remove a tarefa. |
| `ajuda` | Mostra os comandos. |
| `sair` | Encerra a sessão. `Ctrl+D` também encerra. |

Exemplo:

```text
$ npm run cli
Gerenciador de tarefas. Digite "ajuda" para ver os comandos.
> criar Comprar leite
Tarefa criada: a1b2c3d4 [open] Comprar leite
> listar
[open] a1b2c3d4 Comprar leite
> concluir a1b2c3d4
Tarefa a1b2c3d4 concluída.
> sair
Até logo.
```

## Persistência

O store é in-memory. Isso significa que:

- encerrar o processo descarta todas as tarefas;
- `npm run dev` e `npm run cli` são processos separados e **não compartilham dados** entre si.

Persistência durável está fora do escopo desta feature.

## Scripts

| Script | Comando | Descrição |
| --- | --- | --- |
| `dev` | `tsx src/index.ts` | Inicia a API em `127.0.0.1:3000`. |
| `cli` | `tsx src/cli.ts` | Abre a CLI interativa. |
| `test` | `node --import tsx --test "src/**/*.test.ts"` | Executa os testes. |
| `typecheck` | `tsc --noEmit` | Valida os tipos sem gerar saída. |

## Hook de pre-commit

O hook roda `npm run typecheck` e `npm test` antes de cada commit. Na raiz do repositório `pos-ia`, habilite com:

```bash
git config core.hooksPath modulo-04-criacao-agentes-autonomos/notas-api/.githooks
```

## Pré-requisitos

- Node.js 24+
- npm

## Licença

Projeto para estudos — sem licença definida.
