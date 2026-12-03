#!/usr/bin/env node
import { DomainError } from "../agents/errors.js";
import { runSeed, seedJsonFile } from "../services/seed-service.js";
import { DEFAULT_SEED_FILE } from "../store/seed-file.js";

function hasFlag(argv: string[], flag: string): boolean {
  return argv.includes(flag);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const force = hasFlag(argv, "--force");
  const useDatabase = hasFlag(argv, "--database");

  const summary = useDatabase ? await runSeed({ force }) : seedJsonFile();

  console.log("Seed concluído.");
  console.log(`Serviços: ${summary.services}`);
  console.log(`Alertas: ${summary.alerts} (firing=${summary.firing}, resolved=${summary.resolved})`);
  console.log(
    `Incidentes: ${summary.incidents} (open=${summary.openIncidents}, resolved=${summary.resolvedIncidents})`,
  );

  if (!useDatabase) {
    console.log(`Arquivo de seeds: ${DEFAULT_SEED_FILE}`);
  }
}

main().catch((error: unknown) => {
  if (error instanceof DomainError) {
    console.error(`${error.code}: ${error.message}`);
  } else if (error instanceof Error) {
    console.error(error.message);
  } else {
    console.error("Falha inesperada ao executar o seed.");
  }

  process.exitCode = 1;
});
