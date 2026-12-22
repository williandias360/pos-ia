import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const currentDir = dirname(fileURLToPath(import.meta.url));

export const projectRoot = resolve(currentDir, "../../..");
export const gitRoot = resolve(projectRoot, "../..");

export function readProjectFile(relativePath: string): string {
  return readFileSync(resolve(projectRoot, relativePath), "utf8");
}

export function readRepoFile(relativePath: string): string {
  return readFileSync(resolve(gitRoot, relativePath), "utf8");
}
