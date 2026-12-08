import { toErrorPayload } from "../agents/errors.js";
import type {
  Alert,
  AlertFilter,
  Incident,
  OpenIncidentInput,
  OpsStore,
} from "../store/ops-store.js";

export interface OpsToolError {
  code: string;
  message: string;
}

export type OpsToolFailure = {
  ok: false;
  error: OpsToolError;
};

export type OpsToolResult<T extends object> = ({ ok: true } & T) | OpsToolFailure;

function failure(error: unknown): OpsToolFailure {
  return { ok: false, error: toErrorPayload(error) };
}

export function serializeToolResult<T extends object>(
  result: OpsToolResult<T>,
): string {
  return JSON.stringify(result);
}

export async function listAlertsResult(
  store: OpsStore,
  status: AlertFilter,
): Promise<OpsToolResult<{ alerts: Alert[] }>> {
  try {
    return { ok: true, alerts: await store.listAlerts(status) };
  } catch (error) {
    return failure(error);
  }
}

export async function openIncidentResult(
  store: OpsStore,
  input: OpenIncidentInput,
): Promise<OpsToolResult<{ incident: Incident }>> {
  try {
    return { ok: true, incident: await store.openIncident(input) };
  } catch (error) {
    return failure(error);
  }
}

export async function resolveIncidentResult(
  store: OpsStore,
  id: string,
): Promise<OpsToolResult<{ incident: Incident }>> {
  try {
    return { ok: true, incident: await store.resolveIncident(id) };
  } catch (error) {
    return failure(error);
  }
}
