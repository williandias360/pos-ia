# Plano técnico — 001 Gerenciamento de tarefas

## 1. Arquitetura

Fluxo de dependências (constitution, princípio 1):

```
src/http  ─┐
           ├─> TarefaService ─> TarefaStore (interface) ─> InMemoryTarefaStore
src/cli   ─┘
```

- HTTP e CLI são pontos de entrada equivalentes; nenhum dos dois conhece o outro.
- A CLI **não** chama HTTP: usa `TarefaService` diretamente no próprio processo.
- `src/domain` não faz IO; `src/store` não conhece zod de fronteira nem HTTP/CLI.
- Composição (wiring) fica em um único lugar (`src/app.ts`), reutilizado por `src/index.ts` e `src/cli.ts`.

### Arquivos criados

| Arquivo | Camada | Responsabilidade |
| --- | --- | --- |
| `src/domain/tarefa.ts` | domínio | Tipos `Tarefa`/`StatusTarefa`, schemas zod de título, criação e filtro. Sem IO. |
| `src/domain/erros.ts` | domínio | `TarefaNaoEncontradaError`. |
| `src/store/tarefa-store.ts` | store | Interface `TarefaStore` (contrato de persistência). |
| `src/store/in-memory-tarefa-store.ts` | store | Implementação com `Map<string, Tarefa>`; preserva ordem de inserção. |
| `src/service/tarefa-service.ts` | service | Regras: criar, listar/filtrar, concluir (idempotente), remover; geração e colisão de id. |
| `src/service/gerar-id.ts` | service | Gerador padrão de id curto (`randomBytes(4).toString('hex')`). |
| `src/app.ts` | composição | `criarServicoTarefas()`: monta store in-memory + service. |
| `src/http/erros.ts` | http | `ErroRequisicao` (400/413) e tradução de erros para status + `{ erro }`. |
| `src/http/rotas.ts` | http | Handlers das rotas; leitura/parse do corpo e query. |
| `src/http/server.ts` | http | `criarServidor(service)`: `node:http`, roteamento e 404/405. |
| `src/index.ts` | entrada HTTP | Sobe o servidor em `127.0.0.1:3000`. |
| `src/cli/comandos.ts` | cli | `executarLinha(service, linha)`: parser e dispatcher testável, sem readline. |
| `src/cli.ts` | entrada CLI | REPL com `node:readline/promises`; imprime resultado e mantém a sessão. |

Nenhum arquivo existente precisa ser alterado. Sem dependências novas (`node:http`, `node:readline/promises`, `node:crypto` e zod já disponíveis).

### Decisões estruturais

- **Validação só na fronteira** (constitution, princípio 2): HTTP e CLI aplicam os schemas zod; o service recebe dados já tipados/aparados.
- **Store devolve cópias** (`{ ...tarefa }`) para que consumidores não mutem o estado interno por referência.
- **Erros previsíveis são classes** (princípio 3): `TarefaNaoEncontradaError` no domínio; `ErroRequisicao` na borda HTTP. Zod é traduzido para 400.
- **Sem singleton global**: cada processo (HTTP ou CLI) cria seu próprio service/store. Isso é intencional e está documentado como limitação.

## 2. Modelo de dados

```ts
// src/domain/tarefa.ts
import { z } from 'zod';

export const StatusTarefaSchema = z.enum(['open', 'done']);
export type StatusTarefa = z.infer<typeof StatusTarefaSchema>;

export const TituloTarefaSchema = z
  .string({ required_error: 'título é obrigatório' })
  .trim()
  .min(1, 'título não pode ser vazio')
  .max(200, 'título deve ter no máximo 200 caracteres');

export const CriarTarefaSchema = z.object({ titulo: TituloTarefaSchema }).strict();
export type CriarTarefaInput = z.infer<typeof CriarTarefaSchema>;

export const FiltroTarefaSchema = z.enum(['all', 'open', 'done']).default('all');
export type FiltroTarefa = z.infer<typeof FiltroTarefaSchema>;

export const IdTarefaSchema = z.string().min(1, 'id é obrigatório');

export interface Tarefa {
  id: string;
  titulo: string;
  status: StatusTarefa;
}
```

```ts
// src/domain/erros.ts
export class TarefaNaoEncontradaError extends Error {
  constructor(public readonly id: string) {
    super(`tarefa não encontrada: ${id}`);
    this.name = 'TarefaNaoEncontradaError';
  }
}
```

