#!/usr/bin/env node
import { parseArgs } from "node:util";
import { z } from "zod";
import { DomainError } from "./agents/errors.js";
import { createChatModelFromEnv } from "./agents/model.js";
import {
  BENCH_SCENARIOS,
  formatBenchDetails,
  formatBenchTable,
  resolveScenarioIds,
  runBench,
} from "./services/bench-service.js";

const USAGE = [
  "Uso: npm run bench -- [opções]",
  "",
  "Opções:",
  `  --scenario <ids>       Cenários separados por vírgula (${BENCH_SCENARIOS.map((scenario) => scenario.id).join(", ")}).`,
  "  --no-replanner         Usa um replanner determinístico no plan-and-execute.",
  "  --help                 Mostra esta ajuda.",
  "",
  "Cenários:",
  ...BENCH_SCENARIOS.map(
    (scenario) => `  ${scenario.id} (${scenario.title}): ${scenario.objective}`,
  ),
].join("\n");

const scenarioArgSchema = z
  .string()
  .trim()
  .min(1, "A lista de cenários não pode ser vazia.")
  .transform((value) =>
    value
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part.length > 0),
  );

async function main(): Promise<number> {
  let parsed;

  try {
    parsed = parseArgs({
      args: process.argv.slice(2),
      options: {
        scenario: { type: "string" },
        "no-replanner": { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    console.error(USAGE);
    return 2;
  }

  if (parsed.values.help) {
    console.log(USAGE);
    return 0;
  }

  let requested: string[] | undefined;

  if (typeof parsed.values.scenario === "string") {
    const result = scenarioArgSchema.safeParse(parsed.values.scenario);

    if (!result.success) {
      console.error(result.error.issues.map((issue) => issue.message).join("\n"));
      return 1;
    }

    requested = result.data;
  }

  const scenarios = resolveScenarioIds(requested);
  const noReplanner = parsed.values["no-replanner"] ?? false;
  const llm = createChatModelFromEnv();

  console.log(`Cenários: ${scenarios.join(", ")}`);
  console.log(`Replanner: ${noReplanner ? "desligado" : "ligado"}`);
  console.log("");

  const runs = await runBench({ llm, scenarios, noReplanner });
  console.log(formatBenchTable(runs));

  const successes = runs.filter((run) => run.success).length;
  console.log(`\nAcertos: ${successes}/${runs.length}`);

  const details = formatBenchDetails(runs);

  if (details.length > 0) {
    console.error(`\nFalhas:\n${details}`);
  }

  return successes === runs.length ? 0 : 1;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    if (error instanceof DomainError) {
      console.error(`${error.code}: ${error.message}`);
    } else if (error instanceof Error) {
      console.error(error.message);
    } else {
      console.error("Falha inesperada no bench.");
    }

    process.exitCode = 1;
  });
