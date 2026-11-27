import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import {
  ArquivoTarefasInvalidoError,
  ErroIOArquivoTarefasError,
  IdTarefaDuplicadoError,
  TarefaNaoEncontradaError,
} from '../../domain/erros.js';
import type { StatusTarefa, Tarefa } from '../../domain/tarefa.js';
import {
  CAMINHO_PADRAO_ARQUIVO_TAREFAS,
  JsonTarefaStore,
} from '../../store/json-tarefa-store.js';

function prepararArquivo(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'notas-api-store-'));
  const caminho = join(dir, 'data', 'tarefas.json');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { dir, caminho };
}

function criarTarefa(
  id: string,
  titulo = `Tarefa ${id}`,
  status: StatusTarefa = 'open',
): Tarefa {
  return { id, titulo, status };
}

function lerArquivo(caminho: string): Tarefa[] {
  return JSON.parse(readFileSync(caminho, 'utf8')) as Tarefa[];
}

describe('CAMINHO_PADRAO_ARQUIVO_TAREFAS', () => {
  it('é absoluto e termina em data/tarefas.json', () => {
    assert.equal(isAbsolute(CAMINHO_PADRAO_ARQUIVO_TAREFAS), true);
    assert.match(
      CAMINHO_PADRAO_ARQUIVO_TAREFAS.replaceAll('\\', '/'),
      /\/data\/tarefas\.json$/,
    );
  });
});

