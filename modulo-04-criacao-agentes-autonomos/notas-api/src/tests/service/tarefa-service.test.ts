import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { TarefaNaoEncontradaError } from '../../domain/erros.js';
import { TarefaService } from '../../service/tarefa-service.js';
import { InMemoryTarefaStore } from '../../store/in-memory-tarefa-store.js';

function criarServico(ids: string[] = []) {
  const store = new InMemoryTarefaStore();
  let indice = 0;
  const gerarId = () => ids[indice++] ?? `id${indice}`;
  return { store, service: new TarefaService(store, gerarId) };
}

describe('TarefaService', () => {
  describe('criar', () => {
    it('cria a tarefa com o id gerado e status open', () => {
      const { service, store } = criarServico(['a1b2c3d4']);

      const tarefa = service.criar({ titulo: 'Comprar leite' });

      assert.deepEqual(tarefa, {
        id: 'a1b2c3d4',
        titulo: 'Comprar leite',
        status: 'open',
      });
      assert.deepEqual(store.buscarPorId('a1b2c3d4'), tarefa);
    });

    it('gera outro id quando o primeiro já existe', () => {
      const { service, store } = criarServico(['a', 'b']);
      store.criar({ id: 'a', titulo: 'Existente', status: 'open' });

      const tarefa = service.criar({ titulo: 'Nova' });

      assert.equal(tarefa.id, 'b');
      assert.equal(store.listar().length, 2);
    });

    it('falha quando não consegue gerar um id único', () => {
      const { service, store } = criarServico();
      store.criar({ id: 'a', titulo: 'Existente', status: 'open' });
      const serviceSemIdNovo = new TarefaService(store, () => 'a');

      assert.throws(
        () => serviceSemIdNovo.criar({ titulo: 'Nova' }),
        /não foi possível gerar um id único/,
      );
      assert.equal(service.listar().length, 1);
    });
  });

  describe('listar', () => {
    it('lista todas as tarefas por padrão, na ordem de criação', () => {
      const { service } = criarServico(['a', 'b', 'c']);
      service.criar({ titulo: 'Primeira' });
      service.criar({ titulo: 'Segunda' });
      service.criar({ titulo: 'Terceira' });

      assert.deepEqual(
        service.listar().map((tarefa) => tarefa.id),
        ['a', 'b', 'c'],
      );
    });

    it('filtra por open e done', () => {
      const { service } = criarServico(['a', 'b', 'c']);
      const primeira = service.criar({ titulo: 'Primeira' });
      service.criar({ titulo: 'Segunda' });
      service.criar({ titulo: 'Terceira' });
      service.concluir(primeira.id);

      assert.deepEqual(
        service.listar('open').map((tarefa) => tarefa.id),
        ['b', 'c'],
      );
      assert.deepEqual(
        service.listar('done').map((tarefa) => tarefa.id),
        ['a'],
      );
      assert.equal(service.listar('all').length, 3);
    });

    it('retorna lista vazia quando não há tarefas', () => {
      const { service } = criarServico();

      assert.deepEqual(service.listar(), []);
    });
  });

  describe('concluir', () => {
    it('muda o status de open para done', () => {
      const { service, store } = criarServico(['a']);
      const tarefa = service.criar({ titulo: 'Comprar leite' });

      const concluida = service.concluir(tarefa.id);

      assert.equal(concluida.status, 'done');
      assert.equal(store.buscarPorId('a')?.status, 'done');
    });

    it('é idempotente ao concluir uma tarefa já concluída', () => {
      const { service } = criarServico(['a']);
      const tarefa = service.criar({ titulo: 'Comprar leite' });
      service.concluir(tarefa.id);

      const novamente = service.concluir(tarefa.id);

      assert.equal(novamente.status, 'done');
      assert.equal(service.listar().length, 1);
      assert.equal(service.listar('done').length, 1);
    });

    it('lança TarefaNaoEncontradaError para id inexistente', () => {
      const { service } = criarServico();

      assert.throws(
        () => service.concluir('nao-existe'),
        (erro) =>
          erro instanceof TarefaNaoEncontradaError && erro.id === 'nao-existe',
      );
    });
  });

  describe('remover', () => {
    it('remove uma tarefa existente', () => {
      const { service } = criarServico(['a', 'b']);
      const primeira = service.criar({ titulo: 'Primeira' });
      service.criar({ titulo: 'Segunda' });

      service.remover(primeira.id);

      assert.deepEqual(
        service.listar().map((tarefa) => tarefa.id),
        ['b'],
      );
    });

    it('remove uma tarefa concluída', () => {
      const { service } = criarServico(['a']);
      const tarefa = service.criar({ titulo: 'Primeira' });
      service.concluir(tarefa.id);

      service.remover(tarefa.id);

      assert.deepEqual(service.listar(), []);
    });

    it('lança TarefaNaoEncontradaError para id inexistente', () => {
      const { service } = criarServico();

      assert.throws(
        () => service.remover('nao-existe'),
        (erro) =>
          erro instanceof TarefaNaoEncontradaError && erro.id === 'nao-existe',
      );
    });
  });
});
