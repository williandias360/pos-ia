import type { Alert, Incident, Service } from "./ops-store.js";

export interface SeedData {
  services: Service[];
  alerts: Alert[];
  incidents: Incident[];
}

const SERVICES: Service[] = [
  {
    id: "svc-checkout",
    name: "Checkout",
    criticality: "critical",
    createdAt: "2026-11-18T08:00:00.000Z",
    updatedAt: "2026-11-18T08:00:00.000Z",
  },
  {
    id: "svc-payments",
    name: "Pagamentos",
    criticality: "critical",
    createdAt: "2026-11-18T08:00:00.000Z",
    updatedAt: "2026-11-18T08:00:00.000Z",
  },
  {
    id: "svc-auth",
    name: "Autenticação",
    criticality: "high",
    createdAt: "2026-11-18T08:00:00.000Z",
    updatedAt: "2026-11-18T08:00:00.000Z",
  },
  {
    id: "svc-search",
    name: "Busca",
    criticality: "medium",
    createdAt: "2026-11-18T08:00:00.000Z",
    updatedAt: "2026-11-18T08:00:00.000Z",
  },
  {
    id: "svc-notifications",
    name: "Notificações",
    criticality: "low",
    createdAt: "2026-11-18T08:00:00.000Z",
    updatedAt: "2026-11-18T08:00:00.000Z",
  },
];

const ALERTS: Alert[] = [
  {
    id: "alert-001",
    serviceId: "svc-checkout",
    title: "Taxa de erro 5xx acima de 5%",
    severity: "critical",
    status: "firing",
    createdAt: "2026-11-23T09:00:00.000Z",
    resolvedAt: null,
  },
  {
    id: "alert-002",
    serviceId: "svc-payments",
    title: "Latência p95 acima de 2s",
    severity: "high",
    status: "firing",
    createdAt: "2026-11-23T09:05:00.000Z",
    resolvedAt: null,
  },
  {
    id: "alert-003",
    serviceId: "svc-notifications",
    title: "Fila de e-mails acumulada",
    severity: "medium",
    status: "firing",
    createdAt: "2026-11-23T09:10:00.000Z",
    resolvedAt: null,
  },
  {
    id: "alert-004",
    serviceId: "svc-search",
    title: "Uso de CPU normalizado",
    severity: "low",
    status: "resolved",
    createdAt: "2026-11-20T08:00:00.000Z",
    resolvedAt: "2026-11-20T10:30:00.000Z",
  },
  {
    id: "alert-005",
    serviceId: "svc-auth",
    title: "Falha de login intermitente",
    severity: "high",
    status: "resolved",
    createdAt: "2026-11-21T11:00:00.000Z",
    resolvedAt: "2026-11-21T12:15:00.000Z",
  },
  {
    id: "alert-006",
    serviceId: "svc-payments",
    title: "Disco do banco acima de 80%",
    severity: "medium",
    status: "resolved",
    createdAt: "2026-11-22T14:00:00.000Z",
    resolvedAt: "2026-11-22T16:45:00.000Z",
  },
];

const INCIDENTS: Incident[] = [
  {
    id: "inc-001",
    title: "Checkout degradado",
    serviceId: "svc-checkout",
    severity: "critical",
    status: "open",
    openedAt: "2026-11-23T09:15:00.000Z",
    resolvedAt: null,
    createdAt: "2026-11-23T09:15:00.000Z",
    updatedAt: "2026-11-23T09:15:00.000Z",
  },
];

function cloneService(service: Service): Service {
  return { ...service };
}

function cloneAlert(alert: Alert): Alert {
  return { ...alert };
}

function cloneIncident(incident: Incident): Incident {
  return { ...incident };
}

export function buildSeedData(): SeedData {
  return {
    services: SERVICES.map(cloneService),
    alerts: ALERTS.map(cloneAlert),
    incidents: INCIDENTS.map(cloneIncident),
  };
}
