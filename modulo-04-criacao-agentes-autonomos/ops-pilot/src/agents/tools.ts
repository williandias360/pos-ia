import { tool } from "@langchain/core/tools";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { z } from "zod";
import {
  PROVIDER_LABELS,
  fetchProviderStatus,
  formatProviderStatusFailure,
  type FetchLike,
} from "../services/provider-status-service.js";
import {
  LIST_ALERTS_TOOL_DESCRIPTION,
  LIST_ALERTS_TOOL_NAME,
  OPEN_INCIDENT_TOOL_DESCRIPTION,
  OPEN_INCIDENT_TOOL_NAME,
  OPS_TOOL_RESULT_HINT,
  RESOLVE_INCIDENT_TOOL_DESCRIPTION,
  RESOLVE_INCIDENT_TOOL_NAME,
  listAlertsInputSchema,
  openIncidentInputSchema,
  resolveIncidentInputSchema,
} from "../services/ops-tool-contracts.js";
import {
  listAlertsResult,
  openIncidentResult,
  resolveIncidentResult,
  serializeToolResult,
} from "../services/ops-tool-service.js";
import {
  ProviderStatusError,
  RunbookNotFoundError,
  ServiceNotFoundError,
  toErrorPayload,
} from "./errors.js";
import type { OpsStore } from "../store/ops-store.js";

export const incidentStatusFilterSchema = z.enum(["open", "resolved", "all"]);
export const providerStatusProviderSchema = z.enum(["github", "cloudflare"]);

export const listIncidentsInputSchema = z.object({
  status: incidentStatusFilterSchema
    .default("open")
    .describe(
      "Filtra incidentes por estado: open, resolved ou all. Default: open.",
    ),
});

export const consultarRunbookInputSchema = z.object({
  service: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .describe(
      "ID exato (ex.: svc-payments) ou nome exato (ex.: Pagamentos) do serviço cujo runbook será consultado.",
    ),
});

export const checkProviderStatusInputSchema = z.object({
  provider: providerStatusProviderSchema
    .default("github")
    .describe(
      "Provedor externo a consultar: github (GitHub) ou cloudflare (Cloudflare). Default: github.",
    ),
});

function asToolResult(payload: unknown): string {
  return JSON.stringify(payload);
}

function errorResult(error: unknown): string {
  return asToolResult({ ok: false, error: toErrorPayload(error) });
}

export interface CreateAgentToolsOptions {
  providerStatusFetch?: FetchLike;
  providerStatusTimeoutMs?: number;
}

export function createAgentTools(
  opsStore: OpsStore,
  options: CreateAgentToolsOptions = {},
): StructuredToolInterface[] {
  const listAlerts = tool(
    async ({ status }) => serializeToolResult(await listAlertsResult(opsStore, status)),
    {
      name: LIST_ALERTS_TOOL_NAME,
      description: LIST_ALERTS_TOOL_DESCRIPTION,
      schema: listAlertsInputSchema,
    },
  );

  const openIncident = tool(
    async ({ title, service, severity }) =>
      serializeToolResult(
        await openIncidentResult(opsStore, { title, service, severity }),
      ),
    {
      name: OPEN_INCIDENT_TOOL_NAME,
      description: OPEN_INCIDENT_TOOL_DESCRIPTION,
      schema: openIncidentInputSchema,
    },
  );

  const resolveIncident = tool(
    async ({ id }) => serializeToolResult(await resolveIncidentResult(opsStore, id)),
    {
      name: RESOLVE_INCIDENT_TOOL_NAME,
      description: RESOLVE_INCIDENT_TOOL_DESCRIPTION,
      schema: resolveIncidentInputSchema,
    },
  );

  const listIncidents = tool(
    async ({ status }) => {
      try {
        return asToolResult({ ok: true, incidents: await opsStore.listIncidents(status) });
      } catch (error) {
        return errorResult(error);
      }
    },
    {
      name: "list_incidents",
      description:
        "Lista incidentes operacionais por estado. Use para saber quais incidentes estão abertos, quais já foram resolvidos ou para revisar o histórico do plantão. Não use para listar alertas (use list_alerts) nem para abrir ou resolver incidentes (use open_incident ou resolve_incident). status aceita open, resolved ou all; default open. " +
        OPS_TOOL_RESULT_HINT,
      schema: listIncidentsInputSchema,
    },
  );

  const consultarRunbook = tool(
    async ({ service }) => {
      try {
        const resolvedService = await opsStore.getService(service);

        if (!resolvedService) {
          throw new ServiceNotFoundError(service);
        }

        const runbook = await opsStore.getRunbook(service);

        if (!runbook) {
          throw new RunbookNotFoundError(service);
        }

        return asToolResult({ ok: true, runbook });
      } catch (error) {
        return errorResult(error);
      }
    },
    {
      name: "consultar_runbook",
      description:
        "Consulta o runbook operacional de um serviço. Use quando precisar dos passos de triagem, mitigação ou escalonamento de checkout, payments ou auth. Não use para listar serviços ou incidentes. service aceita ID exato (ex.: svc-payments) ou nome exato (ex.: Pagamentos). " +
        OPS_TOOL_RESULT_HINT +
        " Erros esperados: SERVICE_NOT_FOUND e RUNBOOK_NOT_FOUND.",
      schema: consultarRunbookInputSchema,
    },
  );

  const checkProviderStatus = tool(
    async ({ provider }) => {
      try {
        return await fetchProviderStatus(provider, {
          fetchImpl: options.providerStatusFetch,
          timeoutMs: options.providerStatusTimeoutMs,
        });
      } catch (error) {
        if (error instanceof ProviderStatusError) {
          return formatProviderStatusFailure(error);
        }

        return `Não foi possível consultar o status do ${PROVIDER_LABELS[provider]}: erro inesperado.`;
      }
    },
    {
      name: "check_provider_status",
      description:
        "Consulta o status atual de um provedor externo (GitHub ou Cloudflare) na página pública de status. Use quando houver suspeita de problema externo, quando a dependência parecer fora do ar ou quando o plantonista perguntar 'é o nosso ou do provedor?'. Não use para listar alertas (use list_alerts), listar incidentes (use list_incidents), abrir incidente (use open_incident) ou resolver incidente (use resolve_incident); ela não altera nada. provider aceita github ou cloudflare; default: github. Timeout de 5s por tentativa, com no máximo uma nova tentativa em falha de rede, timeout ou 5xx. Retorna uma linha compacta com indicador e descrição; em falha, retorna uma linha de erro legível como observação, nunca uma exceção.",
      schema: checkProviderStatusInputSchema,
    },
  );

  return [
    listAlerts,
    openIncident,
    resolveIncident,
    listIncidents,
    consultarRunbook,
    checkProviderStatus,
  ];
}
