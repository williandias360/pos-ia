import { TarefaService } from './service/tarefa-service.js';
import { InMemoryTarefaStore } from './store/in-memory-tarefa-store.js';

export function criarServicoTarefas(): TarefaService {
  return new TarefaService(new InMemoryTarefaStore());
}
