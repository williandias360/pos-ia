import assert from "node:assert/strict";
import { test } from "node:test";
import { ModelConfigError } from "../agents/errors.js";
import { ResilientChatModel } from "../agents/model-resilience.js";
import {
  createChatModelFromEnv,
  OPENROUTER_BASE_URL,
  readModelConfig,
} from "../agents/model.js";

test("createChatModelFromEnv rejects missing credentials", () => {
  assert.throws(() => createChatModelFromEnv({}), ModelConfigError);
  assert.throws(
    () => createChatModelFromEnv({ OPENROUTER_API_KEY: "key" }),
    ModelConfigError,
  );
});

test("createChatModelFromEnv configures OpenRouter deterministically", () => {
  const model = createChatModelFromEnv({
    OPENROUTER_API_KEY: "test-key",
    OPENROUTER_MODEL: "test-model",
    OPENROUTER_MODEL_FALLBACK: " reserve-model ",
  });

  assert.ok(model instanceof ResilientChatModel);
  assert.equal(model.primaryModelName, "test-model");
  assert.equal(model.fallbackModelName, "reserve-model");
  const primary = model.primaryModel as unknown as {
    model: string;
    temperature: number;
    clientConfig: { baseURL?: string };
  };
  assert.equal(primary.model, "test-model");
  assert.equal(primary.temperature, 0);
  const clientConfig = primary.clientConfig;
  assert.equal(clientConfig.baseURL, OPENROUTER_BASE_URL);
});

test("fallback configuration is optional and normalized", () => {
  const base = {
    OPENROUTER_API_KEY: "key",
    OPENROUTER_MODEL: " primary ",
  };

  assert.equal(readModelConfig(base).primaryModel, "primary");
  assert.equal(readModelConfig(base).fallbackModel, undefined);
  assert.equal(
    readModelConfig({ ...base, OPENROUTER_MODEL_FALLBACK: "   " }).fallbackModel,
    undefined,
  );
  assert.equal(
    readModelConfig({ ...base, OPENROUTER_MODEL_FALLBACK: " primary " }).fallbackModel,
    undefined,
  );
  assert.equal(
    readModelConfig({ ...base, OPENROUTER_MODEL_FALLBACK: " reserve " }).fallbackModel,
    "reserve",
  );
});
