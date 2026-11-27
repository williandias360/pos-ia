# Plano técnico — 002 Persistência de tarefas em arquivo JSON

Referências: `specs/002-persistencia-em-arquivo-json-spec.md` e `specs/constitution.md`.

## 1. Arquitetura

### 1.1 Fluxo de dependências

```
src/http  ─┐
           ├─> TarefaService ─> TarefaStore (interface) ─> JsonTarefaStore ─> data/tarefas.json
src/cli   ─┘                                              └─> InMemoryTarefaStore (testes)
```

- HTTP e CLI continuam sendo pontos de entrada equivalentes; nenhum conhece o outro.
- A CLI continua chamando `TarefaService` diretamente, sem passar por HTTP.
- `src/domain` permanece sem IO. O acesso ao arquivo fica inteiramente em `src/store`.
- A validação do conteúdo do arquivo é uma validação de fronteira (o arquivo é entrada externa), feita com zod no store.
- O store é **sem estado em memória**: guarda apenas o caminho e relê o arquivo a cada operação. Isso atende RF-6/CA-10 sem cache.
- A interface `TarefaStore` permanece **síncrona**. A persistência usa `node:fs` síncrono para não propagar `async/await` por service, HTTP, CLI e todos os testes da 001. O trade-off está na seção 4.

### 1.2 Arquivos criados

| Arquivo | Camada | Responsabilidade |
| --- | --- | --- |
| `src/store/arquivo-tarefas.ts` | store | Schemas zod do formato persistido (`TarefaPersistidaSchema`, `ArquivoTarefasSchema`) e validação de ids duplicados. Sem IO. |
| `src/store/json-tarefa-store.ts` | store | `JsonTarefaStore`: leitura, escrita atômica, lock entre processos, caminho padrão e tradução de falhas de arquivo. |
| `src/tests/store/arquivo-tarefas.test.ts` | testes | Formato aceito/rejeitado: lista vazia, item inválido, status inválido, id vazio, id duplicado, campo extra. |
| `src/tests/store/json-tarefa-store.test.ts` | testes | CRUD persistido, ausência de arquivo, ordem, cópias, arquivo vazio/inválido, erros de IO, lock obsoleto. |
| `src/tests/store/json-tarefa-store-concorrencia.test.ts` | testes | Dois processos criando tarefas no mesmo arquivo sem perder alterações. |
| `src/tests/store/fixtures/criar-tarefas.ts` | testes | Processo filho usado pelo teste de concorrência (não é `*.test.ts`). |
| `src/tests/service/persistencia.test.ts` | testes | Duas instâncias de service/store compartilhando o mesmo arquivo, simulando CLI e API. |
| `.gitignore` (na raiz de `notas-api`) | infra | Ignora `data/` (dados locais de execução). |

### 1.3 Arquivos alterados

| Arquivo | Camada | Alteração |
| --- | --- | --- |
| `src/domain/erros.ts` | domínio | Novas classes: `ErroArquivoTarefasError` (base), `ArquivoTarefasInvalidoError`, `ErroIOArquivoTarefasError`, `IdTarefaDuplicadoError`. |
| `src/store/tarefa-store.ts` | store | Documenta a semântica de erro de `criar` (id duplicado) e `salvar` (id inexistente). Assinaturas continuam síncronas. |
| `src/store/in-memory-tarefa-store.ts` | store | `criar` rejeita id duplicado; `salvar` passa a exigir id existente; `remover` continua idempotente. |
| `src/service/tarefa-service.ts` | service | `criar` deixa de pré-checar com `buscarPorId` e retenta quando o store lança `IdTarefaDuplicadoError`. |
| `src/app.ts` | composição | Passa a montar `JsonTarefaStore` por padrão e aceita `store` ou `caminhoArquivo` para testes. |
| `src/http/erros.ts` | http | Traduz erros de arquivo para `500` com mensagem genérica e log no stderr, sem vazar caminho absoluto. |
| `src/tests/store/in-memory-tarefa-store.test.ts` | testes | Cobre `criar` com id duplicado e `salvar` com id inexistente, alinhando o in-memory ao contrato do store. |
| `src/tests/service/tarefa-service.test.ts` | testes | Ajustes para a nova semântica de `criar`/`salvar`; cobertura de retentativa por id duplicado. |
| `src/tests/http/server.test.ts` | testes | Usa arquivo temporário por teste; cobre persistência entre reinícios e erro `500` de armazenamento. |
| `src/tests/cli/comandos.test.ts` | testes | Cobre erro de arquivo mantendo a sessão e persistência entre instâncias. |
| `src/tests/app.test.ts` | testes | Composição com caminho temporário; serviços com o mesmo caminho compartilham dados; caminhos distintos isolam. |
| `README.md` | docs | Documenta `data/tarefas.json`, compartilhamento CLI/API, concorrência e limitações. |

