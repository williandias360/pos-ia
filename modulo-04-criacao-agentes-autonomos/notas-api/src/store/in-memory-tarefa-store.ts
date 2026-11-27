import {
  IdTarefaDuplicadoError,
  TarefaNaoEncontradaError,
} from '../domain/erros.js';
import type { Tarefa } from '../domain/tarefa.js';
import type { TarefaStore } from './tarefa-store.js';

export class InMemoryTarefaStore implements TarefaStore {
  private readonly tarefas = new Map<string, Tarefa>();

  criar(tarefa: Tarefa): void {
    if (this.tarefas.has(tarefa.id)) {
      throw new IdTarefaDuplicadoError(tarefa.id);
    }

    this.tarefas.set(tarefa.id, { ...tarefa });
  }

  listar(): Tarefa[] {
    return [...this.tarefas.values()].map((tarefa) => ({ ...tarefa }));
  }

  buscarPorId(id: string): Tarefa | undefined {
    const tarefa = this.tarefas.get(id);
    return tarefa ? { ...tarefa } : undefined;
  }

  salvar(tarefa: Tarefa): void {
    if (!this.tarefas.has(tarefa.id)) {
      throw new TarefaNaoEncontradaError(tarefa.id);
    }

    this.tarefas.set(tarefa.id, { ...tarefa });
  }

  remover(id: string): void {
    this.tarefas.delete(id);
  }
}