```ts
// src/store/tarefa-store.ts
export interface TarefaStore {
  criar(tarefa: Tarefa): void;
  listar(): Tarefa[];
  buscarPorId(id: string): Tarefa | undefined;
  salvar(tarefa: Tarefa): void;
  remover(id: string): void;
}
```

```ts
// src/service/tarefa-service.ts
export class TarefaService {
  constructor(
    private readonly store: TarefaStore,
    private readonly gerarId: () => string = gerarIdCurto,
  ) {}

  criar(input: CriarTarefaInput): Tarefa;
  listar(filtro?: FiltroTarefa): Tarefa[];
  concluir(id: string): Tarefa; // idempotente se já done
  remover(id: string): void;
}
```

Regras internas do service:

- `criar`: gera id, verifica colisão com `buscarPorId` (até 10 tentativas) e grava com `status: 'open'`.
- `listar`: `all` retorna tudo; `open`/`done` filtram; a ordem é a do `Map` (inserção).
- `concluir`: inexistente → `TarefaNaoEncontradaError`; já `done` → retorna sem gravar; `open` → grava `done` e retorna.
- `remover`: inexistente → `TarefaNaoEncontradaError`; existente → remove.

## 3. Contratos

### HTTP

Base: `http://127.0.0.1:3000`. Corpo e respostas em JSON. Erros sempre no formato `{ "erro": "mensagem" }`.

| Método | Rota | Entrada | Sucesso | Erros |
| --- | --- | --- | --- | --- |
| `POST` | `/tarefas` | `{ "titulo": "Comprar leite" }` | `201` + `{ "id": "a1b2c3d4", "titulo": "Comprar leite", "status": "open" }` | `400` validação/JSON inválido; `413` corpo > 1 MB |
| `GET` | `/tarefas?status=all\|open\|done` | query opcional (padrão `all`) | `200` + `{ "tarefas": [ ... ] }` | `400` filtro inválido |
| `POST` | `/tarefas/:id/concluir` | sem corpo | `200` + tarefa com `status: "done"` | `404` não encontrada |
| `DELETE` | `/tarefas/:id` | sem corpo | `204` sem corpo | `404` não encontrada |
| qualquer | rota desconhecida | — | — | `404` `{ "erro": "rota não encontrada" }` |
| qualquer | método não suportado em rota conhecida | — | — | `405` `{ "erro": "método não permitido" }` |

Detalhes:

- Corpo máximo de 1 MB; leitura via stream com corte e `ErroRequisicao` (413).
- JSON malformado ou `Content-Type` não-JSON → `400`.
- `POST /tarefas` com campo extra → `400` (schema `.strict()`).
- Erros inesperados → `500` `{ "erro": "erro interno" }` + log no stderr, sem vazar stack.
- `GET /tarefas` sem tarefas → `200 { "tarefas": [] }`.
- Concluir duas vezes → `200` nas duas (idempotência da RF-8).

### CLI

Sessão interativa; prompt `> `. Comandos em português, um por linha. `Ctrl+D` ou `sair` encerra.

| Comando | Entrada | Saída de sucesso |
| --- | --- | --- |
| `criar <título>` | restante da linha vira título (aparado) | `Tarefa criada: <id> [open] <título>` |
| `listar [all\|open\|done]` | filtro opcional (padrão `all`) | uma linha por tarefa: `[<status>] <id> <título>`; vazio → `Nenhuma tarefa encontrada.` |
| `concluir <id>` | id | `Tarefa <id> concluída.` |
| `remover <id>` | id | `Tarefa <id> removida.` |
| `ajuda` | — | lista de comandos |
| `sair` | — | `Até logo.` e encerra |

Comportamento de erro:

- Saída `Erro: <mensagem>` no stderr e sessão continua (RF-15).
- Título ausente/inválido, filtro inválido, id ausente ou comando desconhecido → erro de uso/validação, sem encerrar.
- Linha vazia → ignorada.
- `executarLinha` retorna `{ texto, erro, encerrar }`; o REPL só imprime, o que permite testar sem readline.

## 4. Decisões e trade-offs

