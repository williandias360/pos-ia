import { ZodError } from 'zod';
import { TarefaNaoEncontradaError } from '../domain/erros.js';
import { CriarTarefaSchema, FiltroTarefaSchema } from '../domain/tarefa.js';
import type { TarefaService } from '../service/tarefa-service.js';

export interface ResultadoComando {
  texto: string;
  erro: boolean;
  encerrar: boolean;
}

const AJUDA = [
  'Comandos:',
  '  criar <título>          cria uma tarefa',
  '  listar [all|open|done]  lista tarefas (padrão: all)',
  '  concluir <id>           conclui uma tarefa',
  '  remover <id>            remove uma tarefa',
  '  ajuda                   mostra esta ajuda',
  '  sair                    encerra a sessão',
].join('\n');

function sucesso(texto: string): ResultadoComando {
  return { texto, erro: false, encerrar: false };
}

function falha(texto: string): ResultadoComando {
  return { texto: `Erro: ${texto}`, erro: true, encerrar: false };
}

export function executarLinha(service: TarefaService, linha: string): ResultadoComando {
  const [comando, ...resto] = linha.trim().split(/\s+/);

  if (!comando) {
    return sucesso('');
  }

  try {
    switch (comando) {
      case 'criar': {
        const titulo = resto.join(' ');
        if (!titulo) {
          return falha('uso: criar <título>');
        }

        const input = CriarTarefaSchema.parse({ titulo });
        const tarefa = service.criar(input);
        return sucesso(`Tarefa criada: ${tarefa.id} [${tarefa.status}] ${tarefa.titulo}`);
      }

      case 'listar': {
        const filtro = FiltroTarefaSchema.parse(resto[0]);
        const tarefas = service.listar(filtro);
        if (tarefas.length === 0) {
          return sucesso('Nenhuma tarefa encontrada.');
        }

        return sucesso(
          tarefas.map((tarefa) => `[${tarefa.status}] ${tarefa.id} ${tarefa.titulo}`).join('\n'),
        );
      }

      case 'concluir': {
        const id = resto[0];
        if (!id) {
          return falha('uso: concluir <id>');
        }

        const tarefa = service.concluir(id);
        return sucesso(`Tarefa ${tarefa.id} concluída.`);
      }

      case 'remover': {
        const id = resto[0];
        if (!id) {
          return falha('uso: remover <id>');
        }

        service.remover(id);
        return sucesso(`Tarefa ${id} removida.`);
      }

      case 'ajuda':
        return sucesso(AJUDA);

      case 'sair':
        return { texto: 'Até logo.', erro: false, encerrar: true };

      default:
        return falha('comando desconhecido. Digite "ajuda".');
    }
  } catch (erro) {
    if (erro instanceof ZodError) {
      return falha(erro.issues[0]?.message ?? 'entrada inválida');
    }

    if (erro instanceof TarefaNaoEncontradaError) {
      return falha(erro.message);
    }

    return falha(erro instanceof Error ? erro.message : 'erro inesperado');
  }
}
