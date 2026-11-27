import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  IdTarefaDuplicadoError,
  TarefaNaoEncontradaError,
} from '../../domain/erros.js';
import type { StatusTarefa, Tarefa } from '../../domain/tarefa.js';
import { InMemoryTarefaStore } from '../../store/in-memory-tarefa-store.js';

function criarTarefa(
  id: string,
  titulo = `Tarefa ${id}`,
  status: StatusTarefa = 'open',
): Tarefa {
  return { id, titulo, status };
}

describe('InMemoryTarefaStore', () => {
  it('cria e lista preservando a ordem de inserção', () => {
    const store = new InMemoryTarefaStore();

    store.criar(criarTarefa('a'));
    store.criar(criarTarefa('b'));
    store.criar(criarTarefa('c'));

    assert.deepEqual(
      store.listar().map((tarefa) => tarefa.id),
      ['a', 'b', 'c'],
    );
  });

  it('lança IdTarefaDuplicadoError ao criar com id existente sem alterar a lista', () => {
    const store = new InMemoryTarefaStore();
    store.criar(criarTarefa('a', 'Original'));

    assert.throws(
      () => store.criar(criarTarefa('a', 'Substituta')),
      IdTarefaDuplicadoError,
    );
    assert.deepEqual(store.listar(), [
      { id: 'a', titulo: 'Original', status: 'open' },
    ]);
  });

  it('busca uma tarefa existente pelo id', () => {
    const store = new InMemoryTarefaStore();
    store.criar(criarTarefa('a', 'Comprar leite'));

    assert.deepEqual(store.buscarPorId('a'), {
      id: 'a',
      titulo: 'Comprar leite',
      status: 'open',
    });
  });

  it('retorna undefined ao buscar um id inexistente', () => {
    const store = new InMemoryTarefaStore();

    assert.equal(store.buscarPorId('nao-existe'), undefined);
  });

  it('salva uma tarefa existente substituindo o estado anterior', () => {
    const store = new InMemoryTarefaStore();
    store.criar(criarTarefa('a', 'Comprar leite'));

    store.salvar({ id: 'a', titulo: 'Comprar leite', status: 'done' });

    assert.equal(store.buscarPorId('a')?.status, 'done');
    assert.equal(store.listar().length, 1);
  });

  it('lança TarefaNaoEncontradaError ao salvar id inexistente sem alterar a lista', () => {
    const store = new InMemoryTarefaStore();
    store.criar(criarTarefa('a', 'Original'));

    assert.throws(
      () => store.salvar(criarTarefa('b', 'Fantasma', 'done')),
      TarefaNaoEncontradaError,
    );
    assert.deepEqual(store.listar(), [
      { id: 'a', titulo: 'Original', status: 'open' },
    ]);
  });

  it('remove uma tarefa existente', () => {
    const store = new InMemoryTarefaStore();
    store.criar(criarTarefa('a'));
    store.criar(criarTarefa('b'));

    store.remover('a');

    assert.equal(store.buscarPorId('a'), undefined);
    assert.deepEqual(
      store.listar().map((tarefa) => tarefa.id),
      ['b'],
    );
  });

  it('ignora a remoção de um id inexistente', () => {
    const store = new InMemoryTarefaStore();
    store.criar(criarTarefa('a'));

    assert.doesNotThrow(() => store.remover('nao-existe'));
    assert.equal(store.listar().length, 1);
  });

  it('devolve um novo array a cada listagem', () => {
    const store = new InMemoryTarefaStore();
    store.criar(criarTarefa('a'));

    const primeira = store.listar();
    const segunda = store.listar();

    assert.notEqual(primeira, segunda);
    assert.deepEqual(primeira, segunda);
  });

  it('não expõe referências internas pela listagem', () => {
    const store = new InMemoryTarefaStore();
    store.criar(criarTarefa('a', 'Original'));

    store.listar()[0]!.titulo = 'Alterado';

    assert.equal(store.buscarPorId('a')?.titulo, 'Original');
  });

  it('não expõe referências internas pela busca', () => {
    const store = new InMemoryTarefaStore();
    store.criar(criarTarefa('a', 'Original'));

    store.buscarPorId('a')!.titulo = 'Alterado';

    assert.equal(store.buscarPorId('a')?.titulo, 'Original');
  });

  it('guarda uma cópia ao criar', () => {
    const store = new InMemoryTarefaStore();
    const tarefa = criarTarefa('a', 'Original');

    store.criar(tarefa);
    tarefa.titulo = 'Alterado';

    assert.equal(store.buscarPorId('a')?.titulo, 'Original');
  });

  it('guarda uma cópia ao salvar', () => {
    const store = new InMemoryTarefaStore();
    store.criar(criarTarefa('a', 'Original'));
    const tarefa = criarTarefa('a', 'Atualizado', 'done');

    store.salvar(tarefa);
    tarefa.titulo = 'Alterado';

    assert.equal(store.buscarPorId('a')?.titulo, 'Atualizado');
  });
});
