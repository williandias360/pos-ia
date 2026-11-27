import { z } from 'zod';

export const StatusTarefaSchema = z.enum(['open', 'done']);
export type StatusTarefa = z.infer<typeof StatusTarefaSchema>;

export const TituloTarefaSchema = z
  .string({ required_error: 'título é obrigatório' })
  .trim()
  .min(1, 'título não pode ser vazio')
  .max(200, 'título deve ter no máximo 200 caracteres');

export const CriarTarefaSchema = z.object({ titulo: TituloTarefaSchema }).strict();
export type CriarTarefaInput = z.infer<typeof CriarTarefaSchema>;

export const FiltroTarefaSchema = z.enum(['all', 'open', 'done']).default('all');
export type FiltroTarefa = z.infer<typeof FiltroTarefaSchema>;

export const IdTarefaSchema = z.string().min(1, 'id é obrigatório');

export interface Tarefa {
  id: string;
  titulo: string;
  status: StatusTarefa;
}
