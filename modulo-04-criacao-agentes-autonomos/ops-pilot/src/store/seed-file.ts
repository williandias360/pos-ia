import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { z } from "zod";
import type { SeedData } from "./fixtures.js";

const criticalitySchema = z.enum(["low", "medium", "high", "critical"]);

const serviceSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(120),
  criticality: criticalitySchema,
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

const alertSchema = z.object({
  id: z.string().min(1),
  serviceId: z.string().min(1),
  title: z.string().min(1).max(200),
  severity: criticalitySchema,
  status: z.enum(["firing", "resolved"]),
  createdAt: z.string().min(1),
  resolvedAt: z.string().min(1).nullable(),
});

const incidentSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1).max(200),
  serviceId: z.string().min(1),
  severity: criticalitySchema,
  status: z.enum(["open", "resolved"]),
  openedAt: z.string().min(1),
  resolvedAt: z.string().min(1).nullable(),
  summary: z.string().max(2000).nullable().default(null),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

const runbookSchema = z.object({
  id: z.string().min(1),
  serviceId: z.string().min(1),
  title: z.string().min(1).max(200),
  content: z.string().min(1),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

export const seedDataSchema = z.object({
  services: z.array(serviceSchema),
  alerts: z.array(alertSchema),
  incidents: z.array(incidentSchema),
  runbooks: z.array(runbookSchema).default([]),
});

export const DEFAULT_SEED_FILE = resolve(process.cwd(), "data", "ops-store.json");

export function serializeSeedData(data: SeedData): string {
  return `${JSON.stringify(data, null, 2)}\n`;
}

export function parseSeedData(raw: string): SeedData {
  return seedDataSchema.parse(JSON.parse(raw));
}

export function loadSeedFile(filePath: string = DEFAULT_SEED_FILE): SeedData | undefined {
  if (!existsSync(filePath)) {
    return undefined;
  }

  return parseSeedData(readFileSync(filePath, "utf8"));
}

export function saveSeedFile(data: SeedData, filePath: string = DEFAULT_SEED_FILE): void {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, serializeSeedData(data), "utf8");
}
