import { z } from "zod";

export const alertStatusFilterSchema = z.enum(["firing", "resolved", "all"]);
export const severitySchema = z.enum(["low", "medium", "high", "critical"]);

export const listAlertsInputSchema = z.object({
  status: alertStatusFilterSchema.describe(
    "Filtra alertas por estado: firing, resolved ou all. Obrigatório.",
  ),
});

export const openIncidentInputSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .describe("Título curto do incidente, entre 1 e 200 caracteres."),
  service: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .describe("ID exato (ex.: svc-checkout) ou nome exato (ex.: Checkout) do serviço."),
  severity: severitySchema.describe(
    "Severidade do incidente: low, medium, high ou critical.",
  ),
});

export const resolveIncidentInputSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1)
    .describe("ID do incidente aberto a resolver (ex.: inc-001)."),
});

export type ListAlertsInput = z.infer<typeof listAlertsInputSchema>;
export type OpenIncidentToolInput = z.infer<typeof openIncidentInputSchema>;
export type ResolveIncidentToolInput = z.infer<typeof resolveIncidentInputSchema>;

export const LIST_ALERTS_TOOL_NAME = "list_alerts";
export const OPEN_INCIDENT_TOOL_NAME = "open_incident";
export const RESOLVE_INCIDENT_TOOL_NAME = "resolve_incident";

export const OPS_TOOL_RESULT_HINT =
  "Retorna {ok:true,...} em caso de sucesso ou {ok:false,error:{code,message}} em caso de falha.";

export const LIST_ALERTS_TOOL_DESCRIPTION =
  "Lista os alertas de monitoramento de todos os serviços. Use quando o plantonista perguntar o que está disparando, o estado dos serviços ou 'como está o plantão'. Não use para abrir, resolver ou listar incidentes; para isso use open_incident, resolve_incident ou list_incidents. status aceita firing, resolved ou all (obrigatório). " +
  OPS_TOOL_RESULT_HINT;

export const OPEN_INCIDENT_TOOL_DESCRIPTION =
  "Abre um novo incidente operacional para um serviço. Use quando um problema real precisar de acompanhamento formal e ainda não houver incidente aberto para ele. Não use para resolver um incidente existente (use resolve_incident) nem apenas para consultar alertas (use list_alerts); não abra incidentes duplicados. title tem 1 a 200 caracteres, service aceita ID ou nome exato e severity aceita low, medium, high ou critical. " +
  OPS_TOOL_RESULT_HINT +
  " Erros esperados: SERVICE_NOT_FOUND e INVALID_INCIDENT_INPUT.";

export const RESOLVE_INCIDENT_TOOL_DESCRIPTION =
  "Resolve um incidente existente que ainda está aberto. Use somente depois que o problema foi tratado e o incidente pode ser encerrado. Não use para abrir um incidente (use open_incident) nem para consultar incidentes (use list_incidents). id é o identificador do incidente, como inc-001. " +
  OPS_TOOL_RESULT_HINT +
  " Erros esperados: INCIDENT_NOT_FOUND e INCIDENT_ALREADY_RESOLVED.";