### 1.4 Arquivos que não mudam

- `src/domain/tarefa.ts`: tipos e schemas da 001 permanecem; o schema do arquivo fica em `src/store/arquivo-tarefas.ts`.
- `src/http/rotas.ts`, `src/http/server.ts`: rotas e servidor continuam iguais; só a tradução de erros muda.
- `src/cli/comandos.ts`, `src/cli.ts`, `src/index.ts`: o `catch` genérico da CLI já exibe `erro.message` e mantém a sessão; HTTP já delega ao `responderErro`.
- `src/service/gerar-id.ts`: geração de id continua igual.
- `package.json`: nenhuma dependência nova.

### 1.5 Caminho do arquivo

O caminho padrão é resolvido a partir do próprio módulo, não do diretório de trabalho:

```ts
// src/store/json-tarefa-store.ts
export const CAMINHO_PADRAO_ARQUIVO_TAREFAS = fileURLToPath(
  new URL('../../data/tarefas.json', import.meta.url),
);
```

- Em `src/store/json-tarefa-store.ts`, `../../data` aponta para a raiz de `notas-api`.
- Em `dist/store/json-tarefa-store.js`, o mesmo `../../data` também aponta para a raiz.
- `npm run dev` e `npm run cli` partem de caminhos diferentes de cwd, mas usam o mesmo caminho absoluto (RF-1).
- O construtor aceita um caminho alternativo apenas para testes: `new JsonTarefaStore(caminho)`.

### 1.6 Operação de leitura (`listar` / `buscarPorId`)

Leituras **não** adquirem lock, porque a escrita nunca altera o arquivo no lugar (ver 1.7). O fluxo é:

1. `readFileSync(caminho, 'utf8')`.
2. `ENOENT` → estado vazio (`[]` ou `undefined`), sem criar arquivo (RF-10).
3. Conteúdo vazio ou só espaços → `ArquivoTarefasInvalidoError` com motivo `arquivo vazio` (CA-15).
4. `JSON.parse` falha → `ArquivoTarefasInvalidoError` com motivo `JSON inválido` (CA-16).
5. `ArquivoTarefasSchema.safeParse` falha → `ArquivoTarefasInvalidoError` com a primeira mensagem (CA-17).
6. Qualquer outro erro de IO (`EACCES`, `EISDIR` etc.) → `ErroIOArquivoTarefasError` (CA-18).
7. Retorna uma lista nova de objetos novos; mutações do chamador não afetam o arquivo.

Uma leitura concorrente com uma gravação vê o arquivo antigo ou o novo, nunca um conteúdo parcial, porque a troca é feita por `rename` atômico (CA-12).

### 1.7 Operação de escrita (`criar` / `salvar` / `remover`)

Toda mutação é uma transação read-modify-write dentro de um lock exclusivo entre processos:

1. `mkdirSync(dirname(caminho), { recursive: true })` para permitir o lock e a gravação.
2. Adquire `data/tarefas.json.lock` com `openSync(lock, 'wx')`.
   - `EEXIST` → verifica se o lock está obsoleto (seção 6.2); se não, espera 10 ms e tenta de novo.
   - Espera máxima de 5 s; ao estourar, lança `ErroIOArquivoTarefasError` com mensagem legível.
3. Lê e valida o arquivo com o mesmo fluxo de 1.6 (`ENOENT` → `[]`).
4. Aplica a mutação no snapshot em memória:
   - `criar`: rejeita id já presente com `IdTarefaDuplicadoError`; senão acrescenta ao final.
   - `salvar`: exige id presente; senão lança `TarefaNaoEncontradaError`; substitui no mesmo índice.
   - `remover`: filtra o id; id inexistente é no-op.
