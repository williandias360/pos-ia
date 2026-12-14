import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createLazyEmbeddingProvider,
  getLocalEmbeddingProvider,
  type EmbeddingOptions,
  type EmbeddingTensor,
  type FeatureExtractor,
} from "../memory/embeddings.js";
import { EmbeddingError } from "../memory/errors.js";
import { EMBEDDING_DIMENSIONS } from "../memory/memory-store.js";

function tensor(values?: number[]): EmbeddingTensor {
  const data = new Float32Array(EMBEDDING_DIMENSIONS);
  values?.forEach((value, index) => {
    data[index] = value;
  });
  return { data, dims: [1, EMBEDDING_DIMENSIONS] };
}

test("loads the pipeline once for concurrent embeds", async () => {
  let loads = 0;
  const extractor: FeatureExtractor = async () => tensor([0.6, 0.8]);
  const provider = createLazyEmbeddingProvider(async () => {
    loads += 1;
    await Promise.resolve();
    return extractor;
  });

  const [first, second] = await Promise.all([
    provider.embed("primeiro"),
    provider.embed("segundo"),
  ]);

  assert.equal(loads, 1);
  assert.equal(first.length, 384);
  assert.equal(second.length, 384);
  assert.notEqual(first, second);
});

test("forwards mean pooling and normalization to the extractor", async () => {
  const calls: Array<{ text: string; options: EmbeddingOptions }> = [];
  const provider = createLazyEmbeddingProvider(async () => async (text, options) => {
    calls.push({ text, options });
    return tensor([1]);
  });

  await provider.embed("texto");

  assert.deepEqual(calls, [
    { text: "texto", options: { pooling: "mean", normalize: true } },
  ]);
});

test("retries loading after a failure", async () => {
  let loads = 0;
  const provider = createLazyEmbeddingProvider(async () => {
    loads += 1;

    if (loads === 1) {
      throw new Error("modelo indisponível");
    }

    return async () => tensor([1]);
  });

  await assert.rejects(provider.embed("x"), EmbeddingError);
  const vector = await provider.embed("x");

  assert.equal(loads, 2);
  assert.equal(vector[0], 1);
});

test("rejects extractor failures without leaking the raw error as the domain error", async () => {
  const provider = createLazyEmbeddingProvider(
    async () => async () => {
      throw new Error("falha no onnx");
    },
  );

  await assert.rejects(
    provider.embed("x"),
    (error: unknown) =>
      error instanceof EmbeddingError &&
      !/falha no onnx/.test(error.message) &&
      error.cause instanceof Error,
  );
});

test("rejects vectors with the wrong dimension or non-finite values", async () => {
  const wrongDimension = createLazyEmbeddingProvider(
    async () => async () => ({ data: new Float32Array(3) }),
  );
  const notFinite = createLazyEmbeddingProvider(async () => async () => {
    const data = new Float32Array(EMBEDDING_DIMENSIONS);
    data[5] = Number.NaN;
    return { data };
  });

  await assert.rejects(wrongDimension.embed("x"), EmbeddingError);
  await assert.rejects(notFinite.embed("x"), EmbeddingError);
});

test("getLocalEmbeddingProvider is a lazy singleton with 384 dimensions", () => {
  const first = getLocalEmbeddingProvider();
  const second = getLocalEmbeddingProvider();

  assert.equal(first, second);
  assert.equal(first.dimensions, 384);
});
