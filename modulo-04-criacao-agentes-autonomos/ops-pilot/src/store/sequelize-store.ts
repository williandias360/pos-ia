import { randomUUID } from "node:crypto";
import { Op } from "sequelize";
import {
  IncidentAlreadyResolvedError,
  IncidentNotFoundError,
  ServiceNotFoundError,
} from "../agents/errors.js";
import type { DatabaseModels } from "../models/index.js";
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

function toIso(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }

  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toService(row: {
  id: string;
  name: string;
  criticality: Service["criticality"];
  createdAt: Date | string;
  updatedAt: Date | string;
}): Service {
  return {
    id: row.id,
    name: row.name,
    criticality: row.criticality,
    createdAt: toIso(row.createdAt) ?? "",
    updatedAt: toIso(row.updatedAt) ?? "",
  };
}

function toAlert(row: {
  id: string;
  serviceId: string;
  title: string;
  severity: Alert["severity"];
  status: Alert["status"];
  createdAt: Date | string;
  resolvedAt: Date | string | null;
}): Alert {
  return {
    id: row.id,
    serviceId: row.serviceId,
    title: row.title,
    severity: row.severity,
    status: row.status,
    createdAt: toIso(row.createdAt) ?? "",
    resolvedAt: toIso(row.resolvedAt),
  };
}

function toIncident(row: {
  id: string;
  title: string;
  serviceId: string;
  severity: Incident["severity"];
  status: Incident["status"];
  openedAt: Date | string;
  resolvedAt: Date | string | null;
  summary?: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}): Incident {
  return {
    id: row.id,
    title: row.title,
    serviceId: row.serviceId,
    severity: row.severity,
    status: row.status,
    openedAt: toIso(row.openedAt) ?? "",
    resolvedAt: toIso(row.resolvedAt),
    summary: row.summary ?? null,
    createdAt: toIso(row.createdAt) ?? "",
    updatedAt: toIso(row.updatedAt) ?? "",
  };
}

export interface SequelizeOpsStoreOptions {
  idGenerator?: () => string;
  now?: () => Date;
}

export class SequelizeOpsStore implements OpsStore {
  private readonly idGenerator: () => string;
  private readonly now: () => Date;

  constructor(
    private readonly models: DatabaseModels,
    options: SequelizeOpsStoreOptions = {},
  ) {
    this.idGenerator = options.idGenerator ?? (() => randomUUID());
    this.now = options.now ?? (() => new Date());
  }

  async listAlerts(filter: AlertFilter = "all"): Promise<Alert[]> {
    const where = filter === "all" ? {} : { status: filter };
    const rows = await this.models.Alert.findAll({ where, order: [["createdAt", "ASC"]] });
    return rows.map(toAlert);
  }

  async getService(idOrName: string): Promise<Service | undefined> {
    const row = await this.models.Service.findOne({
      where: { [Op.or]: [{ id: idOrName }, { name: idOrName }] },
    });

    return row ? toService(row) : undefined;
  }

  async openIncident(input: OpenIncidentInput): Promise<Incident> {
    const service = await this.getService(input.service);

    if (!service) {
      throw new ServiceNotFoundError(input.service);
    }

    const timestamp = this.now();
    const row = await this.models.Incident.create({
      id: this.idGenerator(),
      title: input.title,
      serviceId: service.id,
      severity: input.severity,
      status: "open",
      openedAt: timestamp,
      resolvedAt: null,
      createdAt: timestamp,
      updatedAt: timestamp,
    });

    return toIncident(row);
  }

  async resolveIncident(id: string): Promise<Incident> {
    const row = await this.models.Incident.findByPk(id);

    if (!row) {
      throw new IncidentNotFoundError(id);
    }

    if (row.status === "resolved") {
      throw new IncidentAlreadyResolvedError(id);
    }

    const timestamp = this.now();
    row.status = "resolved";
    row.resolvedAt = timestamp;
    row.updatedAt = timestamp;
    await row.save();

    return toIncident(row);
  }

  async listIncidents(filter: IncidentFilter = "all"): Promise<Incident[]> {
    const where = filter === "all" ? {} : { status: filter };
    const rows = await this.models.Incident.findAll({
      where,
      order: [["openedAt", "ASC"]],
    });
    return rows.map(toIncident);
  }

  async getRunbook(_service: string): Promise<Runbook | undefined> {
    return undefined;
  }
}
