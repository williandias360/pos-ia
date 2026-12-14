import { EmbeddingError } from "./errors.js";
import { EMBEDDING_DIMENSIONS } from "./memory-store.js";

export const EMBEDDING_MODEL_ID = "onnx-community/all-MiniLM-L6-v2-ONNX";

export interface EmbeddingTensor {
  data: Float32Array | number[];
  dims?: number[];
}

export type EmbeddingOptions = {
  pooling: "mean";
  normalize: boolean;
};

export type FeatureExtractor = (
  text: string,
  options: EmbeddingOptions,
) => Promise<EmbeddingTensor>;

export type PipelineLoader = () => Promise<FeatureExtractor>;

export interface EmbeddingProvider {
  readonly dimensions: number;
  embed(text: string): Promise<Float32Array>;
}

function toVector(output: EmbeddingTensor): Float32Array {
  const data = output.data;

  if (!data || data.length !== EMBEDDING_DIMENSIONS) {
    throw new EmbeddingError(
      `O modelo de embeddings devolveu ${data?.length ?? 0} dimensões; esperado ${EMBEDDING_DIMENSIONS}.`,
    );
  }

  const vector = new Float32Array(EMBEDDING_DIMENSIONS);

  for (let index = 0; index < EMBEDDING_DIMENSIONS; index += 1) {
    const value = Number(data[index]);

    if (!Number.isFinite(value)) {
      throw new EmbeddingError("O modelo de embeddings devolveu valores não finitos.");
    }

    vector[index] = value;
  }

  return vector;
}

/**
 * Builds a provider that loads the pipeline on first use and shares it between
 * concurrent calls. A failed load clears the cache so the next call retries.
 */
export function createLazyEmbeddingProvider(loader: PipelineLoader): EmbeddingProvider {
  let pipelinePromise: Promise<FeatureExtractor> | null = null;

  function load(): Promise<FeatureExtractor> {
    if (!pipelinePromise) {
      pipelinePromise = loader().catch((error: unknown) => {
        pipelinePromise = null;
        throw error;
      });
    }

    return pipelinePromise;
  }

  return {
    dimensions: EMBEDDING_DIMENSIONS,
    async embed(text: string): Promise<Float32Array> {
      let extractor: FeatureExtractor;

      try {
        extractor = await load();
      } catch (error) {
        if (error instanceof EmbeddingError) {
          throw error;
        }

        throw new EmbeddingError("Falha ao carregar o modelo de embeddings.", {
          cause: error,
        });
      }

      let output: EmbeddingTensor;

      try {
        output = await extractor(text, { pooling: "mean", normalize: true });
      } catch (error) {
        throw new EmbeddingError("Falha ao gerar o embedding.", { cause: error });
      }

      return toVector(output);
    },
  };
}

async function loadLocalPipeline(): Promise<FeatureExtractor> {
  const { pipeline } = await import("@huggingface/transformers");
  const extractor = await pipeline("feature-extraction", EMBEDDING_MODEL_ID);

  return extractor as unknown as FeatureExtractor;
}

let localProvider: EmbeddingProvider | null = null;

/** Lazy process-wide provider. Importing this module never loads the model. */
export function getLocalEmbeddingProvider(): EmbeddingProvider {
  if (!localProvider) {
    localProvider = createLazyEmbeddingProvider(loadLocalPipeline);
  }

  return localProvider;
}
