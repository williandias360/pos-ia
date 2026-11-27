import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ArquivoTarefasSchema,
  TarefaPersistidaSchema,
} from '../../store/arquivo-tarefas.js';

interface TarefaPersistidaInput {
  id: string;
  titulo: string;
  status: string;
}

function tarefa(overrides: Partial<TarefaPersistidaInput> = {}): TarefaPersistidaInput {
  return {
    id: 'a1b2c3d4',
    titulo: 'Comprar leite',
    status: 'open',
    ...overrides,
  };
}

describe('TarefaPersistidaSchema', () => {
  it('aceita uma tarefa válida e apara o título', () => {
    assert.deepEqual(
      TarefaPersistidaSchema.parse({
        id: 'a1b2c3d4',
        titulo: '  Comprar leite  ',
        status: 'open',
      }),
      {
        id: 'a1b2c3d4',
        titulo: 'Comprar leite',
        status: 'open',
      },
    );
  });

  it('rejeita campo extra', () => {
    const resultado = TarefaPersistidaSchema.safeParse({
      ...tarefa(),
      extra: true,
    });

    assert.equal(resultado.success, false);
  });

  it('rejeita status inválido', () => {
    const resultado = TarefaPersistidaSchema.safeParse(tarefa({ status: 'aberta' }));

    assert.equal(resultado.success, false);
  });

  it('rejeita id vazio', () => {
    const resultado = TarefaPersistidaSchema.safeParse(tarefa({ id: '' }));

    assert.equal(resultado.success, false);
  });

  it('rejeita título vazio', () => {
    const resultado = TarefaPersistidaSchema.safeParse(tarefa({ titulo: '   ' }));

    assert.equal(resultado.success, false);
  });
});

describe('ArquivoTarefasSchema', () => {
  it('aceita lista vazia', () => {
    assert.deepEqual(ArquivoTarefasSchema.parse([]), []);
  });

  it('aceita lista de tarefas válidas', () => {
    const resultado = ArquivoTarefasSchema.parse([
      tarefa({ id: 'a', titulo: 'Primeira' }),
      tarefa({ id: 'b', titulo: 'Segunda', status: 'done' }),
    ]);

    assert.deepEqual(
      resultado.map((item) => item.id),
      ['a', 'b'],
    );
    assert.equal(resultado[1]?.status, 'done');
  });

  it('rejeita objeto no topo', () => {
    const resultado = ArquivoTarefasSchema.safeParse({ tarefas: [] });

    assert.equal(resultado.success, false);
  });

  it('rejeita item sem id', () => {
    const resultado = ArquivoTarefasSchema.safeParse([
      { titulo: 'Comprar leite', status: 'open' },
    ]);

    assert.equal(resultado.success, false);
  });

  it('rejeita item sem titulo', () => {
    const resultado = ArquivoTarefasSchema.safeParse([{ id: 'a', status: 'open' }]);

    assert.equal(resultado.success, false);
  });

  it('rejeita item sem status', () => {
    const resultado = ArquivoTarefasSchema.safeParse([
      { id: 'a', titulo: 'Comprar leite' },
    ]);

    assert.equal(resultado.success, false);
  });

  it('rejeita item com campo extra', () => {
    const resultado = ArquivoTarefasSchema.safeParse([{ ...tarefa(), extra: true }]);

    assert.equal(resultado.success, false);
  });

  it('rejeita ids duplicados com path e mensagem do segundo item', () => {
    const resultado = ArquivoTarefasSchema.safeParse([
      tarefa({ id: 'a', titulo: 'Primeira' }),
      tarefa({ id: 'a', titulo: 'Segunda' }),
    ]);

    assert.equal(resultado.success, false);
    if (resultado.success) {
      assert.fail('esperava falha para ids duplicados');
    }

    const issue = resultado.error.issues.find((item) =>
      item.message.includes('id duplicado'),
    );

    assert.ok(issue);
    assert.deepEqual(issue.path, [1, 'id']);
    assert.match(issue.message, /id duplicado no arquivo: a/);
  });
});
