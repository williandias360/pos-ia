import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { criarServicoTarefas } from '../../app.js';
import { criarServidor } from '../../http/server.js';
import { TarefaService } from '../../service/tarefa-service.js';
import { InMemoryTarefaStore } from '../../store/in-memory-tarefa-store.js';
import type { TarefaStore } from '../../store/tarefa-store.js';

interface TarefaResposta {
  id: string;
  titulo: string;
  status: 'open' | 'done';
}

interface ListaResposta {
  tarefas: TarefaResposta[];
}

interface ErroResposta {
  erro: string;
}

async function preparar(
  t: TestContext,
  service: TarefaService = new TarefaService(new InMemoryTarefaStore()),
) {
  const server = criarServidor(service);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  t.after(
    () =>
      new Promise<void>((resolve, reject) => {
        server.close((erro) => (erro ? reject(erro) : resolve()));
      }),
  );

  return { service, url: `http://127.0.0.1:${port}` };
}

function postarJson(url: string, caminho: string, corpo: unknown): Promise<Response> {
  return fetch(`${url}${caminho}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
  });
}

async function criarTarefa(url: string, titulo: string): Promise<TarefaResposta> {
  const resposta = await postarJson(url, '/tarefas', { titulo });
  assert.equal(resposta.status, 201);
  return (await resposta.json()) as TarefaResposta;
}

describe('HTTP /tarefas', () => {
  describe('POST /tarefas', () => {
    it('cria a tarefa, apara o título e responde 201', async (t) => {
      const { url } = await preparar(t);

      const resposta = await postarJson(url, '/tarefas', { titulo: '  Comprar leite  ' });

      assert.equal(resposta.status, 201);
      const tarefa = (await resposta.json()) as TarefaResposta;
      assert.match(tarefa.id, /^[0-9a-f]{8}$/);
      assert.equal(tarefa.titulo, 'Comprar leite');
      assert.equal(tarefa.status, 'open');
    });

    it('responde 400 para título vazio', async (t) => {
      const { url } = await preparar(t);

      const resposta = await postarJson(url, '/tarefas', { titulo: '   ' });

      assert.equal(resposta.status, 400);
      const corpo = (await resposta.json()) as ErroResposta;
      assert.match(corpo.erro, /título não pode ser vazio/);
    });

    it('responde 400 para título acima de 200 caracteres', async (t) => {
      const { url } = await preparar(t);

      const resposta = await postarJson(url, '/tarefas', { titulo: 'a'.repeat(201) });

      assert.equal(resposta.status, 400);
      const corpo = (await resposta.json()) as ErroResposta;
      assert.match(corpo.erro, /no máximo 200/);
    });

    it('responde 400 para campo extra', async (t) => {
      const { url } = await preparar(t);

      const resposta = await postarJson(url, '/tarefas', {
        titulo: 'Comprar leite',
        status: 'done',
      });

      assert.equal(resposta.status, 400);
    });

    it('responde 400 para JSON inválido', async (t) => {
      const { url } = await preparar(t);

      const resposta = await postarJson(url, '/tarefas', '{');

      assert.equal(resposta.status, 400);
      const corpo = (await resposta.json()) as ErroResposta;
      assert.match(corpo.erro, /JSON inválido/);
    });

    it('responde 400 para corpo vazio', async (t) => {
      const { url } = await preparar(t);

      const resposta = await postarJson(url, '/tarefas', '');

      assert.equal(resposta.status, 400);
      const corpo = (await resposta.json()) as ErroResposta;
      assert.match(corpo.erro, /corpo da requisição é obrigatório/);
    });

    it('responde 400 para Content-Type que não é JSON', async (t) => {
      const { url } = await preparar(t);

      const resposta = await fetch(`${url}/tarefas`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: 'Comprar leite',
      });

      assert.equal(resposta.status, 400);
      const corpo = (await resposta.json()) as ErroResposta;
      assert.match(corpo.erro, /Content-Type/);
    });

    it('responde 413 para corpo acima de 1 MB', async (t) => {
      const { url } = await preparar(t);

      const resposta = await postarJson(url, '/tarefas', {
        titulo: 'a'.repeat(1024 * 1024),
      });

      assert.equal(resposta.status, 413);
      const corpo = (await resposta.json()) as ErroResposta;
      assert.match(corpo.erro, /excede 1 MB/);
    });
  });

  describe('GET /tarefas', () => {
    it('lista todas as tarefas por padrão', async (t) => {
      const { url } = await preparar(t);
      await criarTarefa(url, 'Primeira');
      await criarTarefa(url, 'Segunda');

      const resposta = await fetch(`${url}/tarefas`);

      assert.equal(resposta.status, 200);
      const corpo = (await resposta.json()) as ListaResposta;
      assert.deepEqual(
        corpo.tarefas.map((tarefa) => tarefa.titulo),
        ['Primeira', 'Segunda'],
      );
    });

    it('filtra por open e done', async (t) => {
      const { url } = await preparar(t);
      const aberta = await criarTarefa(url, 'Aberta');
      const concluida = await criarTarefa(url, 'Concluída');
      await fetch(`${url}/tarefas/${concluida.id}/concluir`, { method: 'POST' });

      const abertas = (await (
        await fetch(`${url}/tarefas?status=open`)
      ).json()) as ListaResposta;
      const concluidas = (await (
        await fetch(`${url}/tarefas?status=done`)
      ).json()) as ListaResposta;
      const todas = (await (
        await fetch(`${url}/tarefas?status=all`)
      ).json()) as ListaResposta;

      assert.deepEqual(
        abertas.tarefas.map((tarefa) => tarefa.id),
        [aberta.id],
      );
      assert.deepEqual(
        concluidas.tarefas.map((tarefa) => tarefa.id),
        [concluida.id],
      );
      assert.equal(todas.tarefas.length, 2);
    });

    it('responde 400 para filtro inválido', async (t) => {
      const { url } = await preparar(t);

      const resposta = await fetch(`${url}/tarefas?status=aberta`);

      assert.equal(resposta.status, 400);
      const corpo = (await resposta.json()) as ErroResposta;
      assert.match(corpo.erro, /Invalid enum value/);
    });

    it('retorna lista vazia quando não há tarefas', async (t) => {
      const { url } = await preparar(t);

      const resposta = await fetch(`${url}/tarefas`);

      assert.equal(resposta.status, 200);
      assert.deepEqual(await resposta.json(), { tarefas: [] });
    });
  });

  describe('POST /tarefas/:id/concluir', () => {
    it('conclui a tarefa e responde 200', async (t) => {
      const { url } = await preparar(t);
      const tarefa = await criarTarefa(url, 'Comprar leite');

      const resposta = await fetch(`${url}/tarefas/${tarefa.id}/concluir`, {
        method: 'POST',
      });

      assert.equal(resposta.status, 200);
      const concluida = (await resposta.json()) as TarefaResposta;
      assert.equal(concluida.id, tarefa.id);
      assert.equal(concluida.status, 'done');
    });

    it('é idempotente ao concluir duas vezes', async (t) => {
      const { url } = await preparar(t);
      const tarefa = await criarTarefa(url, 'Comprar leite');

      const primeira = await fetch(`${url}/tarefas/${tarefa.id}/concluir`, {
        method: 'POST',
      });
      const segunda = await fetch(`${url}/tarefas/${tarefa.id}/concluir`, {
        method: 'POST',
      });

      assert.equal(primeira.status, 200);
      assert.equal(segunda.status, 200);
      const corpo = (await segunda.json()) as TarefaResposta;
      assert.equal(corpo.status, 'done');
    });

    it('responde 404 para id inexistente', async (t) => {
      const { url } = await preparar(t);

      const resposta = await fetch(`${url}/tarefas/nao-existe/concluir`, {
        method: 'POST',
      });

      assert.equal(resposta.status, 404);
      const corpo = (await resposta.json()) as ErroResposta;
      assert.match(corpo.erro, /tarefa não encontrada: nao-existe/);
    });
  });

  describe('DELETE /tarefas/:id', () => {
    it('remove a tarefa e responde 204', async (t) => {
      const { url } = await preparar(t);
      const tarefa = await criarTarefa(url, 'Remover');

      const resposta = await fetch(`${url}/tarefas/${tarefa.id}`, {
        method: 'DELETE',
      });

      assert.equal(resposta.status, 204);
      assert.equal(await resposta.text(), '');
      const lista = (await (await fetch(`${url}/tarefas`)).json()) as ListaResposta;
      assert.deepEqual(lista.tarefas, []);
    });

    it('responde 404 para id inexistente', async (t) => {
      const { url } = await preparar(t);

      const resposta = await fetch(`${url}/tarefas/nao-existe`, {
        method: 'DELETE',
      });

      assert.equal(resposta.status, 404);
    });
  });

  describe('roteamento', () => {
    it('responde 404 para rota desconhecida', async (t) => {
      const { url } = await preparar(t);

      const resposta = await fetch(`${url}/notas`);

      assert.equal(resposta.status, 404);
      assert.deepEqual(await resposta.json(), { erro: 'rota não encontrada' });
    });

    it('responde 405 para método não permitido em /tarefas', async (t) => {
      const { url } = await preparar(t);

      const resposta = await fetch(`${url}/tarefas`, { method: 'PUT' });

      assert.equal(resposta.status, 405);
      assert.deepEqual(await resposta.json(), { erro: 'método não permitido' });
    });

    it('responde 405 para método não permitido em /tarefas/:id/concluir', async (t) => {
      const { url } = await preparar(t);

      const resposta = await fetch(`${url}/tarefas/abc/concluir`);

      assert.equal(resposta.status, 405);
    });

    it('responde 405 para método não permitido em /tarefas/:id', async (t) => {
      const { url } = await preparar(t);

      const resposta = await fetch(`${url}/tarefas/abc`, { method: 'POST' });

      assert.equal(resposta.status, 405);
    });
  });

  describe('erro inesperado', () => {
    it('responde 500 sem vazar detalhes', async (t) => {
      const storeQuebrado: TarefaStore = {
        criar() {},
        listar() {
          throw new Error('falha interna secreta');
        },
        buscarPorId() {
          return undefined;
        },
        salvar() {},
        remover() {},
      };
      const { url } = await preparar(t, new TarefaService(storeQuebrado));
      const consoleErrorOriginal = console.error;
      console.error = () => {};

      try {
        const resposta = await fetch(`${url}/tarefas`);

        assert.equal(resposta.status, 500);
        assert.deepEqual(await resposta.json(), { erro: 'erro interno' });
      } finally {
        console.error = consoleErrorOriginal;
      }
    });
  });

  describe('persistência em arquivo', () => {
    function prepararArquivo(t: TestContext): string {
      const dir = mkdtempSync(join(tmpdir(), 'notas-api-http-'));
      const caminho = join(dir, 'data', 'tarefas.json');
      t.after(() => rmSync(dir, { recursive: true, force: true }));
      return caminho;
    }

    it('cria via HTTP e um novo servidor com o mesmo caminho enxerga a tarefa', async (t) => {
      const caminho = prepararArquivo(t);
      const primeiro = await preparar(
        t,
        criarServicoTarefas({ caminhoArquivo: caminho }),
      );
      const tarefa = await criarTarefa(primeiro.url, 'Comprar leite');

      const segundo = await preparar(
        t,
        criarServicoTarefas({ caminhoArquivo: caminho }),
      );
      const resposta = await fetch(`${segundo.url}/tarefas`);

      assert.equal(resposta.status, 200);
      const corpo = (await resposta.json()) as ListaResposta;
      assert.deepEqual(corpo.tarefas, [tarefa]);
    });

    it('responde 500 genérico para arquivo inválido e preserva o conteúdo', async (t) => {
      const caminho = prepararArquivo(t);
      mkdirSync(join(caminho, '..'), { recursive: true });
      writeFileSync(caminho, '{', 'utf8');
      const { url } = await preparar(
        t,
        criarServicoTarefas({ caminhoArquivo: caminho }),
      );
      const consoleErrorOriginal = console.error;
      console.error = () => {};

      try {
        const get = await fetch(`${url}/tarefas`);
        assert.equal(get.status, 500);
        assert.deepEqual(await get.json(), {
          erro: 'falha ao acessar o armazenamento de tarefas',
        });

        const post = await postarJson(url, '/tarefas', { titulo: 'Nova' });
        assert.equal(post.status, 500);
        assert.deepEqual(await post.json(), {
          erro: 'falha ao acessar o armazenamento de tarefas',
        });

        assert.equal(readFileSync(caminho, 'utf8'), '{');
      } finally {
        console.error = consoleErrorOriginal;
      }
    });

    it('responde 500 para erro de IO sem vazar o caminho', async (t) => {
      const caminho = prepararArquivo(t);
      mkdirSync(caminho, { recursive: true });
      const { url } = await preparar(
        t,
        criarServicoTarefas({ caminhoArquivo: caminho }),
      );
      const consoleErrorOriginal = console.error;
      console.error = () => {};

      try {
        const resposta = await fetch(`${url}/tarefas`);

        assert.equal(resposta.status, 500);
        const corpo = (await resposta.json()) as ErroResposta;
        assert.equal(corpo.erro, 'falha ao acessar o armazenamento de tarefas');
        assert.equal(corpo.erro.includes(caminho), false);
      } finally {
        console.error = consoleErrorOriginal;
      }
    });
  });
});
