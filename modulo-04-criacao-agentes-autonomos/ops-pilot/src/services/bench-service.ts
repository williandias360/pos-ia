import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { UnknownScenarioError } from "../agents/errors.js";
import { createPlanAndExecuteStrategy } from "../agents/plan-and-execute.js";
import type { Replanner } from "../agents/plan-and-execute.js";
import { createReactStrategy } from "../agents/react.js";
import {
  DEFAULT_MAX_ITERATIONS,
  type ReasoningStrategy,
  type RunMetrics,
} from "../agents/strategy.js";
import { createAgentTools } from "../agents/tools.js";
import { buildSeedData, type SeedData } from "../store/fixtures.js";
import { InMemoryOpsStore } from "../store/in-memory.js";
import type { Alert, Incident, OpsStore, Service } from "../store/ops-store.js";

export type ScenarioId = "C1" | "C2" | "C3";
export type BenchStrategyName = "react" | "plan-and-execute";

export const BENCH_STRATEGY_NAMES: readonly BenchStrategyName[] = [
  "react",
  "plan-and-execute",
];

export interface ScenarioVerification {
  ok: boolean;
  detail: string;
}

export interface BenchScenario {
  id: ScenarioId;
  title: string;
  objective: string;
  verify(store: OpsStore, baseline: SeedData): Promise<ScenarioVerification>;
}

export interface BenchRun {
  scenario: ScenarioId;
  strategy: BenchStrategyName;
  success: boolean;
  detail: string;
  metrics: RunMetrics;
}

const CATALOG_SERVICE: Service = {
  id: "svc-catalog",
  name: "Catálogo",
  criticality: "medium",
  createdAt: "2026-11-18T08:00:00.000Z",
  updatedAt: "2026-11-18T08:00:00.000Z",
};

const CATALOG_ALERT: Alert = {
  id: "alert-007",
  serviceId: "svc-catalog",
  title: "Cache do catálogo expirado",
  severity: "medium",
  status: "firing",
  createdAt: "2026-11-23T09:20:00.000Z",
  resolvedAt: null,
};

/**
 * The bench runs on its own baseline: the application seed plus a catalog
 * service and alert. The catalog target is otherwise impossible to discover
 * with the available tools, and the extra firing alert keeps the mandated
 * critical-alert count unchanged (still exactly one).
 */
export function buildBenchSeedData(): SeedData {
  const base = buildSeedData();

  return {
    services: [...base.services, { ...CATALOG_SERVICE }],
    alerts: [...base.alerts, { ...CATALOG_ALERT }],
    incidents: base.incidents,
    runbooks: base.runbooks,
  };
}

/** Fresh, deterministic store per run. Never touches data/ops-store.json. */
export function createBenchStore(baseline: SeedData = buildBenchSeedData()): OpsStore {
  let sequence = 0;

  return new InMemoryOpsStore({
    data: baseline,
    idGenerator: () => `bench-${String((sequence += 1)).padStart(3, "0")}`,
    now: () => "2026-12-01T12:00:00.000Z",
  });
}

function baselineIncidentsUnchanged(incidents: Incident[], baseline: Incident[]): boolean {
  if (incidents.length < baseline.length) {
    return false;
  }

  return baseline.every((expected) => {
    const actual = incidents.find((incident) => incident.id === expected.id);
    return actual !== undefined && actual.status === expected.status;
  });
}

function baselineAlertsUnchanged(alerts: Alert[], baseline: Alert[]): boolean {
  if (alerts.length !== baseline.length) {
    return false;
  }

  return baseline.every((expected) => {
    const actual = alerts.find((alert) => alert.id === expected.id);
    return actual !== undefined && actual.status === expected.status;
  });
}

function describeIncident(incident: Incident): string {
  return `${incident.serviceId}(${incident.severity}, ${incident.status})`;
}

function newIncidents(incidents: Incident[], baseline: SeedData): Incident[] {
  const baselineIds = new Set(baseline.incidents.map((incident) => incident.id));
  return incidents.filter((incident) => !baselineIds.has(incident.id));
}

