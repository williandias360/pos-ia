import type { Tarefa } from '../domain/tarefa.js';

/**
 * Contrato de persistência de tarefas.
 *
 * - `criar` lança `IdTarefaDuplicadoError` quando o id já existe.
 * - `salvar` lança `TarefaNaoEncontradaError` quando o id não existe.
 * - `remover` é idempotente: remover um id inexistente não é erro.
 */
export interface TarefaStore {
  criar(tarefa: Tarefa): void;
  listar(): Tarefa[];
  buscarPorId(id: string): Tarefa | undefined;
  salvar(tarefa: Tarefa): void;
  remover(id: string): void;
}
