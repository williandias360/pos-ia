import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  LIST_ALERTS_TOOL_DESCRIPTION,
  LIST_ALERTS_TOOL_NAME,
  OPEN_INCIDENT_TOOL_DESCRIPTION,
  OPEN_INCIDENT_TOOL_NAME,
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
  type OpsToolResult,
} from "../services/ops-tool-service.js";
import type { OpsStore } from "../store/ops-store.js";

export const OPSPILOT_MCP_SERVER_NAME = "opspilot";
export const OPSPILOT_MCP_SERVER_VERSION = "0.1.0";

export interface CreateOpsMcpServerOptions {
  store: OpsStore;
  version?: string;
}

function toCallToolResult<T extends object>(result: OpsToolResult<T>) {
  return {
    content: [{ type: "text" as const, text: serializeToolResult(result) }],
    isError: !result.ok,
  };
}

export function createOpsMcpServer(
  options: CreateOpsMcpServerOptions,
): McpServer {
  const server = new McpServer({
    name: OPSPILOT_MCP_SERVER_NAME,
    version: options.version ?? OPSPILOT_MCP_SERVER_VERSION,
  });

  server.registerTool(
    LIST_ALERTS_TOOL_NAME,
    {
      description: LIST_ALERTS_TOOL_DESCRIPTION,
      inputSchema: listAlertsInputSchema.shape,
    },
    async ({ status }) =>
      toCallToolResult(await listAlertsResult(options.store, status)),
  );

  server.registerTool(
    OPEN_INCIDENT_TOOL_NAME,
    {
      description: OPEN_INCIDENT_TOOL_DESCRIPTION,
      inputSchema: openIncidentInputSchema.shape,
    },
    async ({ title, service, severity }) =>
      toCallToolResult(
        await openIncidentResult(options.store, { title, service, severity }),
      ),
  );

  server.registerTool(
    RESOLVE_INCIDENT_TOOL_NAME,
    {
      description: RESOLVE_INCIDENT_TOOL_DESCRIPTION,
      inputSchema: resolveIncidentInputSchema.shape,
    },
    async ({ id }) => toCallToolResult(await resolveIncidentResult(options.store, id)),
  );

  return server;
}
