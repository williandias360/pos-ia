import { SqliteOpsStore } from "./sqlite-ops-store.js";

/**
 * Builds the runtime store from OPSPILOT_DB. Tests and bench inject their own
 * deterministic stores instead of calling this factory.
 */
export function createSqliteOpsStore(
  env: NodeJS.ProcessEnv = process.env,
): SqliteOpsStore {
  return new SqliteOpsStore({ path: env.OPSPILOT_DB });
}
