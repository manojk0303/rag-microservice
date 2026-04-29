import OpenAI from "openai";

let client: OpenAI | null = null;

function getClient(): OpenAI {
  if (!client) {
    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) throw new Error("OPENROUTER_API_KEY is not set in environment variables.");
    client = new OpenAI({
      baseURL: "https://openrouter.ai/api/v1",
      apiKey,
      defaultHeaders: {
        "HTTP-Referer": "https://github.com/beem-rag",
        "X-Title": "Beem RAG Microservice",
      },
    });
  }
  return client;
}

export interface ChunkContext {
  id: string;
  category: string;
  chunkText: string;
  score: number;
}

/**
 * Fallback chain using confirmed-live free models (April 2026).
 * Order: best quality first, smaller/faster models as fallbacks.
 * Final fallback: "openrouter/free" — OpenRouter auto-picks any available free model.
 */
const FALLBACK_MODELS = [
  process.env.OPENROUTER_MODEL ?? "meta-llama/llama-3.3-70b-instruct:free",
  "google/gemma-3-27b-it:free",
  "nvidia/nemotron-3-super-120b-a12b:free",
  "openai/gpt-oss-20b:free",
  "google/gemma-3-12b-it:free",
  "nousresearch/hermes-3-llama-3.1-405b:free",
  "openrouter/free",   // guaranteed fallback — OpenRouter picks whatever is up
];

function buildPrompt(question: string, chunks: ChunkContext[]): { system: string; user: string } {
  const contextBlock = chunks
    .map((c, i) => `[${i + 1}] (FAQ ID: ${c.id}, category: ${c.category})\n${c.chunkText}`)
    .join("\n\n");

  const system = `You are a helpful support assistant for Beem, an AI-first fintech platform.
Answer the user's question using ONLY the FAQ context provided below.
If the answer is not covered by the context, say: "I don't have information about that in our FAQ. Please contact Beem support."
Be concise and factual. Do not invent policies, numbers, or features not mentioned in the context.

FAQ Context:
${contextBlock}`;

  return { system, user: question };
}

export async function generateAnswer(question: string, chunks: ChunkContext[]): Promise<string> {
  const llm = getClient();
  const { system, user } = buildPrompt(question, chunks);

  let lastError: unknown;

  for (const model of FALLBACK_MODELS) {
    try {
      console.log(`[llm] Trying model: ${model}`);
      const response = await llm.chat.completions.create({
        model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        max_tokens: 512,
        temperature: 0.1,
      });

      const content = response.choices[0]?.message?.content;
      if (!content) throw new Error("LLM returned an empty response.");
      console.log(`[llm] Success with model: ${model}`);
      return content.trim();

    } catch (err: unknown) {
      const status = (err as { status?: number }).status;
      if (status === 429 || status === 503 || status === 404) {
        // 404 = model not found/removed, 429/503 = rate limited — try next
        console.warn(`[llm] Model ${model} unavailable (${status}), trying next fallback...`);
        lastError = err;
        await new Promise((r) => setTimeout(r, 300));
        continue;
      }
      throw err;
    }
  }

  throw new Error(`All models exhausted. Last error: ${String(lastError)}`);
}