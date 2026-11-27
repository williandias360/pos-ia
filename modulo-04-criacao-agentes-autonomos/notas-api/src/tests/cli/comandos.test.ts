import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { executarLinha } from '../../cli/comandos.js';
import { TarefaService } from '../../service/tarefa-service.js';
import { InMemoryTarefaStore } from '../../store/in-memory-tarefa-store.js';
import { JsonTarefaStore } from '../../store/json-tarefa-store.js';

function criarServico(ids: string[] = ['a', 'b', 'c', 'd']) {
  const store = new InMemoryTarefaStore();
  let indice = 0;
  const service = new TarefaService(store, () => ids[indice++] ?? `id${indice}`);
  return { store, service };
}

describe('executarLinha', () => {
  describe('criar', () => {
    it('cria uma tarefa e devolve a mensagem de sucesso', () => {
      const { service } = criarServico(['a']);

      const resultado = executarLinha(service, 'criar Comprar leite');

      assert.deepEqual(resultado, {
        texto: 'Tarefa criada: a [open] Comprar leite',
        erro: false,
        encerrar: false,
      });
      assert.equal(service.listar().length, 1);
    });

    it('aceita título com espaços internos e normaliza os separadores', () => {
      const { service } = criarServico(['a']);

      const resultado = executarLinha(service, 'criar   Comprar   leite');

      assert.equal(resultado.texto, 'Tarefa criada: a [open] Comprar leite');
      assert.equal(service.listar()[0]?.titulo, 'Comprar leite');
    });

    it('recusa criação sem título', () => {
      const { service } = criarServico();

      const resultado = executarLinha(service, 'criar');

      assert.equal(resultado.erro, true);
      assert.match(resultado.texto, /uso: criar <título>/);
      assert.equal(service.listar().length, 0);
    });

    it('recusa título acima de 200 caracteres', () => {
      const { service } = criarServico();

      const resultado = executarLinha(service, `criar ${'a'.repeat(201)}`);

      assert.equal(resultado.erro, true);
      assert.match(resultado.texto, /no máximo 200/);
      assert.equal(service.listar().length, 0);
    });
  });

  describe('listar', () => {
    it('lista todas as tarefas por padrão', () => {
      const { service } = criarServico(['a', 'b']);
      executarLinha(service, 'criar Primeira');
      executarLinha(service, 'criar Segunda');

      const resultado = executarLinha(service, 'listar');

      assert.equal(resultado.erro, false);
      assert.equal(resultado.texto, '[open] a Primeira\n[open] b Segunda');
    });

    it('filtra por open e done', () => {
      const { service } = criarServico(['a', 'b']);
      executarLinha(service, 'criar Primeira');
      executarLinha(service, 'criar Segunda');
      executarLinha(service, 'concluir a');

      assert.equal(executarLinha(service, 'listar open').texto, '[open] b Segunda');
      assert.equal(executarLinha(service, 'listar done').texto, '[done] a Primeira');
      assert.equal(executarLinha(service, 'listar all').texto.split('\n').length, 2);
    });

    it('avisa quando não há tarefas', () => {
      const { service } = criarServico();

      assert.equal(executarLinha(service, 'listar').texto, 'Nenhuma tarefa encontrada.');
    });

    it('recusa filtro inválido', () => {
      const { service } = criarServico();

      const resultado = executarLinha(service, 'listar aberta');

      assert.equal(resultado.erro, true);
      assert.match(resultado.texto, /Invalid enum value/);
    });
  });

  describe('concluir', () => {
    it('conclui uma tarefa existente', () => {
      const { service } = criarServico(['a']);
      executarLinha(service, 'criar Comprar leite');

      const resultado = executarLinha(service, 'concluir a');

      assert.deepEqual(resultado, {
        texto: 'Tarefa a concluída.',
        erro: false,
        encerrar: false,
      });
      assert.equal(service.listar('done')[0]?.id, 'a');
    });

    it('recusa conclusão sem id', () => {
      const { service } = criarServico();

      const resultado = executarLinha(service, 'concluir');

      assert.equal(resultado.erro, true);
      assert.match(resultado.texto, /uso: concluir <id>/);
    });

    it('informa tarefa não encontrada', () => {
      const { service } = criarServico();

      const resultado = executarLinha(service, 'concluir nao-existe');

      assert.equal(resultado.erro, true);
      assert.match(resultado.texto, /tarefa não encontrada: nao-existe/);
    });
  });

  describe('remover', () => {
    it('remove uma tarefa existente', () => {
      const { service } = criarServico(['a']);
      executarLinha(service, 'criar Comprar leite');

      const resultado = executarLinha(service, 'remover a');

      assert.deepEqual(resultado, {
        texto: 'Tarefa a removida.',
        erro: false,
        encerrar: false,
      });
      assert.deepEqual(service.listar(), []);
    });

    it('recusa remoção sem id', () => {
      const { service } = criarServico();

      const resultado = executarLinha(service, 'remover');

      assert.equal(resultado.erro, true);
      assert.match(resultado.texto, /uso: remover <id>/);
    });

    it('informa tarefa não encontrada', () => {
      const { service } = criarServico();

      const resultado = executarLinha(service, 'remover nao-existe');

      assert.equal(resultado.erro, true);
      assert.match(resultado.texto, /tarefa não encontrada: nao-existe/);
    });
  });

  describe('sessão', () => {
    it('ignora linha vazia', () => {
      const { service } = criarServico();

      assert.deepEqual(executarLinha(service, '   '), {
        texto: '',
        erro: false,
        encerrar: false,
      });
    });

    it('recusa comando desconhecido', () => {
      const { service } = criarServico();

      const resultado = executarLinha(service, 'foo');

      assert.equal(resultado.erro, true);
      assert.match(resultado.texto, /comando desconhecido/);
      assert.equal(resultado.encerrar, false);
    });

    it('mostra a ajuda', () => {
      const { service } = criarServico();

      const resultado = executarLinha(service, 'ajuda');

      assert.equal(resultado.erro, false);
      assert.match(resultado.texto, /criar <título>/);
      assert.match(resultado.texto, /listar \[all\|open\|done\]/);
      assert.match(resultado.texto, /sair/);
    });

    it('encerra a sessão com sair', () => {
      const { service } = criarServico();

      assert.deepEqual(executarLinha(service, 'sair'), {
        texto: 'Até logo.',
        erro: false,
        encerrar: true,
      });
    });
  });

  describe('arquivo de tarefas', () => {
    function prepararArquivo(t: TestContext): string {
      const dir = mkdtempSync(join(tmpdir(), 'notas-api-cli-'));
      const caminho = join(dir, 'data', 'tarefas.json');
      t.after(() => rmSync(dir, { recursive: true, force: true }));
      return caminho;
    }

    it('compartilha tarefas entre duas instâncias do mesmo caminho', (t) => {
      const caminho = prepararArquivo(t);
      const primeira = new TarefaService(new JsonTarefaStore(caminho));
      executarLinha(primeira, 'criar Comprar leite');

      const segunda = new TarefaService(new JsonTarefaStore(caminho));
      const resultado = executarLinha(segunda, 'listar');

      assert.equal(resultado.erro, false);
      assert.match(resultado.texto, /\[open\] [0-9a-f]{8} Comprar leite/);
    });

    it('informa erro legível e mantém a sessão ao listar com arquivo inválido', (t) => {
      const caminho = prepararArquivo(t);
      mkdirSync(join(caminho, '..'), { recursive: true });
      writeFileSync(caminho, '{', 'utf8');
      const service = new TarefaService(new JsonTarefaStore(caminho));

      const resultado = executarLinha(service, 'listar');

      assert.equal(resultado.erro, true);
      assert.equal(resultado.encerrar, false);
      assert.match(resultado.texto, /^Erro: arquivo de tarefas inválido/);
      assert.equal(readFileSync(caminho, 'utf8'), '{');
    });

    it('informa erro legível e mantém a sessão ao criar com arquivo inválido', (t) => {
      const caminho = prepararArquivo(t);
      mkdirSync(join(caminho, '..'), { recursive: true });
      writeFileSync(caminho, '{', 'utf8');
      const service = new TarefaService(new JsonTarefaStore(caminho));

      const resultado = executarLinha(service, 'criar Comprar leite');

      assert.equal(resultado.erro, true);
      assert.equal(resultado.encerrar, false);
      assert.match(resultado.texto, /^Erro: arquivo de tarefas inválido/);
      assert.equal(readFileSync(caminho, 'utf8'), '{');
    });
  });
});