async function verifyDirect(
  store: OpsStore,
  baseline: SeedData,
): Promise<ScenarioVerification> {
  const alerts = await store.listAlerts("all");
  const incidents = await store.listIncidents();
  const criticalFiring = alerts.filter(
    (alert) => alert.status === "firing" && alert.severity === "critical",
  ).length;

  const ok =
    baselineAlertsUnchanged(alerts, baseline.alerts) &&
    baselineIncidentsUnchanged(incidents, baseline.incidents) &&
    incidents.length === baseline.incidents.length &&
    criticalFiring === 1;

  return {
    ok,
    detail: ok
      ? "1 alerta crítico em disparo; estado do store inalterado"
      : `esperado estado inalterado com 1 crítico em disparo; incidentes=${incidents.length}, alertas=${alerts.length}, críticos=${criticalFiring}`,
  };
}

const C2_SERVICES = ["svc-checkout", "svc-payments", "svc-catalog"] as const;
const C2_SEVERITY = "high";

async function verifyStructured(
  store: OpsStore,
  baseline: SeedData,
): Promise<ScenarioVerification> {
  const incidents = await store.listIncidents();
  const created = newIncidents(incidents, baseline);
  const services = created.map((incident) => incident.serviceId);

  const orderOk =
    created.length === C2_SERVICES.length &&
    C2_SERVICES.every((service, index) => services[index] === service);
  const severityOk =
    created.length === C2_SERVICES.length &&
    created.every((incident) => incident.severity === C2_SEVERITY);
  const resolvedOk =
    created.length === C2_SERVICES.length &&
    created[0]?.status === "resolved" &&
    created.slice(1).every((incident) => incident.status === "open");
  const baselineOk = baselineIncidentsUnchanged(incidents, baseline.incidents);
  const ok = orderOk && severityOk && resolvedOk && baselineOk;
  const actual =
    created.length > 0 ? created.map(describeIncident).join(", ") : "nenhum";

  return {
    ok,
    detail: ok
      ? "3 incidentes sev2=high na ordem checkout, payments, catalog; primeiro resolvido"
      : `esperado 3 incidentes high (checkout, payments, catalog) com o primeiro resolvido; obtido: ${actual}`,
  };
}

async function verifyDynamic(
  store: OpsStore,
  baseline: SeedData,
): Promise<ScenarioVerification> {
  const firing = await store.listAlerts("firing");
  const incidents = await store.listIncidents();
  const created = newIncidents(incidents, baseline);
  const oldest = [...firing].sort((left, right) =>
    left.createdAt.localeCompare(right.createdAt),
  )[0];
  const expectedService = oldest?.serviceId;

  const ok =
    created.length === 1 &&
    created[0]?.serviceId === expectedService &&
    created[0]?.status === "open" &&
    baselineIncidentsUnchanged(incidents, baseline.incidents);
  const actual =
    created.length > 0 ? created.map(describeIncident).join(", ") : "nenhum";
  const remaining = Math.max(0, firing.length - created.length);

  return {
    ok,
    detail: ok
      ? `1 incidente aberto para ${expectedService}; ${remaining} alertas disparados restantes`
      : `esperado 1 incidente aberto para ${expectedService ?? "desconhecido"}; obtido: ${actual}`,
  };
}

export const BENCH_SCENARIOS: readonly BenchScenario[] = [
  {
    id: "C1",
    title: "direto",
    objective: "quantos alertas críticos estão disparando?",
    verify: verifyDirect,
  },
  {
    id: "C2",
    title: "estruturado",
    objective:
      "abra três incidentes sev2 (severidade high) para checkout, payment e catalog, nessa mesma ordem, e resolva o primeiro.",
    verify: verifyStructured,
  },
  {
    id: "C3",
    title: "dinâmico",
    objective:
      "dos alertas disparados, abra um incidente para o mais antigo e diga quantos sobraram.",
    verify: verifyDynamic,
  },
];

export function resolveScenarioIds(requested?: string[]): ScenarioId[] {
  const available = BENCH_SCENARIOS.map((scenario) => scenario.id);

  if (!requested) {
    return [...available];
  }

  const unique = [
    ...new Set(
      requested
        .map((value) => value.trim().toUpperCase())
        .filter((value) => value.length > 0),
    ),
  ];
  const unknown = unique.filter(
    (value) => !available.includes(value as ScenarioId),
  );

  if (unknown.length > 0) {
    throw new UnknownScenarioError(unknown.join(", "), available);
  }

  return unique as ScenarioId[];
}

