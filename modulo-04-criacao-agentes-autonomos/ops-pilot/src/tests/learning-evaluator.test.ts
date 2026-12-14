import { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { AIMessage, type BaseMessage } from "@langchain/core/messages";
import type { ChatResult } from "@langchain/core/outputs";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ModelLearningEvaluator,
  createModelLearningEvaluator,
} from "../learning/evaluator.js";
import { LearningOutputError } from "../learning/errors.js";
import { ScriptedChatModel } from "./helpers/scripted-chat-model.js";

// Contract: data-model.md -> LearningDecision.hasLearning, LearningDecision.fact

function evaluatorFor(response: AIMessage): {
  model: ScriptedChatModel;
  evaluator: ModelLearningEvaluator;
} {
  const model = new ScriptedChatModel([response]);
  return { model, evaluator: new ModelLearningEvaluator(model) };
}

function json(value: unknown): AIMessage {
  return new AIMessage(JSON.stringify(value));
}

function systemText(model: ScriptedChatModel): string {
  const system = model.received[0]?.[0];
  return typeof system?.content === "string" ? system.content : "";
}

test("ModelLearningEvaluator returns a valid structured decision", async () => {
  const { evaluator } = evaluatorFor(
    json({ hasLearning: true, fact: "Trabalho no time de checkout." }),
  );

  assert.deepEqual(await evaluator.evaluate("Trabalho no time de checkout."), {
    hasLearning: true,
    fact: "Trabalho no time de checkout.",
  });
});

test("ModelLearningEvaluator accepts tool-call structured output", async () => {
  const message = new AIMessage({
    content: "",
    tool_calls: [
      {
        id: "call-1",
        name: "learning",
        args: { hasLearning: true, fact: "Prefiro alertas por serviço." },
        type: "tool_call",
      },
    ],
  });
  const { evaluator } = evaluatorFor(message);

  assert.deepEqual(await evaluator.evaluate("prefiro alertas por serviço"), {
    hasLearning: true,
    fact: "Prefiro alertas por serviço.",
  });
});

test("ModelLearningEvaluator sends only the system prompt and the user message", async () => {
  const { model, evaluator } = evaluatorFor(json({ hasLearning: false, fact: "" }));

  await evaluator.evaluate("  qual é o status?  ");

  const messages = model.received[0] ?? [];

  assert.equal(messages.length, 2);
  assert.equal(messages[0]?.getType(), "system");
  assert.equal(messages[1]?.getType(), "human");
  assert.equal(messages[1]?.content, "  qual é o status?  ");
});

test("ModelLearningEvaluator system prompt documents durable, transient and secret rules", async () => {
  const { model, evaluator } = evaluatorFor(json({ hasLearning: false, fact: "" }));
  await evaluator.evaluate("olá");
  const prompt = systemText(model).toLowerCase();

  assert.match(prompt, /no máximo um fato durável/);
  assert.match(prompt, /pedido pontual/);
  assert.match(prompt, /pergunta/);
  assert.match(prompt, /comando/);
  assert.match(prompt, /status/);
  assert.match(prompt, /segredo/);
  assert.match(prompt, /senha/);
  assert.match(prompt, /token/);
  assert.match(prompt, /haslearning: false/);
  assert.match(prompt, /exemplos/);
  assert.match(prompt, /prefiro alertas agrupados por serviço/);
  assert.match(prompt, /qual é o status do incidente/);
});

test("ModelLearningEvaluator rejects invalid structured output with a generic error", async () => {
  const cases: AIMessage[] = [
    new AIMessage("não é json"),
    json(null),
    json({ hasLearning: true }),
    json({ hasLearning: "sim", fact: "x" }),
    json({ hasLearning: true, fact: 42 }),
  ];

  for (const response of cases) {
    const { evaluator } = evaluatorFor(response);

    await assert.rejects(
      () => evaluator.evaluate("Minha senha é hunter2"),
      (error: unknown) => {
        assert.ok(error instanceof LearningOutputError);
        assert.equal(error.message, "O avaliador não produziu uma decisão válida.");
        assert.doesNotMatch(error.message, /hunter2|senha/i);
        return true;
      },
    );
  }
});

test("ModelLearningEvaluator wraps model failures without leaking content", async () => {
  class ThrowingModel extends ScriptedChatModel {
    override async _generate(_messages: BaseMessage[]): Promise<ChatResult> {
      throw new Error("falha interna com hunter2");
    }
  }

  const model = new ThrowingModel([new AIMessage("x")]);
  const evaluator = new ModelLearningEvaluator(model);

  await assert.rejects(
    () => evaluator.evaluate("Minha senha é hunter2"),
    (error: unknown) => {
      assert.ok(error instanceof LearningOutputError);
      assert.doesNotMatch(error.message, /hunter2|falha interna/i);
      return true;
    },
  );
});

test("createModelLearningEvaluator returns a working evaluator", async () => {
  const model = new ScriptedChatModel([
    json({ hasLearning: false, fact: "" }),
  ]);
  const evaluator = createModelLearningEvaluator(model);

  assert.deepEqual(await evaluator.evaluate("olá"), {
    hasLearning: false,
    fact: "",
  });
});

test("ModelLearningEvaluator is a BaseChatModel consumer", () => {
  const model = new ScriptedChatModel([json({ hasLearning: false, fact: "" })]);
  const evaluator = new ModelLearningEvaluator(model);

  assert.ok(model instanceof BaseChatModel);
  assert.equal(typeof evaluator.evaluate, "function");
});
