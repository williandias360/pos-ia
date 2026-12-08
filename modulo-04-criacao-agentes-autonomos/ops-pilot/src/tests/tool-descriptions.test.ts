import assert from "node:assert/strict";
import { test } from "node:test";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { z } from "zod";
import { createAgentTools } from "../agents/tools.js";
import { SqliteOpsStore } from "../store/sqlite-ops-store.js";

type ToolWithSchema = StructuredToolInterface & {
  schema?: z.ZodObject<z.ZodRawShape>;
};

function createTools(): StructuredToolInterface[] {
  const store = new SqliteOpsStore({ path: ":memory:" });
  const tools = createAgentTools(store);
  store.close();
  return tools;
}

function schemaOf(tool: StructuredToolInterface): z.ZodObject<z.ZodRawShape> {
  const schema = (tool as ToolWithSchema).schema;
  assert.ok(schema instanceof z.ZodObject, `${tool.name} should expose a zod object schema`);
  return schema;
}

test("every tool description covers purpose and when/when not to use", () => {
  const tools = createTools();

  for (const tool of tools) {
    const description = tool.description ?? "";

    assert.ok(description.trim().length >= 40, `${tool.name} description is too short`);
    assert.match(description, /Use (quando|para|somente)/, `${tool.name} states when to use`);
    assert.match(description, /Não use/, `${tool.name} states when not to use`);
  }
});

test("every input field has a non-empty describe()", () => {
  const tools = createTools();

  for (const tool of tools) {
    const shape = schemaOf(tool).shape;

    for (const [field, schema] of Object.entries(shape)) {
      const description = (schema as z.ZodTypeAny).description;
      assert.ok(
        typeof description === "string" && description.trim().length > 0,
        `${tool.name}.${field} must have .describe()`,
      );
    }
  }
});

test("closed-domain fields expose their enums and defaults", () => {
  const tools = createTools();
  const byName = new Map(tools.map((tool) => [tool.name, tool]));

  const listAlerts = byName.get("list_alerts");
  const listIncidents = byName.get("list_incidents");
  const openIncident = byName.get("open_incident");

  assert.ok(listAlerts);
  assert.ok(listIncidents);
  assert.ok(openIncident);

  assert.match(listAlerts.description, /firing/);
  assert.match(listAlerts.description, /resolved/);
  assert.match(listAlerts.description, /all/);
  assert.match(listIncidents.description, /open/);
  assert.match(listIncidents.description, /resolved/);
  assert.match(listIncidents.description, /all/);
  assert.equal(schemaOf(listIncidents).parse({}).status, "open");
  assert.match(openIncident.description, /low/);
  assert.match(openIncident.description, /medium/);
  assert.match(openIncident.description, /high/);
  assert.match(openIncident.description, /critical/);
});

test("every tool documents the return shape and expected errors", () => {
  const tools = createTools();

  for (const tool of tools) {
    if (tool.name === "check_provider_status") {
      continue;
    }

    const description = tool.description ?? "";

    assert.match(description, /Retorna \{ok:true/, `${tool.name} documents success`);
    assert.match(description, /ok:false/, `${tool.name} documents failure`);
  }
});

test("open_incident separates opening from resolving and listing alerts", () => {
  const tools = createTools();
  const openIncident = tools.find((tool) => tool.name === "open_incident");

  assert.ok(openIncident);
  assert.match(openIncident.description, /resolve_incident/);
  assert.match(openIncident.description, /list_alerts/);
  assert.match(openIncident.description, /Não use para resolver/);
  assert.match(openIncident.description, /nem apenas para consultar alertas/);
});

test("list_incidents documents the open default and accepts all three filters", () => {
  const tools = createTools();
  const listIncidents = tools.find((tool) => tool.name === "list_incidents");

  assert.ok(listIncidents);
  assert.match(listIncidents.description, /default open/);
  assert.equal(schemaOf(listIncidents).parse({}).status, "open");
  assert.equal(schemaOf(listIncidents).parse({ status: "resolved" }).status, "resolved");
  assert.equal(schemaOf(listIncidents).parse({ status: "all" }).status, "all");
});

test("check_provider_status documents the provider enum, default and single-line result", () => {
  const tools = createTools();
  const tool = tools.find((candidate) => candidate.name === "check_provider_status");

  assert.ok(tool);
  const description = tool.description ?? "";
  const schema = schemaOf(tool);
  const provider = schema.shape.provider as z.ZodTypeAny;

  assert.match(description, /Use quando/);
  assert.match(description, /Não use/);
  assert.match(description, /list_alerts/);
  assert.match(description, /list_incidents/);
  assert.match(description, /github/);
  assert.match(description, /cloudflare/);
  assert.match(description, /default: github/i);
  assert.match(description, /uma linha/);
  assert.doesNotMatch(description, /\{ok:true/);

  assert.equal(typeof provider.description, "string");
  assert.ok((provider.description ?? "").trim().length > 0);
  assert.equal(schema.parse({}).provider, "github");
  assert.equal(schema.parse({ provider: "cloudflare" }).provider, "cloudflare");
  assert.throws(() => schema.parse({ provider: "aws" }));
});
