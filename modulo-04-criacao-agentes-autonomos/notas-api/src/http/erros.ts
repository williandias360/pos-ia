import type { ServerResponse } from 'node:http';
import { ZodError } from 'zod';
import {
  ErroArquivoTarefasError,
  TarefaNaoEncontradaError,
} from '../domain/erros.js';

export class ErroRequisicao extends Error {
  constructor(
    message: string,
    public readonly status: number = 400,
  ) {
    super(message);
    this.name = 'ErroRequisicao';
  }
}

export function enviarJson(res: ServerResponse, status: number, corpo: unknown): void {
  const payload = JSON.stringify(corpo);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(payload);
}

export function responderErro(res: ServerResponse, erro: unknown): void {
  if (res.headersSent) {
    res.end();
    return;
  }

  if (erro instanceof ErroRequisicao) {
    enviarJson(res, erro.status, { erro: erro.message });
    return;
  }

  if (erro instanceof TarefaNaoEncontradaError) {
    enviarJson(res, 404, { erro: erro.message });
    return;
  }

  if (erro instanceof ErroArquivoTarefasError) {
    console.error(erro);
    enviarJson(res, 500, { erro: 'falha ao acessar o armazenamento de tarefas' });
    return;
  }

  if (erro instanceof ZodError) {
    enviarJson(res, 400, { erro: erro.issues[0]?.message ?? 'entrada inválida' });
    return;
  }

  console.error(erro);
  enviarJson(res, 500, { erro: 'erro interno' });
}