| Decisão | Alternativa | Por quê |
| --- | --- | --- |
| Id curto de 8 hex (`randomBytes(4)`) | UUID completo | Muito mais fácil de digitar na CLI; colisão é verificada no service. UUID seria mais seguro, porém péssimo para uso manual. |
| `POST /tarefas/:id/concluir` | `PATCH /tarefas/:id` com `{ status }` | A única transição é `open → done`; rota de ação evita abrir um update genérico (fora de escopo). Menos RESTful, mais explícito. |
| Listagem em `{ "tarefas": [...] }` | array direto | Permite evoluir metadados (ex.: total) sem quebrar o contrato. |
| Query `?status=` | `?filtro=` | `status` descreve o valor filtrado (`open`/`done`); `all` é o default. |
| Título da CLI = restante da linha | argumento entre aspas | `criar Comprar leite` funciona sem aspas; o custo é não distinguir espaços internos de separadores (irrelevante aqui). |
| Validação só na fronteira | validar de novo no service | Segue a constitution; o service é interno e recebe tipos já validados. Testes do service passam entradas válidas. |
| Store devolve cópias | devolver referências | Evita mutação acidental do estado fora do store; custo irrelevante para o volume esperado. |
| Sem dependências novas | framework HTTP / commander | Stack obrigatória usa `node:http`; `readline/promises` cobre a CLI. |

## 5. Estratégia de testes (`node:test`)

Arquivos de teste ficam em `src/tests/`, espelhando as camadas (`src/tests/domain/`, `src/tests/store/`, `src/tests/service/`, `src/tests/http/`, `src/tests/cli/`), e são executados por `npm test`. Sem mocks de HTTP: o servidor sobe em porta efêmera (`listen(0)`) e os testes usam `fetch` global.

| Arquivo | Cobertura |
| --- | --- |
| `src/tests/domain/tarefa.test.ts` | título aparado; vazio/só espaços rejeitado; 200 ok / 201 rejeitado; campo extra rejeitado; filtro aceita `all`/`open`/`done` e rejeita inválido. |
| `src/tests/store/in-memory-tarefa-store.test.ts` | criar/listar na ordem de inserção; buscar por id; salvar; remover; cópias não mutam o store. |
| `src/tests/service/tarefa-service.test.ts` | criar com id injetado; colisão de id gera novo; listar `all`/`open`/`done`; concluir `open → done`; concluir `done` é idempotente; concluir/remover inexistente lança `TarefaNaoEncontradaError`; remover some da listagem. |
| `src/tests/http/server.test.ts` | 201 na criação; 400 título inválido/JSON inválido/extra; 200 listagem e filtros; 400 filtro inválido; 200 conclusão e idempotência; 404 conclusão inexistente; 204 remoção; 404 remoção inexistente e rota desconhecida; 405 método errado. |
| `src/tests/cli/comandos.test.ts` | `criar` com espaços; `listar` default e filtros; `concluir`/`remover`; erros mantêm `encerrar: false`; `sair` retorna `encerrar: true`; linha vazia e comando desconhecido. |

Helper de teste HTTP:

```ts
async function iniciarServidorDeTeste(service: TarefaService) {
  const server = criarServidor(service);
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, fechar: () => new Promise<void>((ok) => server.close(() => ok())) };
}
```

Critério de pronto por tarefa: `npm test` e `npm run typecheck` verdes, sem desativar testes ou tipos.

## 6. Riscos e pontos que precisam de decisão humana

1. **Questões em aberto da spec**: limite de 200 caracteres, conclusão idempotente e remoção sem confirmação na CLI. O plano assume as três propostas como estão.
2. **Formato do id**: 8 caracteres hex é ótimo para digitar, mas mais curto que UUID. Se houver exigência de unicidade forte sem colisão, trocar por `randomUUID()`.
3. **Contrato HTTP**: confirmar `POST .../concluir` (em vez de `PATCH`), envelope `{ "tarefas": [...] }` e query `?status=`.
4. **Sintaxe da CLI**: nomes em português (`criar`, `listar`, `concluir`, `remover`, `sair`). Se preferir flags (`--open`), o parser muda.
5. **Isolamento entre processos**: `npm run dev` e `npm run cli` têm stores distintos. Criar via CLI não aparece no HTTP e vice-versa. Isso decorre do store in-memory e está fora de escopo na spec.
6. **Porta fixa 3000**: `src/index.ts` usará `127.0.0.1:3000`. Se a porta estiver ocupada, o processo falha; não há fallback nem configuração por env neste plano.
7. **Tipos do Node**: `@types/node` está em `^22`, enquanto a stack pede Node 24. Não deve impedir o typecheck, mas vale alinhar na tarefa de infraestrutura se aparecer divergência.
