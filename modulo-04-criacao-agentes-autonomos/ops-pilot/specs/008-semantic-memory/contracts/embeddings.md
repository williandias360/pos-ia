# Contract: Embeddings Locais

**Feature**: `008-semantic-memory` | **Date**: 2026-12-09

## Interface

```ts
export interface EmbeddingProvider {
  readonly dimensions: number; // 384
  embed(text: string): Promise<Float32Array>;
}
```

- Todo vetor tem exatamente 384 posições finitas.
- O provider de produção normaliza o vetor (`normalize: true`), então `dotProduct` equivale à similaridade de cosseno.
- O provider fake dos testes é determinístico e não acessa rede.

## Production Provider

```ts
// src/memory/embeddings.ts
export function getLocalEmbeddingProvider(): EmbeddingProvider;
export function createLazyEmbeddingProvider(loader: PipelineLoader): EmbeddingProvider;
```

- Modelo: `onnx-community/all-MiniLM-L6-v2-ONNX`.
- Criação do pipeline: `pipeline("feature-extraction", MODEL_ID)`.
- Execução: `extractor(text, { pooling: "mean", normalize: true })`.
- Saída esperada: `Tensor` com `dims: [1, 384]` e `data: Float32Array(384)`.
- O provider copia `tensor.data` para um `Float32Array` próprio e valida dimensão/finitude.

## Lazy Singleton

- A biblioteca `@huggingface/transformers` é importada dinamicamente apenas na primeira chamada de `embed`.
- O pipeline é armazenado em uma promise em cache (`let pipelinePromise`).
- Chamadas concorrentes antes da primeira conclusão compartilham a mesma promise; o modelo é carregado uma única vez.
- Se o carregamento rejeitar, a promise é limpa (`pipelinePromise = null`) e a próxima chamada tenta de novo.
- Falhas de carregamento viram `EmbeddingError` com causa preservada.
- Construir o provider ou importar o módulo não carrega o modelo.

## Test Seam

`createLazyEmbeddingProvider(loader)` permite injetar um loader fake:

```ts
type PipelineLoader = () => Promise<FeatureExtractor>;

const provider = createLazyEmbeddingProvider(async () => {
  loadCalls += 1;
  return async (text, options) => tensorWithMyVector();
});
```

Isso permite testar:

- carregamento único com chamadas concorrentes;
- normalização/pooling repassados ao pipeline (`pooling: "mean"`, `normalize: true`);
- reset após rejeição;
- validação de dimensão e finitude.

Nenhum teste chama `getLocalEmbeddingProvider().embed(...)` com o modelo real.

## Cache

- O Transformers.js usa cache local (default `.cache/`).
- `.cache/` é adicionado ao `.gitignore`; pesos não são versionados.
- A primeira execução real pode baixar os pesos; execuções seguintes reutilizam o cache.
- Ambientes offline devem preencher o cache antes de usar `userId` no `/chat`; sem cache, a falha vira `500 INTERNAL_ERROR` no chat.

## Errors

| Condição | Erro | Código |
|----------|------|--------|
| pipeline rejeita | `EmbeddingError` | `EMBEDDING_FAILED` |
| saída sem 384 valores | `EmbeddingError` | `EMBEDDING_FAILED` |
| valor `NaN`/`Infinity` | `EmbeddingError` | `EMBEDDING_FAILED` |
| store recebe vetor inválido | `MemoryIntegrityError` | `MEMORY_INTEGRITY_ERROR` |

## Out of Scope

- Seleção de modelo por ambiente.
- Embeddings remotos ou via API.
- Quantização binária ou compressão.
- Batch de múltiplos textos.
- Cache em memória de embeddings por texto (o SQLite já guarda o vetor do fato).
