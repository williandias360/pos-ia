import { IdTarefaDuplicadoError, TarefaNaoEncontradaError } from '../domain/erros.js';
import type { CriarTarefaInput, FiltroTarefa, Tarefa } from '../domain/tarefa.js';
import type { TarefaStore } from '../store/tarefa-store.js';
import { gerarIdCurto } from './gerar-id.js';

const TENTATIVAS_ID = 10;

export class TarefaService {
  constructor(
    private readonly store: TarefaStore,
    private readonly gerarId: () => string = gerarIdCurto,
  ) {}

  criar(input: CriarTarefaInput): Tarefa {
    for (let tentativa = 0; tentativa < TENTATIVAS_ID; tentativa++) {
      const tarefa: Tarefa = {
        id: this.gerarId(),
        titulo: input.titulo,
        status: 'open',
      };

      try {
        this.store.criar(tarefa);
        return tarefa;
      } catch (erro) {
        if (erro instanceof IdTarefaDuplicadoError) {
          continue;
        }
        throw erro;
      }
    }

    throw new Error('não foi possível gerar um id único para a tarefa');
  }

  listar(filtro: FiltroTarefa = 'all'): Tarefa[] {
    const tarefas = this.store.listar();
    if (filtro === 'all') {
      return tarefas;
    }
    return tarefas.filter((tarefa) => tarefa.status === filtro);
  }

  concluir(id: string): Tarefa {
    const tarefa = this.store.buscarPorId(id);
    if (!tarefa) {
      throw new TarefaNaoEncontradaError(id);
    }

    if (tarefa.status === 'done') {
      return tarefa;
    }

    const concluida: Tarefa = { ...tarefa, status: 'done' };
    this.store.salvar(concluida);
    return concluida;
  }

  remover(id: string): void {
    const tarefa = this.store.buscarPorId(id);
    if (!tarefa) {
      throw new TarefaNaoEncontradaError(id);
    }

    this.store.remover(id);
  }
}
