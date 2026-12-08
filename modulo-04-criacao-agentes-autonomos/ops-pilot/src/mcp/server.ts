import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createOpsMcpServer } from "./ops-mcp-server.js";
import { createSqliteOpsStore } from "../store/sqlite-runtime.js";

const STDERR_PREFIX = "[opspilot-mcp]";

function stderr(message: string): void {
  process.stderr.write(`${STDERR_PREFIX} ${message}\n`);
}

async function main(): Promise<void> {
  const store = createSqliteOpsStore();
  const server = createOpsMcpServer({ store });
  const transport = new StdioServerTransport();
  let storeClosed = false;

  const closeStore = (): void => {
    if (storeClosed) {
      return;
    }

    storeClosed = true;
    store.close();
  };

  const shutdown = async (): Promise<void> => {
    closeStore();
    await server.close().catch(() => undefined);
  };

  transport.onclose = closeStore;
  process.once("SIGINT", () => {
    void shutdown().finally(() => process.exit(0));
  });
  process.once("SIGTERM", () => {
    void shutdown().finally(() => process.exit(0));
  });

  await server.connect(transport);
  stderr("pronto (stdio)");
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  stderr(`falha ao iniciar: ${message}`);
  process.exitCode = 1;
});
