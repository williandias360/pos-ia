import { getLocalEmbeddingProvider } from "./embeddings.js";
import { SqliteMemoryStore } from "./sqlite-memory-store.js";

/**
 * Builds the runtime memory store from OPSPILOT_DB. Tests and bench inject their
 * own deterministic embeddings instead of calling this factory.
 */
export function createSqliteMemoryStore(
  env: NodeJS.ProcessEnv = process.env,
): SqliteMemoryStore {
  return new SqliteMemoryStore({
    path: env.OPSPILOT_DB,
    embeddings: getLocalEmbeddingProvider(),
  });
}
