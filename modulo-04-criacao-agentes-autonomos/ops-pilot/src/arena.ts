#!/usr/bin/env node
import { parseArgs } from "node:util";
import { z } from "zod";
import { DomainError } from "./agents/errors.js";
import { createChatModelFromEnv } from "./agents/model.js";
import { createPlanAndExecuteStrategy } from "./agents/plan-and-execute.js";
import { createReactStrategy } from "./agents/react.js";
import { withReflection } from "./agents/reflection.js";
import { createAgentTools } from "./agents/tools.js";
import {
  ALL_STRATEGY_NAMES,
  BASE_STRATEGY_NAMES,
  DEFAULT_OBJECTIVE,
  formatArenaOutput,
  resolveStrategyNames,
  runArena,
  type StrategyRegistry,
} from "./services/arena-service.js";
import { InMemoryOpsStore } from "./store/in-memory.js";
import { DEFAULT_SEED_FILE } from "./store/seed-file.js";

const USAGE = [
  "Uso: npm run arena -- [objetivo] [opções]",
  "",
  "Opções:",
  `  --strategies <nomes>    Lista separada por vírgulas (${ALL_STRATEGY_NAMES.join(", ")}).`,
  "  --max-iterations <n>    Inteiro entre 1 e 32 (padrão: 8).",
  "  --help                  Mostra esta ajuda.",
].join("\n");

const objectiveSchema = z
  .string()
  .trim()
  .min(1, "O objetivo não pode ser vazio.")
  .max(2000, "O objetivo deve ter no máximo 2000 caracteres.");

const maxIterationsSchema = z.coerce
  .number({ invalid_type_error: "O limite de iterações deve ser numérico." })
  .int("O limite de iterações deve ser inteiro.")
  .min(1, "O limite de iterações deve ser maior ou igual a 1.")
  .max(32, "O limite de iterações deve ser no máximo 32.");

function buildRegistry(): StrategyRegistry {
  const store = new InMemoryOpsStore({ filePath: DEFAULT_SEED_FILE });
  const tools = createAgentTools(store);
  const llm = createChatModelFromEnv();

  const react = createReactStrategy({ llm, tools });
  const planAndExecute = createPlanAndExecuteStrategy({ llm, tools });

  return {
    react,
    "plan-and-execute": planAndExecute,
    "reflect:react": withReflection(react, { llm }),
    "reflect:plan-and-execute": withReflection(planAndExecute, { llm }),
  };
}

async function main(): Promise<number> {
  let parsed;

  try {
    parsed = parseArgs({
      args: process.argv.slice(2),
      allowPositionals: true,
      options: {
        strategies: { type: "string" },
        "max-iterations": { type: "string" },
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

  const objectiveResult = objectiveSchema.safeParse(
    parsed.positionals.length > 0 ? parsed.positionals.join(" ") : DEFAULT_OBJECTIVE,
  );

  if (!objectiveResult.success) {
    console.error(objectiveResult.error.issues.map((issue) => issue.message).join("\n"));
    return 1;
  }

  const maxIterationsResult = maxIterationsSchema.safeParse(
    parsed.values["max-iterations"] ?? "8",
  );

  if (!maxIterationsResult.success) {
    console.error(maxIterationsResult.error.issues.map((issue) => issue.message).join("\n"));
    return 1;
  }

  const requested =
    typeof parsed.values.strategies === "string"
      ? parsed.values.strategies.split(",")
      : undefined;

  const names = requested
    ? resolveStrategyNames([...ALL_STRATEGY_NAMES], requested)
    : [...BASE_STRATEGY_NAMES];
  const registry = buildRegistry();
  const runs = await runArena({
    objective: objectiveResult.data,
    registry,
    strategies: names,
    maxIterations: maxIterationsResult.data,
  });

  console.log(formatArenaOutput(runs));
  return 0;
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
      console.error("Falha inesperada na arena.");
    }

    process.exitCode = 1;
  });
