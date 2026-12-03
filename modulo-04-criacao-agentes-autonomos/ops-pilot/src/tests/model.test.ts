import assert from "node:assert/strict";
import { test } from "node:test";
import { ChatOpenAI } from "@langchain/openai";
import { ModelConfigError } from "../agents/errors.js";
import { createChatModelFromEnv, OPENROUTER_BASE_URL } from "../agents/model.js";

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
  });

  assert.ok(model instanceof ChatOpenAI);
  assert.equal(model.model, "test-model");
  assert.equal(model.temperature, 0);
  const clientConfig = (model as unknown as { clientConfig: { baseURL?: string } }).clientConfig;
  assert.equal(clientConfig.baseURL, OPENROUTER_BASE_URL);
});