5. Valida o snapshot com `ArquivoTarefasSchema.safeParse` antes de serializar. Se falhar, lança `ErroIOArquivoTarefasError` com motivo `dados inválidos` (não grava e preserva o arquivo); não deixa um `ZodError` escapar para a borda HTTP como se fosse erro de entrada.
6. Se a mutação alterou o snapshot, grava em arquivo temporário no mesmo diretório e faz `renameSync(temp, caminho)`. Mutação no-op (ex.: `remover` de id inexistente) não regrava o arquivo.
7. Remove o lock no `finally`.

Propriedades:

- **Nenhuma alteração confirmada se perde (RF-7/CA-11):** duas mutações concorrentes são serializadas pelo lock; a segunda lê o resultado da primeira.
- **Leitura nunca vê conteúdo parcial (RF-8/CA-12):** o arquivo principal só é trocado por `rename` atômico no mesmo sistema de arquivos; nunca é escrito no lugar.
- **Falha de gravação preserva o estado anterior (RF-9/CA-13):** se a escrita do temporário falhar, o arquivo principal não é tocado; se o `rename` falhar, o principal também permanece. O temporário é removido em best-effort.
- **Sucesso só depois da persistência (RF-19):** os métodos só retornam depois que o `rename` conclui.
- **Ordem de criação preservada (RF-16):** `criar` faz `push`; `salvar` substitui no índice; `remover` filtra preservando a ordem relativa.

### 1.8 Composição e inicialização

```ts
// src/app.ts
export interface OpcoesServicoTarefas {
  store?: TarefaStore;
  caminhoArquivo?: string;
}

export function criarServicoTarefas(opcoes: OpcoesServicoTarefas = {}): TarefaService {
  const store = opcoes.store ?? new JsonTarefaStore(opcoes.caminhoArquivo);
  return new TarefaService(store);
}
```

- `src/index.ts` e `src/cli.ts` continuam chamando `criarServicoTarefas()` sem argumentos.
- A construção **não** lê nem valida o arquivo. Arquivo inválido não impede o processo de subir; a falha acontece na primeira operação que depende do arquivo (proposta da questão 2 da spec).
- Testes injetam `store` in-memory ou `caminhoArquivo` temporário. Nenhum teste usa o `data/tarefas.json` real.

## 2. Modelo de dados

### 2.1 Formato do arquivo

Lista JSON pura, sem envelope e sem campo de versão (proposta da questão 5 da spec). Ordem do array = ordem de criação.

```json
[
  {
    "id": "a1b2c3d4",
    "titulo": "Comprar leite",
    "status": "open"
  },
  {
    "id": "e5f6a7b8",
    "titulo": "Pagar conta",
    "status": "done"
  }
]
```

- UTF-8, indentação de 2 espaços e newline final (legível e diff-friendly).
- Lista vazia `[]` é válida.
- Arquivo vazio, JSON inválido, objeto no topo, item com campo ausente/extra, status inválido, id vazio ou id duplicado são inválidos.

### 2.2 Schemas zod

```ts
// src/store/arquivo-tarefas.ts
import { z } from 'zod';
import {
  IdTarefaSchema,
  StatusTarefaSchema,
  TituloTarefaSchema,
} from '../domain/tarefa.js';

export const TarefaPersistidaSchema = z
  .object({
    id: IdTarefaSchema,
    titulo: TituloTarefaSchema,
    status: StatusTarefaSchema,
  })
  .strict();

export const ArquivoTarefasSchema = z
  .array(TarefaPersistidaSchema)
  .superRefine((tarefas, ctx) => {
    const vistos = new Set<string>();
    tarefas.forEach((tarefa, indice) => {
      if (vistos.has(tarefa.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [indice, 'id'],
          message: `id duplicado no arquivo: ${tarefa.id}`,
        });
      }
      vistos.add(tarefa.id);
    });
  });

export type ArquivoTarefas = z.infer<typeof ArquivoTarefasSchema>;
```

Observações:

- `TituloTarefaSchema` apara o título. Um arquivo editado manualmente com espaços nas pontas é aceito e normalizado em memória; a próxima gravação persiste a forma aparada.
- `.strict()` rejeita campos extras. Isso protege contra formato inesperado, mas qualquer campo novo no futuro exigirá mudança de schema (sem campo de versão nesta feature).
- `IdTarefaSchema` (`z.string().min(1)`) aceita qualquer id não vazio; a unicidade é garantida pelo `superRefine`.

### 2.3 Erros

