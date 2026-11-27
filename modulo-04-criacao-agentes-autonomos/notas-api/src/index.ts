import { criarServicoTarefas } from './app.js';
import { criarServidor } from './http/server.js';

const HOST = '127.0.0.1';
const PORTA = 3000;

const server = criarServidor(criarServicoTarefas());

server.listen(PORTA, HOST, () => {
  console.log(`API de tarefas em http://${HOST}:${PORTA}`);
});
