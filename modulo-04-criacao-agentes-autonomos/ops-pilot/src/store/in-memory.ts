import { randomUUID } from "node:crypto";
import {
  IncidentAlreadyResolvedError,
  IncidentNotFoundError,
  ServiceNotFoundError,
} from "../agents/errors.js";
import { buildSeedData, type SeedData } from "./fixtures.js";
import type {
  Alert,
  AlertFilter,
  Incident,
  IncidentFilter,
  OpsStore,
  OpenIncidentInput,
  Runbook,
  Service,
} from "./ops-store.js";
import { loadSeedFile, saveSeedFile } from "./seed-file.js";

export interface InMemoryOpsStoreOptions {
  data?: SeedData;
  idGenerator?: () => string;
  now?: () => string;
  /** Quando informado, o store lê e persiste o estado neste arquivo JSON. */
  filePath?: string;
}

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

export class InMemoryOpsStore implements OpsStore {
  private readonly services: Service[];
  private readonly alerts: Alert[];
  private readonly incidents: Incident[];
  private readonly runbooks: Runbook[];
  private readonly idGenerator: () => string;
  private readonly now: () => string;
  private readonly filePath?: string;

  constructor(options: InMemoryOpsStoreOptions = {}) {
    const loaded = options.filePath ? loadSeedFile(options.filePath) : undefined;
    const data = options.data ?? loaded ?? buildSeedData();

    this.services = data.services.map(cloneService);
    this.alerts = data.alerts.map(cloneAlert);
    this.incidents = data.incidents.map(cloneIncident);
    this.runbooks = (data.runbooks ?? []).map(cloneRunbook);
    this.idGenerator = options.idGenerator ?? (() => randomUUID());
    this.now = options.now ?? (() => new Date().toISOString());
    this.filePath = options.filePath;

    if (this.filePath && !loaded) {
      this.persist();
    }
  }

  private snapshot(): SeedData {
    return {
      services: this.services.map(cloneService),
      alerts: this.alerts.map(cloneAlert),
      incidents: this.incidents.map(cloneIncident),
      runbooks: this.runbooks.map(cloneRunbook),
    };
  }

  private persist(): void {
    if (this.filePath) {
      saveSeedFile(this.snapshot(), this.filePath);
    }
  }

  async listAlerts(filter: AlertFilter = "all"): Promise<Alert[]> {
    const alerts =
      filter === "all" ? this.alerts : this.alerts.filter((alert) => alert.status === filter);

    return alerts.map(cloneAlert);
  }

  async getService(idOrName: string): Promise<Service | undefined> {
    const service = this.services.find(
      (candidate) => candidate.id === idOrName || candidate.name === idOrName,
    );

    return service ? cloneService(service) : undefined;
  }

  async openIncident(input: OpenIncidentInput): Promise<Incident> {
    const service = await this.getService(input.service);

    if (!service) {
      throw new ServiceNotFoundError(input.service);
    }

    const timestamp = this.now();
    const incident: Incident = {
      id: this.idGenerator(),
      title: input.title,
      serviceId: service.id,
      severity: input.severity,
      status: "open",
      openedAt: timestamp,
      resolvedAt: null,
      summary: null,
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    this.incidents.push(incident);
    this.persist();
    return cloneIncident(incident);
  }

  async resolveIncident(id: string): Promise<Incident> {
    const incident = this.incidents.find((candidate) => candidate.id === id);

    if (!incident) {
      throw new IncidentNotFoundError(id);
    }

    if (incident.status === "resolved") {
      throw new IncidentAlreadyResolvedError(id);
    }

    const timestamp = this.now();
    incident.status = "resolved";
    incident.resolvedAt = timestamp;
    incident.updatedAt = timestamp;
    this.persist();

    return cloneIncident(incident);
  }

  async listIncidents(filter: IncidentFilter = "all"): Promise<Incident[]> {
    const incidents =
      filter === "all"
        ? this.incidents
        : this.incidents.filter((incident) => incident.status === filter);

    return incidents.map(cloneIncident);
  }

  async getRunbook(service: string): Promise<Runbook | undefined> {
    const resolvedService = await this.getService(service);

    if (!resolvedService) {
      return undefined;
    }

    const runbook = this.runbooks.find(
      (candidate) => candidate.serviceId === resolvedService.id,
    );

    return runbook ? cloneRunbook(runbook) : undefined;
  }
}

export interface CreateSeededStoreOptions {
  filePath?: string;
}

export function createSeededStore(options: CreateSeededStoreOptions = {}): InMemoryOpsStore {
  return new InMemoryOpsStore({ filePath: options.filePath });
}

export const store = createSeededStore();
