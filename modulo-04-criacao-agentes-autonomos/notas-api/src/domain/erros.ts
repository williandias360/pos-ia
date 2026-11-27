export class TarefaNaoEncontradaError extends Error {
  constructor(public readonly id: string) {
    super(`tarefa não encontrada: ${id}`);
    this.name = 'TarefaNaoEncontradaError';
  }
}

export class ErroArquivoTarefasError extends Error {
  constructor(
    message: string,
    public readonly caminho: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'ErroArquivoTarefasError';
  }
}

export class ArquivoTarefasInvalidoError extends ErroArquivoTarefasError {
  constructor(
    caminho: string,
    public readonly motivo: string,
  ) {
    super(`arquivo de tarefas inválido em ${caminho}: ${motivo}`, caminho);
    this.name = 'ArquivoTarefasInvalidoError';
  }
}

export class ErroIOArquivoTarefasError extends ErroArquivoTarefasError {
  constructor(
    caminho: string,
    motivo: string,
    options?: ErrorOptions,
  ) {
    super(`falha ao acessar o arquivo de tarefas em ${caminho}: ${motivo}`, caminho, options);
    this.name = 'ErroIOArquivoTarefasError';
  }
}

export class IdTarefaDuplicadoError extends Error {
  constructor(public readonly id: string) {
    super(`id de tarefa já existe: ${id}`);
    this.name = 'IdTarefaDuplicadoError';
  }
}
