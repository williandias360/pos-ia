import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JsonTarefaStore } from '../../store/json-tarefa-store.js';

const FIXTURE = fileURLToPath(new URL('./fixtures/criar-tarefas.ts', import.meta.url));

function prepararArquivo(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'notas-api-concorrencia-'));
  const caminho = join(dir, 'data', 'tarefas.json');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { dir, caminho };
}

function executarFixture(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const filho = spawn(process.execPath, ['--import', 'tsx', FIXTURE, ...args], {
      stdio: ['ignore', 'ignore', 'inherit'],
    });

    filho.on('error', reject);
    filho.on('exit', (codigo) => {
      if (codigo === 0) {
        resolve();
        return;
      }

      reject(new Error(`processo filho saiu com código ${codigo}`));
    });
  });
}

describe('JsonTarefaStore concorrência', () => {
  it('dois processos criam tarefas no mesmo arquivo sem perder alterações', async (t) => {
    const { caminho } = prepararArquivo(t);

    await Promise.all([
      executarFixture([caminho, 'a', '20']),
      executarFixture([caminho, 'b', '20']),
    ]);

    const tarefas = new JsonTarefaStore(caminho).listar();
    const ids = new Set(tarefas.map((tarefa) => tarefa.id));

    assert.equal(tarefas.length, 40);
    assert.equal(ids.size, 40);
    for (let indice = 0; indice < 20; indice++) {
      assert.equal(ids.has(`a${indice}`), true);
      assert.equal(ids.has(`b${indice}`), true);
    }
  });
});
