import type { VectorEntry } from "./types";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "fs";
import { join } from "path";

const PERSIST_DIR = join(__dirname, "..", "data");
const PERSIST_FILE = join(PERSIST_DIR, "vector_store.json");

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot   += a[i]! * b[i]!;
    normA += a[i]! * a[i]!;
    normB += b[i]! * b[i]!;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

class VectorStore {
  private entries: VectorEntry[] = [];

  constructor() {
    this.loadFromDisk();
  }

  upsert(entry: VectorEntry): void {
    const idx = this.entries.findIndex((e) => e.id === entry.id);
    if (idx >= 0) {
      this.entries[idx] = entry;
    } else {
      this.entries.push(entry);
    }
  }

  saveToDisk(): void {
    try {
      mkdirSync(PERSIST_DIR, { recursive: true });
      writeFileSync(PERSIST_FILE, JSON.stringify(this.entries), "utf-8");
      console.log(`[vectorStore] Saved ${this.entries.length} entries to disk.`);
    } catch (err) {
      console.error("[vectorStore] Failed to save to disk:", err);
    }
  }

  private loadFromDisk(): void {
    if (!existsSync(PERSIST_FILE)) return;
    try {
      const raw = readFileSync(PERSIST_FILE, "utf-8");
      this.entries = JSON.parse(raw) as VectorEntry[];
      console.log(`[vectorStore] Loaded ${this.entries.length} entries from disk cache.`);
    } catch (err) {
      console.warn("[vectorStore] Could not load disk cache, starting fresh:", err);
      this.entries = [];
    }
  }

  search(queryEmbedding: number[], topK: number, category?: string): Array<VectorEntry & { score: number }> {
    let pool = this.entries;
    if (category) {
      const filtered = pool.filter((e) => e.category === category);
      if (filtered.length > 0) pool = filtered;
    }
    const scored = pool.map((entry) => ({
      ...entry,
      score: cosineSimilarity(queryEmbedding, entry.embedding),
    }));
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, topK);
  }

  count(): number { return this.entries.length; }
  clear(): void   { this.entries = []; }
}

export const vectorStore = new VectorStore();