```ts
// src/domain/erros.ts (adições)
export class ErroArquivoTarefasError extends Error {
  constructor(
    message: string,
    public readonly caminho: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'ErroArquivoTarefasError';
  }
}

export class ArquivoTarefasInvalidoError extends ErroArquivoTarefasError {
  constructor(caminho: string, public readonly motivo: string) {
    super(`arquivo de tarefas inválido em ${caminho}: ${motivo}`, caminho);
    this.name = 'ArquivoTarefasInvalidoError';
  }
}

export class ErroIOArquivoTarefasError extends ErroArquivoTarefasError {
  constructor(caminho: string, motivo: string, options?: ErrorOptions) {
    super(`falha ao acessar o arquivo de tarefas em ${caminho}: ${motivo}`, caminho, options);
    this.name = 'ErroIOArquivoTarefasError';
  }
}

export class IdTarefaDuplicadoError extends Error {
  constructor(public readonly id: string) {
    super(`id de tarefa já existe: ${id}`);
    this.name = 'IdTarefaDuplicadoError';
  }
}
```

- `TarefaNaoEncontradaError` continua em `src/domain/erros.ts` e passa a ser lançado também por `salvar` quando o id não existe.
- A base `ErroArquivoTarefasError` permite que a borda HTTP traduza os dois erros de arquivo em um único ramo.
- Mensagens incluem o caminho e um motivo curto; nunca incluem stack. A CLI pode exibir o caminho (usuário local); o HTTP não.

### 2.4 Interface do store

```ts
// src/store/tarefa-store.ts
export interface TarefaStore {
  /** Lança IdTarefaDuplicadoError se o id já existir. */
  criar(tarefa: Tarefa): void;
  listar(): Tarefa[];
  buscarPorId(id: string): Tarefa | undefined;
  /** Atualiza uma tarefa existente; lança TarefaNaoEncontradaError se o id não existir. */
  salvar(tarefa: Tarefa): void;
  /** Idempotente: remover id inexistente não é erro. */
  remover(id: string): void;
}
```

A assinatura é a mesma da 001; mudam apenas as garantias de erro documentadas.

### 2.5 Mudanças no service e no store in-memory

`TarefaService.criar` passa a confiar na rejeição do store, que é atômica com a gravação:

```ts
criar(input: CriarTarefaInput): Tarefa {
  for (let tentativa = 0; tentativa < TENTATIVAS_ID; tentativa++) {
    const tarefa: Tarefa = {
      id: this.gerarId(),
      titulo: input.titulo,
      status: 'open',
    };

    try {
      this.store.criar(tarefa);
      return tarefa;
    } catch (erro) {
      if (erro instanceof IdTarefaDuplicadoError) {
        continue;
      }
      throw erro;
    }
  }

  throw new Error('não foi possível gerar um id único para a tarefa');
}
```

- A pré-checagem `buscarPorId` sai; a checagem e a gravação acontecem sob o mesmo lock no store.
- O método privado `gerarIdUnico` é removido; o laço de `criar` assume a retentativa.
- `concluir` e `remover` permanecem iguais. Se uma tarefa for removida por outro processo entre o `buscarPorId` e o `salvar`, o `salvar` estrito lança `TarefaNaoEncontradaError` em vez de ressuscitar a tarefa.
- `InMemoryTarefaStore.criar` passa a lançar `IdTarefaDuplicadoError` e `salvar` a lançar `TarefaNaoEncontradaError`, mantendo a mesma semântica nos testes.

## 3. Contratos

### 3.1 HTTP

Rotas, métodos e formatos de sucesso **não mudam**. O que muda é o comportamento em falha de armazenamento.

| Método | Rota | Entrada | Sucesso | Erros |
| --- | --- | --- | --- | --- |
| `POST` | `/tarefas` | `{ "titulo": "Comprar leite" }` | `201` + tarefa criada | `400` validação/JSON; `413` corpo > 1 MB; `500` falha de arquivo |
| `GET` | `/tarefas?status=all\|open\|done` | query opcional | `200` + `{ "tarefas": [...] }` | `400` filtro inválido; `500` falha de arquivo |
| `POST` | `/tarefas/:id/concluir` | sem corpo | `200` + tarefa `done` | `404` não encontrada; `500` falha de arquivo |
| `DELETE` | `/tarefas/:id` | sem corpo | `204` sem corpo | `404` não encontrada; `500` falha de arquivo |

- `responderErro` ganha um ramo antes do `500` genérico:

