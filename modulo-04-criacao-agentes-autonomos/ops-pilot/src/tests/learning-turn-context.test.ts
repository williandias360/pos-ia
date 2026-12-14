import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createLearningTurn,
  getChatTurnContext,
  runWithChatTurn,
} from "../learning/turn-context.js";

// Contract: data-model.md -> LearningTurn.forgetUsed, ChatTurnContext.userId, ChatTurnContext.turn
test("createLearningTurn starts with forgetUsed false", () => {
  assert.deepEqual(createLearningTurn(), { forgetUsed: false });
});

test("getChatTurnContext returns undefined outside a turn", () => {
  assert.equal(getChatTurnContext(), undefined);
});

test("runWithChatTurn exposes userId and turn inside async calls", async () => {
  const turn = createLearningTurn();

  const observed = await runWithChatTurn({ userId: "user-a", turn }, async () => {
    await Promise.resolve();
    const context = getChatTurnContext();
    context!.turn.forgetUsed = true;
    await Promise.resolve();
    return context;
  });

  assert.equal(observed?.userId, "user-a");
  assert.equal(observed?.turn, turn);
  assert.equal(turn.forgetUsed, true);
  assert.equal(getChatTurnContext(), undefined);
});

test("runWithChatTurn isolates concurrent turns", async () => {
  const turnA = createLearningTurn();
  const turnB = createLearningTurn();

  function readLater(expectedUserId: string): Promise<string | undefined> {
    return new Promise((resolve) => {
      setTimeout(() => {
        const context = getChatTurnContext();
        assert.equal(context?.userId, expectedUserId);
        context!.turn.forgetUsed = true;
        resolve(context?.userId);
      }, expectedUserId === "user-a" ? 5 : 1);
    });
  }

  const [fromA, fromB] = await Promise.all([
    runWithChatTurn({ userId: "user-a", turn: turnA }, () => readLater("user-a")),
    runWithChatTurn({ userId: "user-b", turn: turnB }, () => readLater("user-b")),
  ]);

  assert.equal(fromA, "user-a");
  assert.equal(fromB, "user-b");
  assert.equal(turnA.forgetUsed, true);
  assert.equal(turnB.forgetUsed, true);
});
