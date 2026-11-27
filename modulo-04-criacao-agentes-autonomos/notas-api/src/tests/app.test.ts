import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { criarServicoTarefas } from '../app.js';

describe('criarServicoTarefas', () => {
  it('cria serviços com stores isolados', () => {
    const primeiro = criarServicoTarefas();
    const segundo = criarServicoTarefas();

    const tarefa = primeiro.criar({ titulo: 'Comprar leite' });

    assert.ok(tarefa.id.length > 0);
    assert.equal(primeiro.listar().length, 1);
    assert.equal(segundo.listar().length, 0);
  });
});