```ts
if (erro instanceof ErroArquivoTarefasError) {
  console.error(erro); // detalhe e caminho ficam no log do servidor
  enviarJson(res, 500, { erro: 'falha ao acessar o armazenamento de tarefas' });
  return;
}
```

- `500` genérico continua para erros inesperados (`{ erro: 'erro interno' }`), sem stack.
- A resposta HTTP não expõe o caminho absoluto do arquivo.
- Erros de arquivo não alteram o arquivo (garantido pelo store).

### 3.2 CLI

Comandos, sintaxe e mensagens de sucesso **não mudam**.

| Comando | Entrada | Saída de sucesso |
| --- | --- | --- |
| `criar <título>` | restante da linha (aparado) | `Tarefa criada: <id> [open] <título>` |
| `listar [all\|open\|done]` | filtro opcional | uma linha por tarefa; vazio → `Nenhuma tarefa encontrada.` |
| `concluir <id>` | id | `Tarefa <id> concluída.` |
| `remover <id>` | id | `Tarefa <id> removida.` |
| `ajuda` | — | lista de comandos |
| `sair` | — | `Até logo.` e encerra |

- Erro de arquivo: `Erro: <mensagem>` no stderr, `erro: true`, `encerrar: false`; a sessão continua (RF-17/CA-19).
- O `catch` genérico de `executarLinha` já faz isso; não é necessário alterar `src/cli/comandos.ts`.
- Cada comando lê o estado atual do arquivo, então alterações feitas pela API aparecem no comando seguinte (RF-5/CA-6 a CA-9).

### 3.3 Arquivo

| Aspecto | Contrato |
| --- | --- |
| Caminho | `data/tarefas.json` na raiz de `notas-api`, independente do cwd. |
| Formato | Lista JSON de `{ id, titulo, status }`, sem envelope/versão. |
| Codificação | UTF-8; 2 espaços; newline final. |
| Ausente | Estado vazio; criado na primeira gravação. |
| Vazio/inválido | Erro legível; conteúdo preservado. |
| Escrita | Temporário no mesmo diretório + `rename` atômico. |
| Concorrência | Lock `data/tarefas.json.lock`; escrita serializada; leitura lock-free. |
| Arquivos auxiliares | `*.lock` e `*.tmp-*` em `data/`, ignorados pelo Git. |

## 4. Decisões e trade-offs

| Decisão | Alternativa | Por quê / trade-off |
| --- | --- | --- |
| Store **síncrono** com `node:fs` síncrono | Tornar `TarefaStore`/`TarefaService` async | Mantém intactos os contratos da 001 e evita mudanças em HTTP, CLI e todos os testes. O custo é bloquear o event loop durante IO e espera de lock. Para arquivo pequeno e uso local, o bloqueio é curto; se o volume crescer, migrar para async é o caminho. |
| Lock por arquivo `open(..., 'wx')` + espera com `Atomics.wait` | Falhar imediatamente se o lock existir; usar dependência externa | Espera com retry atende “nenhuma alteração se perde” sem recusar operações legítimas. `Atomics.wait` bloqueia a thread por até 10 ms por tentativa; é aceitável no contexto local. |
| `rename` atômico a partir de temporário no mesmo diretório | Escrever direto no arquivo | Garante que leitores nunca vejam JSON parcial e que uma falha de escrita preserve o estado anterior. Custo: arquivo temporário pode sobrar em crash; é ignorado e pode ser limpo depois. |
| Leitura sem lock | Lock também nas leituras | O `rename` já garante visão consistente; evitar lock reduz contenção e mantém `listar` barato. |
| `salvar` estrito (exige id existente) | Upsert como no store in-memory original | Evita ressuscitar uma tarefa removida concorrentemente. Custo: a semântica do store muda e o in-memory precisa acompanhar. |
| `criar` rejeita id duplicado e o service retenta | Service só pré-checa com `buscarPorId` | A checagem e a gravação ficam sob o mesmo lock, eliminando a corrida entre processos (RF-14/CA-24). Custo: nova classe de erro e retentativa no service. |
| Schema do arquivo `.strict()` e sem versão | Schema tolerante / campo `versao` | Detecta cedo formato inesperado e ids duplicados. Custo: evolução futura do formato exige mudança explícita e possível migração. |
| Erro HTTP genérico + log detalhado | Devolver a mensagem detalhada no JSON | Evita vazar caminho absoluto e detalhes internos. O log do servidor mantém a diagnosticabilidade. Alternativa: `503` para IO e `500` para corrupção; a spec só exige 5xx. |
| Caminho via `import.meta.url` | `process.cwd()` ou variável de ambiente | Cumpre RF-1 mesmo com cwd diferente e não adiciona configuração fora de escopo. Custo: mover o módulo quebra o caminho; o teste do caminho padrão protege. |
| `.gitignore` com `data/` | Versionar o arquivo ou ignorar no `.gitignore` raiz | Dados de execução não devem entrar no repositório. Custo: clone novo começa vazio. Ignorar no `.gitignore` raiz seria amplo demais para o monorepo. |
| Sem dependências novas | `proper-lockfile`, `write-file-atomic` etc. | Mantém a stack obrigatória e o projeto pequeno. Custo: implementar lock e escrita atômica manualmente, com os riscos da seção 6. |

