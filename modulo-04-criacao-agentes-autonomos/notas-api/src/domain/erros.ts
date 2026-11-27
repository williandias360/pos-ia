export class TarefaNaoEncontradaError extends Error {
  constructor(public readonly id: string) {
    super(`tarefa não encontrada: ${id}`);
    this.name = 'TarefaNaoEncontradaError';
  }
}
