import { stdin as input, stdout as output } from 'node:process';
import { createInterface } from 'node:readline/promises';
import { criarServicoTarefas } from './app.js';
import { executarLinha } from './cli/comandos.js';

const service = criarServicoTarefas();
const rl = createInterface({ input, output });

console.log('Gerenciador de tarefas. Digite "ajuda" para ver os comandos.');

rl.setPrompt('> ');
rl.prompt();

try {
  for await (const linha of rl) {
    const resultado = executarLinha(service, linha);

    if (resultado.texto) {
      if (resultado.erro) {
        console.error(resultado.texto);
      } else {
        console.log(resultado.texto);
      }
    }

    if (resultado.encerrar) {
      break;
    }

    rl.prompt();
  }
} finally {
  rl.close();
}
