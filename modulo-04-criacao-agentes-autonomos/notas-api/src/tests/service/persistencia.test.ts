import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { TarefaService } from '../../service/tarefa-service.js';
import { JsonTarefaStore } from '../../store/json-tarefa-store.js';

function prepararServico(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'notas-api-persistencia-'));
  const caminho = join(dir, 'data', 'tarefas.json');
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  return () => new TarefaService(new JsonTarefaStore(caminho));
}

describe('persistência compartilhada entre CLI e API', () => {
  it('criar em A é visível em B', (t) => {
    const criarServico = prepararServico(t);
    const a = criarServico();
    const b = criarServico();

    const tarefa = a.criar({ titulo: 'Comprar leite' });

    assert.deepEqual(b.listar(), [tarefa]);
  });

  it('concluir em B é visível em A', (t) => {
    const criarServico = prepararServico(t);
    const a = criarServico();
    const b = criarServico();
    const tarefa = a.criar({ titulo: 'Comprar leite' });

    b.concluir(tarefa.id);

    assert.equal(
      a.listar().find((item) => item.id === tarefa.id)?.status,
      'done',
    );
    assert.deepEqual(
      a.listar('done').map((item) => item.id),
      [tarefa.id],
    );
  });

  it('remover em A deixa de ser visível em B', (t) => {
    const criarServico = prepararServico(t);
    const a = criarServico();
    const b = criarServico();
    const tarefa = a.criar({ titulo: 'Comprar leite' });

    a.remover(tarefa.id);

    assert.deepEqual(b.listar(), []);
    assert.equal(
      b.listar().find((item) => item.id === tarefa.id),
      undefined,
    );
  });

  it('uma nova instância após reinício vê o estado persistido', (t) => {
    const criarServico = prepararServico(t);
    const antes = criarServico();
    const tarefa = antes.criar({ titulo: 'Comprar leite' });

    const depois = criarServico();

    assert.deepEqual(depois.listar(), [tarefa]);
  });
});
