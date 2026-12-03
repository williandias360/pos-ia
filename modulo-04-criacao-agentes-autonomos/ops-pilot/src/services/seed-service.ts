import { DatabaseConfigError, SeedGuardError } from "../agents/errors.js";
import { createDatabase, type DatabaseModels } from "../models/index.js";
import { buildSeedData, type SeedData } from "../store/fixtures.js";
import { DEFAULT_SEED_FILE, saveSeedFile } from "../store/seed-file.js";

export interface SeedSummary {
  services: number;
  alerts: number;
  firing: number;
  resolved: number;
  incidents: number;
  openIncidents: number;
  resolvedIncidents: number;
}

export function summarizeSeedData(data: SeedData): SeedSummary {
  return {
    services: data.services.length,
    alerts: data.alerts.length,
    firing: data.alerts.filter((alert) => alert.status === "firing").length,
    resolved: data.alerts.filter((alert) => alert.status === "resolved").length,
    incidents: data.incidents.length,
    openIncidents: data.incidents.filter((incident) => incident.status === "open").length,
    resolvedIncidents: data.incidents.filter((incident) => incident.status === "resolved").length,
  };
}

export interface SeedGuardInput {
  env?: NodeJS.ProcessEnv;
  force?: boolean;
  databaseUrl?: string;
}

export function assertSeedAllowed(input: SeedGuardInput = {}): string {
  const env = input.env ?? process.env;
  const databaseUrl = input.databaseUrl ?? env.DATABASE_URL;

  if (!databaseUrl || databaseUrl.trim().length === 0) {
    throw new DatabaseConfigError(
      "DATABASE_URL é obrigatória para o seed. Exporte a variável no shell; o comando não lê .env.",
    );
  }

  if (env.NODE_ENV === "production" && !(input.force ?? false)) {
    throw new SeedGuardError(
      "Seed recusado em NODE_ENV=production. Use --force explicitamente para confirmar.",
    );
  }

  return databaseUrl;
}

export interface SeedOptions extends SeedGuardInput {
  models?: DatabaseModels;
}

export interface JsonSeedOptions {
  filePath?: string;
  data?: SeedData;
}

/**
 * Grava o cenário determinístico em um arquivo JSON usado como base em memória.
 * Não requer Postgres e é o caminho padrão do CLI de seed.
 */
export function seedJsonFile(options: JsonSeedOptions = {}): SeedSummary {
  const data = options.data ?? buildSeedData();
  const summary = summarizeSeedData(data);
  saveSeedFile(data, options.filePath ?? DEFAULT_SEED_FILE);
  return summary;
}

function assertCounts(actual: SeedSummary, expected: SeedSummary): void {
  const keys = Object.keys(expected) as (keyof SeedSummary)[];
  const mismatches = keys.filter((key) => actual[key] !== expected[key]);

  if (mismatches.length > 0) {
    const details = mismatches
      .map((key) => `${key}: esperado ${expected[key]}, obtido ${actual[key]}`)
      .join("; ");
    throw new SeedGuardError(`Contagens do seed divergentes. ${details}`);
  }
}

export async function runSeed(options: SeedOptions = {}): Promise<SeedSummary> {
  const databaseUrl = assertSeedAllowed(options);
  const models = options.models ?? createDatabase(databaseUrl);
  const data = buildSeedData();
  const expected = summarizeSeedData(data);

  await models.sequelize.sync({ force: true });

  const summary = await models.sequelize.transaction(async (transaction) => {
    await models.Service.bulkCreate(
      data.services.map((service) => ({
        id: service.id,
        name: service.name,
        criticality: service.criticality,
        createdAt: new Date(service.createdAt),
        updatedAt: new Date(service.updatedAt),
      })),
      { transaction },
    );

    await models.Alert.bulkCreate(
      data.alerts.map((alert) => ({
        id: alert.id,
        serviceId: alert.serviceId,
        title: alert.title,
        severity: alert.severity,
        status: alert.status,
        createdAt: new Date(alert.createdAt),
        resolvedAt: alert.resolvedAt ? new Date(alert.resolvedAt) : null,
      })),
      { transaction },
    );

    await models.Incident.bulkCreate(
      data.incidents.map((incident) => ({
        id: incident.id,
        title: incident.title,
        serviceId: incident.serviceId,
        severity: incident.severity,
        status: incident.status,
        openedAt: new Date(incident.openedAt),
        resolvedAt: incident.resolvedAt ? new Date(incident.resolvedAt) : null,
        createdAt: new Date(incident.createdAt),
        updatedAt: new Date(incident.updatedAt),
      })),
      { transaction },
    );

    const [services, alerts, firing, resolved, incidents, openIncidents, resolvedIncidents] =
      await Promise.all([
        models.Service.count({ transaction }),
        models.Alert.count({ transaction }),
        models.Alert.count({ where: { status: "firing" }, transaction }),
        models.Alert.count({ where: { status: "resolved" }, transaction }),
        models.Incident.count({ transaction }),
        models.Incident.count({ where: { status: "open" }, transaction }),
        models.Incident.count({ where: { status: "resolved" }, transaction }),
      ]);

    return { services, alerts, firing, resolved, incidents, openIncidents, resolvedIncidents };
  });

  assertCounts(summary, expected);
  return summary;
}
