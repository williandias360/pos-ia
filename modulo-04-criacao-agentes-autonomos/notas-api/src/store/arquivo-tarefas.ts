import { z } from 'zod';
import {
  IdTarefaSchema,
  StatusTarefaSchema,
  TituloTarefaSchema,
} from '../domain/tarefa.js';

export const TarefaPersistidaSchema = z
  .object({
    id: IdTarefaSchema,
    titulo: TituloTarefaSchema,
    status: StatusTarefaSchema,
  })
  .strict();

export const ArquivoTarefasSchema = z
  .array(TarefaPersistidaSchema)
  .superRefine((tarefas, ctx) => {
    const vistos = new Set<string>();

    tarefas.forEach((tarefa, indice) => {
      if (vistos.has(tarefa.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [indice, 'id'],
          message: `id duplicado no arquivo: ${tarefa.id}`,
        });
      }

      vistos.add(tarefa.id);
    });
  });

export type ArquivoTarefas = z.infer<typeof ArquivoTarefasSchema>;
