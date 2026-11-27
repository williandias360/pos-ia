import { createServer, type Server } from 'node:http';
import type { TarefaService } from '../service/tarefa-service.js';
import { atenderRequisicao } from './rotas.js';

export function criarServidor(service: TarefaService): Server {
  return createServer((req, res) => {
    void atenderRequisicao(service, req, res).catch((erro: unknown) => {
      console.error(erro);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ erro: 'erro interno' }));
        return;
      }
      if (!res.writableEnded) {
        res.end();
      }
    });
  });
}
