import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  CriarTarefaSchema,
  FiltroTarefaSchema,
  IdTarefaSchema,
} from '../domain/tarefa.js';
import type { TarefaService } from '../service/tarefa-service.js';
import { enviarJson, ErroRequisicao, responderErro } from './erros.js';

const LIMITE_CORPO = 1024 * 1024;

async function lerCorpoJson(req: IncomingMessage): Promise<unknown> {
  const tipo = req.headers['content-type'] ?? '';
  if (!tipo.toLowerCase().includes('application/json')) {
    throw new ErroRequisicao('Content-Type deve ser application/json');
  }

  const partes: Buffer[] = [];
  let total = 0;

  for await (const parte of req) {
    const buffer = Buffer.isBuffer(parte) ? parte : Buffer.from(parte);
    total += buffer.length;

    if (total > LIMITE_CORPO) {
      throw new ErroRequisicao('corpo da requisição excede 1 MB', 413);
    }

    partes.push(buffer);
  }

  if (total === 0) {
    throw new ErroRequisicao('corpo da requisição é obrigatório');
  }

  try {
    return JSON.parse(Buffer.concat(partes).toString('utf8'));
  } catch {
    throw new ErroRequisicao('JSON inválido');
  }
}

export async function atenderRequisicao(
  service: TarefaService,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const partes = url.pathname.split('/').filter(Boolean);

    if (partes.length === 1 && partes[0] === 'tarefas') {
      if (req.method === 'POST') {
        const corpo = await lerCorpoJson(req);
        const input = CriarTarefaSchema.parse(corpo);
        enviarJson(res, 201, service.criar(input));
        return;
      }

      if (req.method === 'GET') {
        const filtro = FiltroTarefaSchema.parse(
          url.searchParams.get('status') ?? undefined,
        );
        enviarJson(res, 200, { tarefas: service.listar(filtro) });
        return;
      }

      throw new ErroRequisicao('método não permitido', 405);
    }

    if (partes.length === 3 && partes[0] === 'tarefas' && partes[2] === 'concluir') {
      const id = IdTarefaSchema.parse(partes[1]);

      if (req.method !== 'POST') {
        throw new ErroRequisicao('método não permitido', 405);
      }

      enviarJson(res, 200, service.concluir(id));
      return;
    }

    if (partes.length === 2 && partes[0] === 'tarefas') {
      const id = IdTarefaSchema.parse(partes[1]);

      if (req.method !== 'DELETE') {
        throw new ErroRequisicao('método não permitido', 405);
      }

      service.remover(id);
      res.writeHead(204);
      res.end();
      return;
    }

    throw new ErroRequisicao('rota não encontrada', 404);
  } catch (erro) {
    responderErro(res, erro);
  }
}