describe('JsonTarefaStore', () => {
  describe('leitura', () => {
    it('retorna lista vazia e undefined quando o arquivo não existe, sem criar data/', (t) => {
      const { dir, caminho } = prepararArquivo(t);
      const store = new JsonTarefaStore(caminho);

      assert.deepEqual(store.listar(), []);
      assert.equal(store.buscarPorId('a'), undefined);
      assert.equal(existsSync(join(dir, 'data')), false);
    });

    it('lê o estado persistido por outra instância com o mesmo caminho', (t) => {
      const { caminho } = prepararArquivo(t);
      new JsonTarefaStore(caminho).criar(criarTarefa('a', 'Comprar leite'));

      const outra = new JsonTarefaStore(caminho);

      assert.deepEqual(outra.listar(), [
        { id: 'a', titulo: 'Comprar leite', status: 'open' },
      ]);
      assert.deepEqual(outra.buscarPorId('a'), {
        id: 'a',
        titulo: 'Comprar leite',
        status: 'open',
      });
    });

    it('devolve cópias em listar e buscarPorId', (t) => {
      const { caminho } = prepararArquivo(t);
      const store = new JsonTarefaStore(caminho);
      store.criar(criarTarefa('a', 'Original'));

      store.listar()[0]!.titulo = 'Alterado';
      store.buscarPorId('a')!.titulo = 'Alterado';

      assert.equal(store.buscarPorId('a')?.titulo, 'Original');
    });
  });

  describe('escrita', () => {
    it('cria data/, grava com 2 espaços e newline final e preserva a ordem', (t) => {
      const { caminho } = prepararArquivo(t);
      const store = new JsonTarefaStore(caminho);

      store.criar(criarTarefa('a', 'Primeira'));
      store.criar(criarTarefa('b', 'Segunda'));

      const conteudo = readFileSync(caminho, 'utf8');
      assert.equal(
        conteudo,
        `${JSON.stringify(
          [
            { id: 'a', titulo: 'Primeira', status: 'open' },
            { id: 'b', titulo: 'Segunda', status: 'open' },
          ],
          null,
          2,
        )}\n`,
      );
      assert.deepEqual(
        store.listar().map((tarefa) => tarefa.id),
        ['a', 'b'],
      );
    });

    it('salva o novo status e persiste para outra instância', (t) => {
      const { caminho } = prepararArquivo(t);
      const store = new JsonTarefaStore(caminho);
      store.criar(criarTarefa('a'));

      store.salvar(criarTarefa('a', 'Tarefa a', 'done'));

      assert.equal(new JsonTarefaStore(caminho).buscarPorId('a')?.status, 'done');
    });

    it('lança TarefaNaoEncontradaError ao salvar id inexistente sem alterar o arquivo', (t) => {
      const { caminho } = prepararArquivo(t);
      const store = new JsonTarefaStore(caminho);
      store.criar(criarTarefa('a'));
      const antes = readFileSync(caminho, 'utf8');

      assert.throws(
        () => store.salvar(criarTarefa('b', 'Fantasma', 'done')),
        TarefaNaoEncontradaError,
      );
      assert.equal(readFileSync(caminho, 'utf8'), antes);
    });

    it('lança IdTarefaDuplicadoError ao criar id existente sem alterar o arquivo', (t) => {
      const { caminho } = prepararArquivo(t);
      const store = new JsonTarefaStore(caminho);
      store.criar(criarTarefa('a', 'Original'));
      const antes = readFileSync(caminho, 'utf8');

      assert.throws(
        () => store.criar(criarTarefa('a', 'Substituta')),
        IdTarefaDuplicadoError,
      );
      assert.equal(readFileSync(caminho, 'utf8'), antes);
    });

    it('remove e persiste a remoção', (t) => {
      const { caminho } = prepararArquivo(t);
      const store = new JsonTarefaStore(caminho);
      store.criar(criarTarefa('a'));
      store.criar(criarTarefa('b'));

      store.remover('a');

      assert.deepEqual(lerArquivo(caminho).map((tarefa) => tarefa.id), ['b']);
    });

    it('não regrava o arquivo ao remover id inexistente', async (t) => {
      const { caminho } = prepararArquivo(t);
      const store = new JsonTarefaStore(caminho);
      store.criar(criarTarefa('a'));
      await new Promise((resolve) => setTimeout(resolve, 20));
      const antes = statSync(caminho).mtimeMs;

      assert.doesNotThrow(() => store.remover('nao-existe'));

      assert.equal(statSync(caminho).mtimeMs, antes);
      assert.equal(lerArquivo(caminho).length, 1);
    });

    it('não deixa arquivos temporários após sucesso', (t) => {
      const { caminho } = prepararArquivo(t);
      const store = new JsonTarefaStore(caminho);

      store.criar(criarTarefa('a'));

      const temporarios = readdirSync(join(caminho, '..')).filter((nome) =>
        nome.startsWith('tarefas.json.tmp-'),
      );
      assert.deepEqual(temporarios, []);
    });

    it('preserva o arquivo existente quando a gravação falha na validação', (t) => {
      const { caminho } = prepararArquivo(t);
      const store = new JsonTarefaStore(caminho);
      store.criar(criarTarefa('a'));
      const antes = readFileSync(caminho, 'utf8');
      const invalida = {
        id: 'b',
        titulo: 'Inválida',
        status: 'aberta',
      } as unknown as Tarefa;

      assert.throws(
        () => store.criar(invalida),
        ErroIOArquivoTarefasError,
      );
      assert.equal(readFileSync(caminho, 'utf8'), antes);
    });
  });

  describe('arquivo inválido', () => {
    const casos: Array<[string, string]> = [
      ['arquivo vazio', ''],
      ['só espaços', '   \n'],
      ['JSON inválido', '{'],
      ['objeto no topo', '{"tarefas": []}'],
      [
        'item inválido',
        JSON.stringify([{ id: 'a', titulo: 'Tarefa', status: 'aberta' }]),
      ],
      [
        'campo extra',
        JSON.stringify([{ id: 'a', titulo: 'Tarefa', status: 'open', extra: true }]),
      ],
      [
        'id duplicado',
        JSON.stringify([
          { id: 'a', titulo: 'Primeira', status: 'open' },
          { id: 'a', titulo: 'Segunda', status: 'open' },
        ]),
      ],
    ];

    for (const [nome, conteudo] of casos) {
      it(`lança ArquivoTarefasInvalidoError para ${nome} e preserva o conteúdo`, (t) => {
        const { caminho } = prepararArquivo(t);
        mkdirSync(join(caminho, '..'), { recursive: true });
        writeFileSync(caminho, conteudo, 'utf8');
        const store = new JsonTarefaStore(caminho);

        assert.throws(() => store.listar(), ArquivoTarefasInvalidoError);
        assert.throws(
          () => store.criar(criarTarefa('b')),
          ArquivoTarefasInvalidoError,
        );
        assert.equal(readFileSync(caminho, 'utf8'), conteudo);
      });
    }
  });

  describe('erro de IO', () => {
    it('lança ErroIOArquivoTarefasError quando o caminho é um diretório', (t) => {
      const { caminho } = prepararArquivo(t);
      mkdirSync(caminho, { recursive: true });
      const store = new JsonTarefaStore(caminho);

      assert.throws(
        () => store.listar(),
        (erro) => erro instanceof ErroIOArquivoTarefasError && erro.caminho === caminho,
      );
    });
  });

  describe('lock entre processos', () => {
    it('não deixa arquivo de lock após uma mutação bem-sucedida', (t) => {
      const { caminho } = prepararArquivo(t);
      const store = new JsonTarefaStore(caminho);

      store.criar(criarTarefa('a'));

      assert.equal(existsSync(`${caminho}.lock`), false);
    });

    it('libera o lock quando a mutação falha', (t) => {
      const { caminho } = prepararArquivo(t);
      const store = new JsonTarefaStore(caminho);
      store.criar(criarTarefa('a'));

      assert.throws(() => store.criar(criarTarefa('a')), IdTarefaDuplicadoError);
      assert.equal(existsSync(`${caminho}.lock`), false);

      assert.doesNotThrow(() => store.criar(criarTarefa('b')));
    });

    it('remove lock de PID morto e prossegue', (t) => {
      const { caminho } = prepararArquivo(t);
      mkdirSync(join(caminho, '..'), { recursive: true });
      writeFileSync(`${caminho}.lock`, '2147483646', 'utf8');
      const store = new JsonTarefaStore(caminho);

      store.criar(criarTarefa('a'));

      assert.equal(store.listar().length, 1);
      assert.equal(existsSync(`${caminho}.lock`), false);
    });

    it('remove lock com mtime acima do limite e prossegue', (t) => {
      const { caminho } = prepararArquivo(t);
      const lock = `${caminho}.lock`;
      mkdirSync(join(caminho, '..'), { recursive: true });
      writeFileSync(lock, String(process.pid), 'utf8');
      utimesSync(lock, new Date(0), new Date(0));
      const store = new JsonTarefaStore(caminho);

      store.criar(criarTarefa('a'));

      assert.equal(store.listar().length, 1);
    });

    it('espera lock de processo vivo e falha no timeout', (t) => {
      const { caminho } = prepararArquivo(t);
      mkdirSync(join(caminho, '..'), { recursive: true });
      writeFileSync(`${caminho}.lock`, String(process.pid), 'utf8');
      const store = new JsonTarefaStore(caminho, {
        timeoutLockMs: 60,
        intervaloLockMs: 5,
      });

      assert.throws(
        () => store.criar(criarTarefa('a')),
        (erro) =>
          erro instanceof ErroIOArquivoTarefasError &&
          /timeout ao aguardar o lock/.test(erro.message),
      );
      assert.equal(store.listar().length, 0);
    });
  });
});