## 5. Estratégia de testes (`node:test`)

Regra de ouro: **nenhum teste pode ler ou gravar o `data/tarefas.json` real**. Todo teste que toca persistência usa `mkdtemp` em `os.tmpdir()` e injeta o caminho. Testes que só exercitam regras continuam com `InMemoryTarefaStore`.

### 5.1 Arquivos de teste

| Arquivo | Cobertura |
| --- | --- |
| `src/tests/store/arquivo-tarefas.test.ts` | Lista vazia aceita; item válido aceito; objeto no topo rejeitado; campo ausente/extra rejeitado; status inválido; id vazio; id duplicado; título aparado. |
| `src/tests/store/json-tarefa-store.test.ts` | Arquivo ausente → `listar` vazio e nada criado; `criar` cria `data/` e o arquivo; `listar`/`buscarPorId` na ordem; `salvar` persiste status; `remover` persiste; nova instância do store enxerga o estado (reinício); `criar` duplicado lança `IdTarefaDuplicadoError` e preserva o arquivo; `salvar` inexistente lança `TarefaNaoEncontradaError`; `remover` inexistente é no-op; listas/objetos retornados são cópias; arquivo vazio, JSON inválido, formato inesperado e id duplicado lançam `ArquivoTarefasInvalidoError` sem alterar o arquivo; erro de IO (ex.: caminho que é diretório) lança `ErroIOArquivoTarefasError`; lock obsoleto é removido; caminho padrão é absoluto e termina em `data/tarefas.json`. |
| `src/tests/store/json-tarefa-store-concorrencia.test.ts` | Dois processos filhos criam N tarefas cada no mesmo arquivo; ao final, todas as 2N estão presentes, sem duplicatas e sem perda. |
| `src/tests/store/in-memory-tarefa-store.test.ts` | Mantém os casos da 001; adiciona `criar` com id duplicado (`IdTarefaDuplicadoError`) e `salvar` com id inexistente (`TarefaNaoEncontradaError`). |
| `src/tests/service/persistencia.test.ts` | Duas instâncias de `TarefaService`/`JsonTarefaStore` com o mesmo caminho (simulando CLI e API): criar em A → listar em B; concluir em B → listar em A com `done`; remover em A → B não vê; nova instância após “reinício” vê o estado. |
| `src/tests/service/tarefa-service.test.ts` | Mantém os casos da 001; adiciona retentativa quando o store rejeita id duplicado; confirma que `salvar` estrito não ressuscita tarefa removida. |
| `src/tests/http/server.test.ts` | Mantém os casos da 001 com store in-memory ou arquivo temporário; adiciona: criar via HTTP, recriar servidor com o mesmo caminho e ver a tarefa; arquivo inválido → `500` com mensagem genérica e arquivo inalterado; erro de IO → `500`. |
| `src/tests/cli/comandos.test.ts` | Mantém os casos da 001; adiciona: comando com arquivo inválido retorna `erro: true` e `encerrar: false`; criar em uma instância e listar em outra com o mesmo caminho. |
| `src/tests/app.test.ts` | `criarServicoTarefas({ caminhoArquivo })` usa o caminho; dois serviços com o mesmo caminho compartilham; caminhos distintos isolam; `store` injetado tem precedência. |
| `src/tests/domain/tarefa.test.ts` | Sem mudanças; continua cobrindo título, criação e filtro da 001. |

### 5.2 Helpers

