import assert from "node:assert/strict";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createAgentTools } from "../agents/tools.js";
import { createOpsMcpServer } from "../mcp/ops-mcp-server.js";
import { SqliteOpsStore } from "../store/sqlite-ops-store.js";

const EXPECTED_TOOL_NAMES = ["list_alerts", "open_incident", "resolve_incident"];

function createStore(): SqliteOpsStore {
  return new SqliteOpsStore({
    path: ":memory:",
    idGenerator: () => "inc-002",
    now: () => "2026-12-07T12:00:00.000Z",
  });
}

async function connect(store: SqliteOpsStore): Promise<{
  client: Client;
  close: () => Promise<void>;
}> {
  const server = createOpsMcpServer({ store });
  const client = new Client({ name: "opspilot-test-client", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  await server.connect(serverTransport);
  await client.connect(clientTransport);

  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

function textOf(result: unknown): string {
  const content = (result as { content?: unknown }).content;

  assert.ok(Array.isArray(content), "tool result should contain content");

  const first = content[0] as { type?: unknown; text?: unknown } | undefined;

  assert.ok(first, "tool result should contain content");
  assert.equal(first.type, "text");
  assert.equal(typeof first.text, "string");

  return first.text as string;
}

function parseResult(result: unknown): Record<string, unknown> {
  return JSON.parse(textOf(result)) as Record<string, unknown>;
}

function propertiesOf(
  tool: Awaited<ReturnType<Client["listTools"]>>["tools"][number],
): Record<string, Record<string, unknown>> {
  return tool.inputSchema.properties as Record<string, Record<string, unknown>>;
}

test("tools/list exposes exactly the three OpsPilot tools", async () => {
  const store = createStore();
  const { client, close } = await connect(store);

  try {
    const { tools } = await client.listTools();

    assert.deepEqual(
      tools.map((tool) => tool.name).sort(),
      [...EXPECTED_TOOL_NAMES].sort(),
    );
    assert.equal(tools.length, 3);
    assert.ok(!tools.some((tool) => tool.name === "list_incidents"));
    assert.ok(!tools.some((tool) => tool.name === "consultar_runbook"));
    assert.ok(!tools.some((tool) => tool.name === "check_provider_status"));
  } finally {
    await close();
    store.close();
  }
});

test("tools/list contracts match the existing agent tool schemas and descriptions", async () => {
  const store = createStore();
  const { client, close } = await connect(store);
  const agentTools = createAgentTools(store);
  const agentByName = new Map(agentTools.map((tool) => [tool.name, tool]));

  try {
    const { tools } = await client.listTools();
    const byName = new Map(tools.map((tool) => [tool.name, tool]));

    for (const name of EXPECTED_TOOL_NAMES) {
      const mcpTool = byName.get(name);
      const agentTool = agentByName.get(name);

      assert.ok(mcpTool, `${name} should be exposed by MCP`);
      assert.ok(agentTool, `${name} should exist in createAgentTools`);
      assert.equal(mcpTool.description, agentTool.description);
    }

    const listAlerts = byName.get("list_alerts");
    const openIncident = byName.get("open_incident");
    const resolveIncident = byName.get("resolve_incident");

    assert.ok(listAlerts);
    assert.ok(openIncident);
    assert.ok(resolveIncident);

    assert.deepEqual(listAlerts.inputSchema.required, ["status"]);
    assert.deepEqual(propertiesOf(listAlerts).status.enum, [
      "firing",
      "resolved",
      "all",
    ]);
    assert.equal(
      propertiesOf(listAlerts).status.description,
      "Filtra alertas por estado: firing, resolved ou all. Obrigatório.",
    );

    assert.deepEqual(openIncident.inputSchema.required, [
      "title",
      "service",
      "severity",
    ]);
    assert.equal(propertiesOf(openIncident).title.maxLength, 200);
    assert.equal(propertiesOf(openIncident).title.minLength, 1);
    assert.equal(propertiesOf(openIncident).service.maxLength, 120);
    assert.deepEqual(propertiesOf(openIncident).severity.enum, [
      "low",
      "medium",
      "high",
      "critical",
    ]);

    assert.deepEqual(resolveIncident.inputSchema.required, ["id"]);
    assert.equal(propertiesOf(resolveIncident).id.minLength, 1);
  } finally {
    await close();
    store.close();
  }
});

test("list_alerts filters firing, resolved and all over the shared store", async () => {
  const store = createStore();
  const { client, close } = await connect(store);

  try {
    const firing = await client.callTool({
      name: "list_alerts",
      arguments: { status: "firing" },
    });
    const resolved = await client.callTool({
      name: "list_alerts",
      arguments: { status: "resolved" },
    });
    const all = await client.callTool({
      name: "list_alerts",
      arguments: { status: "all" },
    });

    assert.notEqual(firing.isError, true);
    assert.notEqual(resolved.isError, true);
    assert.notEqual(all.isError, true);

    const firingPayload = parseResult(firing) as {
      ok: boolean;
      alerts: Array<{ status: string }>;
    };
    const resolvedPayload = parseResult(resolved) as {
      ok: boolean;
      alerts: Array<{ status: string }>;
    };
    const allPayload = parseResult(all) as {
      ok: boolean;
      alerts: Array<{ status: string }>;
    };

    assert.equal(firingPayload.ok, true);
    assert.equal(firingPayload.alerts.length, 3);
    assert.ok(firingPayload.alerts.every((alert) => alert.status === "firing"));
    assert.equal(resolvedPayload.alerts.length, 3);
    assert.ok(resolvedPayload.alerts.every((alert) => alert.status === "resolved"));
    assert.equal(allPayload.alerts.length, 6);
  } finally {
    await close();
    store.close();
  }
});

test("open_incident creates the incident in the same store and resolve_incident closes it", async () => {
  const store = createStore();
  const { client, close } = await connect(store);

  try {
    const opened = await client.callTool({
      name: "open_incident",
      arguments: {
        title: "Novo incidente",
        service: "Checkout",
        severity: "high",
      },
    });

    assert.notEqual(opened.isError, true);
    const openedPayload = parseResult(opened) as {
      ok: boolean;
      incident: {
        id: string;
        title: string;
        serviceId: string;
        severity: string;
        status: string;
        resolvedAt: string | null;
      };
    };

    assert.equal(openedPayload.ok, true);
    assert.equal(openedPayload.incident.id, "inc-002");
    assert.equal(openedPayload.incident.title, "Novo incidente");
    assert.equal(openedPayload.incident.serviceId, "svc-checkout");
    assert.equal(openedPayload.incident.severity, "high");
    assert.equal(openedPayload.incident.status, "open");
    assert.equal(openedPayload.incident.resolvedAt, null);

    const persistedOpen = await store.listIncidents("open");
    assert.ok(persistedOpen.some((incident) => incident.id === "inc-002"));

    const resolved = await client.callTool({
      name: "resolve_incident",
      arguments: { id: "inc-002" },
    });
    const resolvedPayload = parseResult(resolved) as {
      ok: boolean;
      incident: { id: string; status: string; resolvedAt: string | null };
    };

    assert.notEqual(resolved.isError, true);
    assert.equal(resolvedPayload.ok, true);
    assert.equal(resolvedPayload.incident.id, "inc-002");
    assert.equal(resolvedPayload.incident.status, "resolved");
    assert.equal(resolvedPayload.incident.resolvedAt, "2026-12-07T12:00:00.000Z");

    const persisted = await store.listIncidents("resolved");
    assert.ok(persisted.some((incident) => incident.id === "inc-002"));
  } finally {
    await close();
    store.close();
  }
});

test("domain errors return stable codes and keep the server available", async () => {
  const store = createStore();
  const { client, close } = await connect(store);

  try {
    const missingService = await client.callTool({
      name: "open_incident",
      arguments: {
        title: "Incidente sem serviço",
        service: "nao-existe",
        severity: "high",
      },
    });
    const missingServicePayload = parseResult(missingService) as {
      ok: boolean;
      error: { code: string; message: string };
    };

    assert.equal(missingService.isError, true);
    assert.equal(missingServicePayload.ok, false);
    assert.equal(missingServicePayload.error.code, "SERVICE_NOT_FOUND");

    const missingIncident = await client.callTool({
      name: "resolve_incident",
      arguments: { id: "inc-999" },
    });
    const missingIncidentPayload = parseResult(missingIncident) as {
      ok: boolean;
      error: { code: string; message: string };
    };

    assert.equal(missingIncident.isError, true);
    assert.equal(missingIncidentPayload.error.code, "INCIDENT_NOT_FOUND");

    await client.callTool({
      name: "resolve_incident",
      arguments: { id: "inc-001" },
    });
    const alreadyResolved = await client.callTool({
      name: "resolve_incident",
      arguments: { id: "inc-001" },
    });
    const alreadyResolvedPayload = parseResult(alreadyResolved) as {
      ok: boolean;
      error: { code: string; message: string };
    };

    assert.equal(alreadyResolved.isError, true);
    assert.equal(
      alreadyResolvedPayload.error.code,
      "INCIDENT_ALREADY_RESOLVED",
    );

    const stillWorks = await client.callTool({
      name: "list_alerts",
      arguments: { status: "all" },
    });

    assert.notEqual(stillWorks.isError, true);
    assert.equal((parseResult(stillWorks) as { ok: boolean }).ok, true);
  } finally {
    await close();
    store.close();
  }
});

test("invalid arguments and unknown tools do not crash the server", async () => {
  const store = createStore();
  const { client, close } = await connect(store);

  try {
    const invalidStatus = await client.callTool({
      name: "list_alerts",
      arguments: { status: "bogus" },
    });
    assert.equal(invalidStatus.isError, true);

    const missingStatus = await client.callTool({
      name: "list_alerts",
      arguments: {},
    });
    assert.equal(missingStatus.isError, true);

    const emptyTitle = await client.callTool({
      name: "open_incident",
      arguments: { title: "   ", service: "Checkout", severity: "high" },
    });
    assert.equal(emptyTitle.isError, true);

    const unknownTool = await client.callTool({
      name: "list_incidents",
      arguments: {},
    });
    assert.equal(unknownTool.isError, true);

    const stillWorks = await client.callTool({
      name: "list_alerts",
      arguments: { status: "firing" },
    });
    const payload = parseResult(stillWorks) as {
      ok: boolean;
      alerts: unknown[];
    };

    assert.notEqual(stillWorks.isError, true);
    assert.equal(payload.ok, true);
    assert.equal(payload.alerts.length, 3);
  } finally {
    await close();
    store.close();
  }
});

test("consecutive calls observe the state changed by a previous call", async () => {
  const store = createStore();
  const { client, close } = await connect(store);

  try {
    await client.callTool({
      name: "open_incident",
      arguments: {
        title: "Incidente sequencial",
        service: "Pagamentos",
        severity: "critical",
      },
    });

    const resolved = await client.callTool({
      name: "resolve_incident",
      arguments: { id: "inc-002" },
    });
    const resolvedPayload = parseResult(resolved) as {
      ok: boolean;
      incident: { status: string };
    };

    assert.equal(resolvedPayload.ok, true);
    assert.equal(resolvedPayload.incident.status, "resolved");
  } finally {
    await close();
    store.close();
  }
});
