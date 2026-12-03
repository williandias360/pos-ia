import { tool } from "@langchain/core/tools";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { z } from "zod";
import { toErrorPayload } from "./errors.js";
import { store as defaultStore } from "../store/in-memory.js";
import type { OpsStore } from "../store/ops-store.js";

export const alertStatusFilterSchema = z.enum(["firing", "resolved", "all"]);
export const severitySchema = z.enum(["low", "medium", "high", "critical"]);

export const listAlertsInputSchema = z.object({
  status: alertStatusFilterSchema.describe(
    "Filtra alertas por estado: firing | resolved | all.",
  ),
});

export const openIncidentInputSchema = z.object({
  title: z.string().trim().min(1).max(200).describe("Título do incidente."),
  service: z.string().trim().min(1).max(120).describe("ID ou nome exato do serviço."),
  severity: severitySchema.describe("Severidade do incidente."),
});

export const resolveIncidentInputSchema = z.object({
  id: z.string().trim().min(1).describe("ID do incidente a resolver."),
});

function asToolResult(payload: unknown): string {
  return JSON.stringify(payload);
}

function errorResult(error: unknown): string {
  return asToolResult({ ok: false, error: toErrorPayload(error) });
}

export function createAgentTools(opsStore: OpsStore = defaultStore): StructuredToolInterface[] {
  const listAlerts = tool(
    async ({ status }) => {
      try {
        return asToolResult({ ok: true, alerts: await opsStore.listAlerts(status) });
      } catch (error) {
        return errorResult(error);
      }
    },
    {
      name: "list_alerts",
      description:
        "Lista os alertas de monitoramento. Use quando o plantonista perguntar o que está disparando, o estado dos serviços ou 'como está o plantão'. status: firing | resolved | all.",
      schema: listAlertsInputSchema,
    },
  );

  const openIncident = tool(
    async ({ title, service, severity }) => {
      try {
        return asToolResult({
          ok: true,
          incident: await opsStore.openIncident({ title, service, severity }),
        });
      } catch (error) {
        return errorResult(error);
      }
    },
    {
      name: "open_incident",
      description:
        "Abre um incidente operacional para um serviço. Use quando um alerta crítico exigir acompanhamento formal.",
      schema: openIncidentInputSchema,
    },
  );

  const resolveIncident = tool(
    async ({ id }) => {
      try {
        return asToolResult({ ok: true, incident: await opsStore.resolveIncident(id) });
      } catch (error) {
        return errorResult(error);
      }
    },
    {
      name: "resolve_incident",
      description:
        "Resolve um incidente existente pelo identificador. Use apenas quando o incidente já estiver tratado.",
      schema: resolveIncidentInputSchema,
    },
  );

  return [listAlerts, openIncident, resolveIncident];
}

export const opsTools = createAgentTools();
