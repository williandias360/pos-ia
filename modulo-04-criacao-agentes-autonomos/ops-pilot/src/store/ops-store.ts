export type Criticality = "low" | "medium" | "high" | "critical";
export type AlertStatus = "firing" | "resolved";
export type AlertFilter = AlertStatus | "all";
export type IncidentStatus = "open" | "resolved";
export type IncidentFilter = IncidentStatus | "all";

export interface Service {
  id: string;
  name: string;
  criticality: Criticality;
  createdAt: string;
  updatedAt: string;
}

export interface Alert {
  id: string;
  serviceId: string;
  title: string;
  severity: Criticality;
  status: AlertStatus;
  createdAt: string;
  resolvedAt: string | null;
}

export interface Incident {
  id: string;
  title: string;
  serviceId: string;
  severity: Criticality;
  status: IncidentStatus;
  openedAt: string;
  resolvedAt: string | null;
  summary: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Runbook {
  id: string;
  serviceId: string;
  title: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface OpenIncidentInput {
  title: string;
  service: string;
  severity: Criticality;
}

export interface OpsStore {
  listAlerts(filter?: AlertFilter): Promise<Alert[]>;
  getService(idOrName: string): Promise<Service | undefined>;
  openIncident(input: OpenIncidentInput): Promise<Incident>;
  resolveIncident(id: string): Promise<Incident>;
  listIncidents(filter?: IncidentFilter): Promise<Incident[]>;
  getRunbook(service: string): Promise<Runbook | undefined>;
}