```ts
// padrão para testes de persistência
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';

function prepararArquivo(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'notas-api-'));
  const caminho = join(dir, 'data', 'tarefas.json');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { dir, caminho };
}
```

- Para erros de permissão, preferir um caminho que é diretório (`mkdirSync(caminho)`) para forçar `EISDIR`, em vez de `chmod`, que é instável quando os testes rodam como root.
- Para o teste de concorrência, usar um fixture em `src/tests/store/fixtures/criar-tarefas.ts` que recebe caminho, prefixo e quantidade via `process.argv` e cria as tarefas com `JsonTarefaStore`. O teste pai dispara dois `node --import tsx <fixture> ...` e espera ambos terminarem.

### 5.3 Teste de concorrência (detalhe)

1. Cria um diretório temporário e um caminho `data/tarefas.json`.
2. Dispara dois processos filhos com prefixos diferentes (`a` e `b`), cada um criando 20 tarefas.
3. Espera os dois com código 0.
4. Lê o arquivo com uma nova instância do store.
5. Verifica: 40 tarefas, 40 ids únicos e todos os prefixos presentes (não é necessário prever a intercalação exata das escritas).

Esse teste cobre RF-7/CA-11 de forma realista, sem depender de timing interno do processo de teste.

### 5.4 Smoke manual

1. Garantir que `data/tarefas.json` não existe.
2. `npm run dev` e criar uma tarefa via `curl`; conferir o arquivo criado.
3. Em outro terminal, `npm run cli`; `listar` deve mostrar a tarefa criada pela API; criar outra pela CLI.
4. `curl GET /tarefas` deve mostrar a tarefa criada pela CLI.
5. Parar e subir a API de novo; `GET /tarefas` deve manter as tarefas.
6. Corromper o arquivo (ex.: `{`), tentar `GET /tarefas` (deve dar `500`) e `listar` na CLI (deve mostrar erro e continuar a sessão); restaurar ou apagar o arquivo.
7. Limpar `data/` ao final.

### 5.5 Critério de pronto

- `npm test` verde, incluindo os testes de concorrência.
- `npm run typecheck` verde.
- Nenhum teste cria, altera ou remove o `data/tarefas.json` real.
- Nenhum teste ou tipo desativado para “passar”.
- Hook de pre-commit continua passando.

## 6. Riscos e pontos que precisam de decisão humana

### 6.1 Questões em aberto da spec

O plano assume as propostas da seção 6 da spec; todas precisam de confirmação antes de `/tarefas 002`:

1. **Ignorar `data/tarefas.json` no Git?** Plano assume **sim**, com `.gitignore` em `notas-api` contendo `data/`.
2. **Arquivo inválido no início: recusar subir ou falhar por operação?** Plano assume **falhar por operação**, mantendo o processo/sessão ativos.
3. **Backup automático antes de sobrescrever?** Plano assume **não** nesta feature.
4. **Limite de tamanho do arquivo?** Plano assume **sem limite explícito**; ver risco de crescimento abaixo.
5. **Campo de versão de formato?** Plano assume **não** nesta feature.

### 6.2 Riscos técnicos

