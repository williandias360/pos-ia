import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { criarServicoTarefas } from '../app.js';
import { TarefaService } from '../service/tarefa-service.js';
import { InMemoryTarefaStore } from '../store/in-memory-tarefa-store.js';

function prepararArquivo(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'notas-api-app-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { dir, caminho: join(dir, 'data', 'tarefas.json') };
}

describe('criarServicoTarefas', () => {
  it('cria um TarefaService sem ler o arquivo padrão', () => {
    const service = criarServicoTarefas();

    assert.ok(service instanceof TarefaService);
  });

  it('usa o caminho informado e compartilha dados entre serviços', (t) => {
    const { caminho } = prepararArquivo(t);
    const primeiro = criarServicoTarefas({ caminhoArquivo: caminho });
    const segundo = criarServicoTarefas({ caminhoArquivo: caminho });

    const tarefa = primeiro.criar({ titulo: 'Comprar leite' });

    assert.deepEqual(segundo.listar(), [tarefa]);
  });

  it('isola serviços com caminhos distintos', (t) => {
    const { dir } = prepararArquivo(t);
    const primeiro = criarServicoTarefas({
      caminhoArquivo: join(dir, 'a', 'tarefas.json'),
    });
    const segundo = criarServicoTarefas({
      caminhoArquivo: join(dir, 'b', 'tarefas.json'),
    });

    primeiro.criar({ titulo: 'Comprar leite' });

    assert.equal(primeiro.listar().length, 1);
    assert.deepEqual(segundo.listar(), []);
  });

  it('dá precedência ao store injetado sobre o caminho', (t) => {
    const { caminho } = prepararArquivo(t);
    const store = new InMemoryTarefaStore();
    const service = criarServicoTarefas({ store, caminhoArquivo: caminho });

    const tarefa = service.criar({ titulo: 'Comprar leite' });

    assert.deepEqual(store.listar(), [tarefa]);
    assert.equal(existsSync(caminho), false);
  });
});
