import type { Alert, Incident, Runbook, Service } from "./ops-store.js";

export interface SeedData {
  services: Service[];
  alerts: Alert[];
  incidents: Incident[];
  runbooks: Runbook[];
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
    summary: null,
    createdAt: "2026-11-23T09:15:00.000Z",
    updatedAt: "2026-11-23T09:15:00.000Z",
  },
];

const RUNBOOKS: Runbook[] = [
  {
    id: "rb-checkout",
    serviceId: "svc-checkout",
    title: "Runbook de Checkout",
    content:
      "1. Confirme a taxa de erro 5xx e o latency p95 no painel de checkout. 2. Verifique logs de pagamento e filas de pedidos. 3. Se o erro persistir, acione o time de pagamentos e comunique o plantão.",
    createdAt: "2026-11-18T08:00:00.000Z",
    updatedAt: "2026-11-18T08:00:00.000Z",
  },
  {
    id: "rb-payments",
    serviceId: "svc-payments",
    title: "Runbook de Pagamentos",
    content:
      "1. Verifique latência p95, erros do provedor e status das filas de cobrança. 2. Confirme se o incidente é do provedor externo. 3. Se necessário, ative o modo de contingência e escalone para o time financeiro.",
    createdAt: "2026-11-18T08:00:00.000Z",
    updatedAt: "2026-11-18T08:00:00.000Z",
  },
  {
    id: "rb-auth",
    serviceId: "svc-auth",
    title: "Runbook de Autenticação",
    content:
      "1. Verifique falhas de login, emissão de tokens e latência do provedor de identidade. 2. Confirme o impacto em checkout e pagamentos. 3. Rotacione chaves apenas com aprovação e escale para segurança.",
    createdAt: "2026-11-18T08:00:00.000Z",
    updatedAt: "2026-11-18T08:00:00.000Z",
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

function cloneRunbook(runbook: Runbook): Runbook {
  return { ...runbook };
}

export function buildSeedData(): SeedData {
  return {
    services: SERVICES.map(cloneService),
    alerts: ALERTS.map(cloneAlert),
    incidents: INCIDENTS.map(cloneIncident),
    runbooks: RUNBOOKS.map(cloneRunbook),
  };
}
