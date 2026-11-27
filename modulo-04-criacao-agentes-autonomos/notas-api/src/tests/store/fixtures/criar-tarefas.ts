import { JsonTarefaStore } from '../../../store/json-tarefa-store.js';

const [caminho, prefixo, quantidade] = process.argv.slice(2);

if (!caminho || !prefixo || !quantidade) {
  console.error('uso: criar-tarefas.ts <caminho> <prefixo> <quantidade>');
  process.exit(1);
}

const total = Number.parseInt(quantidade, 10);

if (!Number.isInteger(total) || total <= 0) {
  console.error('quantidade deve ser um inteiro positivo');
  process.exit(1);
}

const store = new JsonTarefaStore(caminho);

for (let indice = 0; indice < total; indice++) {
  store.criar({
    id: `${prefixo}${indice}`,
    titulo: `${prefixo} ${indice}`,
    status: 'open',
  });
}
