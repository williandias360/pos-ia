import { TarefaService } from './service/tarefa-service.js';
import { JsonTarefaStore } from './store/json-tarefa-store.js';
import type { TarefaStore } from './store/tarefa-store.js';

export interface OpcoesServicoTarefas {
  store?: TarefaStore;
  caminhoArquivo?: string;
}

export function criarServicoTarefas(opcoes: OpcoesServicoTarefas = {}): TarefaService {
  const store = opcoes.store ?? new JsonTarefaStore(opcoes.caminhoArquivo);
  return new TarefaService(store);
}
