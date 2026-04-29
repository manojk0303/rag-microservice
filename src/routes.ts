import { type Request, type Response, Router } from "express";
import { readFile } from "fs/promises";
import { join } from "path";
import type { FaqItem, QueryRequest } from "./types";
import { embedBatch, embed, isModelLoaded } from "./embedder";
import { vectorStore } from "./vectorStore";
import { generateAnswer } from "./llm";

const FAQ_PATH = join(__dirname, "..", "data", "beem_faqs.json");

export const router = Router();

router.post("/ingest", async (req: Request, res: Response) => {
  try {
    const raw = await readFile(FAQ_PATH, "utf-8");
    const faqs: FaqItem[] = JSON.parse(raw) as FaqItem[];

    const force = req.query["force"] === "true";
    if (!force && vectorStore.count() === faqs.length) {
      res.status(200).json({
        message: "Vector store already up-to-date (loaded from disk cache). Use ?force=true to re-embed.",
        count: vectorStore.count(),
        skipped: true,
      });
      return;
    }

    const chunkTexts = faqs.map((f) => `Q: ${f.question}\nA: ${f.answer}`);
    const embeddings = await embedBatch(chunkTexts);

    for (let i = 0; i < faqs.length; i++) {
      const faq = faqs[i]!;
      vectorStore.upsert({
        id: faq.id,
        category: faq.category,
        chunkText: chunkTexts[i]!,
        embedding: embeddings[i]!,
      });
    }

    vectorStore.saveToDisk();

    res.status(200).json({ message: "Ingestion complete.", count: faqs.length, skipped: false });
  } catch (err) {
    console.error("[ingest] Error:", err);
    res.status(500).json({ error: "Ingestion failed.", detail: String(err) });
  }
});

router.post("/query", async (req: Request, res: Response) => {
  const start = Date.now();
  const { question, top_k = 3, category } = req.body as QueryRequest;

  if (!question || typeof question !== "string" || question.trim().length === 0) {
    res.status(400).json({ error: "Field 'question' is required and must be a non-empty string." });
    return;
  }

  if (vectorStore.count() === 0) {
    res.status(503).json({ error: "Vector store is empty. Call POST /ingest first." });
    return;
  }

  const k = Math.max(1, Math.min(Number(top_k) || 3, 10));

  try {
    const queryEmbedding = await embed(question.trim());
    const hits = vectorStore.search(queryEmbedding, k, category);

    if (hits.length === 0) {
      res.status(200).json({
        answer: "I could not find any relevant information for your question.",
        sources: [],
        latency_ms: Date.now() - start,
      });
      return;
    }

    const answer = await generateAnswer(question.trim(), hits);

    res.status(200).json({
      answer,
      sources: hits.map((h) => h.id),
      latency_ms: Date.now() - start,
    });
  } catch (err) {
    console.error("[query] Error:", err);
    res.status(500).json({ error: "Query failed.", detail: String(err) });
  }
});

router.get("/health", (_req: Request, res: Response) => {
  res.status(200).json({
    status: "ok",
    vector_store_count: vectorStore.count(),
    model_loaded: isModelLoaded(),
  });
});