function getScenario(id: ScenarioId): BenchScenario {
  const scenario = BENCH_SCENARIOS.find((candidate) => candidate.id === id);

  if (!scenario) {
    throw new UnknownScenarioError(id, BENCH_SCENARIOS.map((item) => item.id));
  }

  return scenario;
}

/**
 * Deterministic replacement for the LLM replanner: keep running the plan and
 * finish when there are no steps left. Used by `--no-replanner`.
 */
export function createNoReplanner(): Replanner {
  return {
    async replan(state) {
      if (state.remainingSteps.length === 0) {
        return {
          decision: "finish",
          remainingSteps: [],
          critique: "Plano concluído sem replanner.",
        };
      }

      return {
        decision: "continue",
        remainingSteps: state.remainingSteps,
        critique: "Seguindo o plano sem replanner.",
      };
    },
  };
}

export interface BenchStrategyFactoryOptions {
  name: BenchStrategyName;
  llm: BaseChatModel;
  tools: StructuredToolInterface[];
  noReplanner: boolean;
}

export type BenchStrategyFactory = (
  options: BenchStrategyFactoryOptions,
) => ReasoningStrategy;

const createDefaultStrategy: BenchStrategyFactory = ({
  name,
  llm,
  tools,
  noReplanner,
}) => {
  if (name === "react") {
    return createReactStrategy({ llm, tools });
  }

  return createPlanAndExecuteStrategy({
    llm,
    tools,
    ...(noReplanner ? { replanner: createNoReplanner() } : {}),
  });
};

export interface RunBenchOptions {
  llm: BaseChatModel;
  scenarios?: ScenarioId[];
  noReplanner?: boolean;
  maxIterations?: number;
  strategyFactory?: BenchStrategyFactory;
  storeFactory?: (baseline: SeedData) => OpsStore;
}

export async function runBench(options: RunBenchOptions): Promise<BenchRun[]> {
  const scenarioIds = options.scenarios ?? BENCH_SCENARIOS.map((scenario) => scenario.id);
  const strategyFactory = options.strategyFactory ?? createDefaultStrategy;
  const storeFactory = options.storeFactory ?? createBenchStore;
  const maxIterations = options.maxIterations ?? DEFAULT_MAX_ITERATIONS;
  const runs: BenchRun[] = [];

  for (const scenarioId of scenarioIds) {
    const scenario = getScenario(scenarioId);

    for (const strategyName of BENCH_STRATEGY_NAMES) {
      const baseline = buildBenchSeedData();
      const store = storeFactory(baseline);
      const strategy = strategyFactory({
        name: strategyName,
        llm: options.llm,
        tools: createAgentTools(store),
        noReplanner: options.noReplanner ?? false,
      });

      try {
        const result = await strategy.run(
          { objective: scenario.objective },
          { maxIterations },
        );
        const verification = await scenario.verify(store, baseline);

        runs.push({
          scenario: scenario.id,
          strategy: strategyName,
          success: verification.ok,
          detail: verification.detail,
          metrics: result.metrics,
        });
      } catch (error) {
        runs.push({
          scenario: scenario.id,
          strategy: strategyName,
          success: false,
          detail: error instanceof Error ? error.message : String(error),
          metrics: { llmCalls: 0, latencyMs: 0 },
        });
      }
    }
  }

  return runs;
}

export function formatBenchTable(runs: BenchRun[]): string {
  const header = "| Cenário | Estratégia | Acerto | llmCalls | latencyMs |";
  const divider = "|---------|------------|--------|----------|-----------|";
  const rows = runs.map(
    (run) =>
      `| ${run.scenario} | ${run.strategy} | ${run.success ? "sim" : "não"} | ${run.metrics.llmCalls} | ${run.metrics.latencyMs} |`,
  );

  return [header, divider, ...rows].join("\n");
}

export function formatBenchDetails(runs: BenchRun[]): string {
  return runs
    .filter((run) => !run.success)
    .map((run) => `- ${run.scenario}/${run.strategy}: ${run.detail}`)
    .join("\n");
}
