import { pipeline, type FeatureExtractionPipeline } from "@huggingface/transformers";

let extractor: FeatureExtractionPipeline | null = null;

/**
 * Lazily initialise the local embedding model (downloaded once, cached on disk).
 * all-MiniLM-L6-v2 produces 384-dim vectors and runs on CPU via ONNX/WASM —
 * no GPU, no API key, no cost.
 */
async function getExtractor(): Promise<FeatureExtractionPipeline> {
  if (!extractor) {
    console.log("[embedder] Loading Xenova/all-MiniLM-L6-v2 (first run downloads ~23 MB)...");
    extractor = await pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2");
    console.log("[embedder] Model ready.");
  }
  return extractor;
}

/** Embed a single string. Returns a normalised 384-dim float array. */
export async function embed(text: string): Promise<number[]> {
  const ext = await getExtractor();
  const output = await ext(text, { pooling: "mean", normalize: true });
  return Array.from(output.data as Float32Array);
}

/**
 * Embed a batch of strings. More efficient than calling embed() in a loop
 * because the ONNX runtime processes the batch together.
 */
export async function embedBatch(texts: string[]): Promise<number[][]> {
  const ext = await getExtractor();
  const output = await ext(texts, { pooling: "mean", normalize: true });
  return output.tolist() as number[][];
}

export function isModelLoaded(): boolean {
  return extractor !== null;
}