1. **IO síncrono bloqueia o event loop.** Cada operação lê e grava o arquivo inteiro na thread principal. Para o volume atual (arquivo pequeno, uso local) é aceitável. Se o arquivo crescer ou a API passar a receber muitas requisições simultâneas, migrar store/service para async é a evolução natural. **Confirmar que o bloqueio é aceitável nesta fase.**
2. **Lock entre processos.** A estratégia é `open('wx')` + retry. O lock é considerado obsoleto após 10 s, com verificação de PID vivo quando possível. Há uma janela de corrida na remoção de lock obsoleto (dois processos podem tentar remover ao mesmo tempo). A probabilidade é baixa, mas existe. **Confirmar timeout (5 s), intervalo (10 ms) e idade do lock obsoleto (10 s).**
3. **`rename` no Windows.** Em POSIX o `rename` sobre arquivo existente é atômico; no Windows pode falhar com `EPERM`/`EEXIST` dependendo do caso. O ambiente atual é Linux. **Confirmar que Windows está fora de escopo** ou definir uma estratégia específica.
4. **Durabilidade a queda de energia.** `writeFileSync` + `rename` garante atomicidade de visibilidade, mas não necessariamente durabilidade após queda do SO. Se RF-4 for interpretado como “sobrevive a crash de energia”, é preciso `fsync` no temporário e no diretório. **Confirmar o nível de durabilidade exigido.**
5. **Crescimento do arquivo.** Sem limite (questão 4), cada operação lê e reescreve o arquivo inteiro; o custo cresce linearmente com o número de tarefas. Para milhares de tarefas ainda é viável; para dezenas de milhares, considerar outro formato/limite. **Confirmar que não há limite nesta feature.**
6. **Diretório `data/` criado antes da primeira gravação bem-sucedida.** O lock precisa do diretório; ele é criado ao adquirir o lock, mesmo que a gravação falhe depois. É uma pequena divergência do texto literal de RF-10 (“criados na primeira gravação bem-sucedida”). Alternativa: lock em `os.tmpdir()` com hash do caminho. **Confirmar se a divergência é aceitável.**
7. **Título normalizado na leitura.** `TituloTarefaSchema` apara espaços; um arquivo editado à mão com espaços é aceito e normalizado em memória, e a próxima gravação persiste a forma aparada. **Confirmar se normalizar é desejado ou se o arquivo deve rejeitar títulos não aparados.**
8. **Arquivos temporários órfãos.** Um crash entre a escrita do temporário e o `rename` deixa `*.tmp-*` em `data/`. Eles são ignorados e não afetam a leitura. Limpeza automática não está no plano. **Confirmar se é aceitável.**
9. **Symlinks.** O `rename` substitui o symlink em vez de escrever no alvo. Fora do escopo; mencionado para ciência.
10. **`@types/node` ^22 com Node 24.** As APIs usadas (`fs`, `path`, `url`, `crypto`, `process`) são estáveis, mas vale alinhar os tipos se aparecer divergência no typecheck.

### 6.3 Decisões de design que merecem confirmação

1. **Store síncrono vs async.** O plano escolhe síncrono para preservar a 001. Se a preferência for async desde já, o plano muda bastante: `TarefaStore` e `TarefaService` viram async, HTTP/CLI/testes precisam de `await`, e o lock pode usar IO assíncrono sem bloquear o event loop. **Essa é a decisão mais impactante do plano.**
2. **HTTP 500 genérico.** O plano devolve `{ erro: 'falha ao acessar o armazenamento de tarefas' }` e loga o detalhe. Alternativa: `503` para IO e `500` para corrupção, ou devolver a mensagem detalhada (com caminho) no JSON. **Confirmar status e nível de detalhe.**
3. **`salvar` estrito.** O store passa a lançar `TarefaNaoEncontradaError` se o id não existir, em vez de fazer upsert. Isso evita ressuscitar tarefas removidas concorrentemente, mas muda a semântica da interface. **Confirmar.**
4. **`criar` com retentativa no service.** O store rejeita id duplicado e o service tenta de novo até 10 vezes. Alternativa: o store gera o id. O plano mantém a geração no service (como na 001). **Confirmar.**
5. **Schema `.strict()` sem versão.** Campos extras no arquivo são erro. Se houver planos de adicionar campos (ex.: `criadoEm`), talvez seja melhor prever um campo de versão desde já. **Confirmar.**
6. **Sem variável de ambiente para o caminho.** O plano usa caminho fixo via `import.meta.url`; testes injetam pelo construtor. Se houver necessidade de apontar para outro arquivo em runtime (ex.: múltiplos ambientes), uma env `TAREFAS_ARQUIVO` seria necessária, mas está fora da spec. **Confirmar.**
7. **`.gitignore` em `notas-api`.** O `.gitignore` raiz do monorepo já existe e ignora `node_modules`, `.env`, `.vscode` e `.github`. O plano adiciona um `.gitignore` local com `data/` para não ignorar `data/` de outros projetos do monorepo. **Confirmar a localização.**

## 7. Próximos passos

Após revisão humana deste plano, `/tarefas 002` deve quebrar a implementação em commits pequenos, sugerindo a ordem:

1. Erros de domínio + schemas do arquivo + testes de schema.
2. `JsonTarefaStore` com leitura/escrita/lock + testes unitários.
3. Ajustes em `TarefaStore`/`InMemoryTarefaStore`/`TarefaService` + testes do service.
4. Composição em `src/app.ts` + testes do app.
5. Tradução de erros no HTTP + testes de persistência/erro no servidor.
6. Testes da CLI + integração CLI/API.
7. Teste de concorrência entre processos.
8. `.gitignore`, README e verificação final.
