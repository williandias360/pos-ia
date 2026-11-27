import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ZodError } from 'zod';
import {
  ArquivoTarefasInvalidoError,
  ErroArquivoTarefasError,
  ErroIOArquivoTarefasError,
  IdTarefaDuplicadoError,
  TarefaNaoEncontradaError,
} from '../../domain/erros.js';
import {
  CriarTarefaSchema,
  FiltroTarefaSchema,
  IdTarefaSchema,
  TituloTarefaSchema,
} from '../../domain/tarefa.js';

describe('TituloTarefaSchema', () => {
  it('apara espaços das extremidades', () => {
    assert.equal(TituloTarefaSchema.parse('  Comprar leite  '), 'Comprar leite');
  });

  it('rejeita título vazio', () => {
    assert.throws(() => TituloTarefaSchema.parse(''), /título não pode ser vazio/);
  });

  it('rejeita título só com espaços', () => {
    assert.throws(() => TituloTarefaSchema.parse('   '), /título não pode ser vazio/);
  });

  it('aceita título com exatamente 200 caracteres', () => {
    assert.equal(TituloTarefaSchema.parse('a'.repeat(200)).length, 200);
  });

  it('rejeita título com 201 caracteres', () => {
    assert.throws(() => TituloTarefaSchema.parse('a'.repeat(201)), /no máximo 200/);
  });
});

describe('CriarTarefaSchema', () => {
  it('aceita um objeto apenas com titulo', () => {
    assert.deepEqual(CriarTarefaSchema.parse({ titulo: '  Pagar conta ' }), {
      titulo: 'Pagar conta',
    });
  });

  it('rejeita campo extra', () => {
    assert.throws(
      () => CriarTarefaSchema.parse({ titulo: 'Pagar conta', status: 'done' }),
      (erro) => erro instanceof ZodError,
    );
  });

  it('rejeita titulo ausente', () => {
    assert.throws(
      () => CriarTarefaSchema.parse({}),
      (erro) => erro instanceof ZodError,
    );
  });
});

describe('FiltroTarefaSchema', () => {
  it('assume all quando o filtro não é informado', () => {
    assert.equal(FiltroTarefaSchema.parse(undefined), 'all');
  });

  it('aceita open e done', () => {
    assert.equal(FiltroTarefaSchema.parse('open'), 'open');
    assert.equal(FiltroTarefaSchema.parse('done'), 'done');
  });

  it('rejeita filtro desconhecido', () => {
    assert.throws(
      () => FiltroTarefaSchema.parse('aberta'),
      (erro) => erro instanceof ZodError,
    );
  });
});

describe('IdTarefaSchema', () => {
  it('rejeita id vazio', () => {
    assert.throws(() => IdTarefaSchema.parse(''), /id é obrigatório/);
  });

  it('aceita id não vazio', () => {
    assert.equal(IdTarefaSchema.parse('a1b2c3d4'), 'a1b2c3d4');
  });
});

describe('TarefaNaoEncontradaError', () => {
  it('expõe id, name e mensagem', () => {
    const erro = new TarefaNaoEncontradaError('a1b2c3d4');

    assert.ok(erro instanceof Error);
    assert.equal(erro.id, 'a1b2c3d4');
    assert.equal(erro.name, 'TarefaNaoEncontradaError');
    assert.equal(erro.message, 'tarefa não encontrada: a1b2c3d4');
  });
});

describe('ErroArquivoTarefasError', () => {
  it('expõe caminho, name e mensagem', () => {
    const erro = new ErroArquivoTarefasError('falha no arquivo', '/tmp/tarefas.json');

    assert.ok(erro instanceof Error);
    assert.equal(erro.caminho, '/tmp/tarefas.json');
    assert.equal(erro.name, 'ErroArquivoTarefasError');
    assert.equal(erro.message, 'falha no arquivo');
  });
});

describe('ArquivoTarefasInvalidoError', () => {
  it('expõe caminho, motivo, name e mensagem com ambos', () => {
    const erro = new ArquivoTarefasInvalidoError('/tmp/tarefas.json', 'JSON inválido');

    assert.ok(erro instanceof ErroArquivoTarefasError);
    assert.equal(erro.caminho, '/tmp/tarefas.json');
    assert.equal(erro.motivo, 'JSON inválido');
    assert.equal(erro.name, 'ArquivoTarefasInvalidoError');
    assert.match(erro.message, /arquivo de tarefas inválido/);
    assert.match(erro.message, /\/tmp\/tarefas\.json/);
    assert.match(erro.message, /JSON inválido/);
  });
});

describe('ErroIOArquivoTarefasError', () => {
  it('expõe caminho, name, mensagem e preserva a cause', () => {
    const causa = new Error('EACCES');
    const erro = new ErroIOArquivoTarefasError('/tmp/tarefas.json', 'permissão negada', {
      cause: causa,
    });

    assert.ok(erro instanceof ErroArquivoTarefasError);
    assert.equal(erro.caminho, '/tmp/tarefas.json');
    assert.equal(erro.name, 'ErroIOArquivoTarefasError');
    assert.match(erro.message, /falha ao acessar o arquivo de tarefas/);
    assert.match(erro.message, /permissão negada/);
    assert.equal(erro.cause, causa);
  });
});

describe('IdTarefaDuplicadoError', () => {
  it('expõe id, name e mensagem', () => {
    const erro = new IdTarefaDuplicadoError('a1b2c3d4');

    assert.ok(erro instanceof Error);
    assert.equal(erro.id, 'a1b2c3d4');
    assert.equal(erro.name, 'IdTarefaDuplicadoError');
    assert.equal(erro.message, 'id de tarefa já existe: a1b2c3d4');
  });
});
