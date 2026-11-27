import type { Tarefa } from '../domain/tarefa.js';

export interface TarefaStore {
  criar(tarefa: Tarefa): void;
  listar(): Tarefa[];
  buscarPorId(id: string): Tarefa | undefined;
  salvar(tarefa: Tarefa): void;
  remover(id: string): void;
}
