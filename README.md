
# RAG Microservice

A minimal, production-aware **Retrieval-Augmented Generation (RAG)** microservice built with TypeScript/Node.js .

---

## Architecture Overview

```
POST /ingest   →  Load JSON → Chunk → Embed (local ONNX, CPU) → Upsert → Persist to disk
POST /query    →  Embed question → Cosine search → top-k chunks → LLM (OpenRouter) → Response
GET  /health   →  Vector store count + model load status
```

---

## Setup & Running

### Prerequisites

- Node.js 18+
- A free [OpenRouter](https://openrouter.ai) account and API key — no credit card required

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment

```bash
cp .env.example .env
# Edit .env and set: OPENROUTER_API_KEY=<your key>
```

### 3. Start the server

```bash
npm run dev
```

On first startup, the ONNX embedding model downloads (~23 MB) and is cached locally. Subsequent starts are instant.

### 4. Ingest the FAQ data (once)

```bash
curl -X POST http://localhost:3000/ingest
```

This embeds all 20 FAQ items and saves them to `data/vector_store.json`. On every subsequent server restart, embeddings load from disk automatically — **no re-embedding needed**.

> First-time ingestion takes ~2–3 minutes on CPU. After that it's instant on restart.

---

## LLM Provider — OpenRouter (free tier)

**Primary model:** `meta-llama/llama-3.3-70b-instruct:free`

Free tier models on OpenRouter can be temporarily rate-limited (429) depending on demand. The service handles this automatically with a **fallback chain** — it tries each model in order until one responds:

1. `meta-llama/llama-3.3-70b-instruct:free`
2. `google/gemma-3-27b-it:free`
3. `nvidia/nemotron-3-super-120b-a12b:free`
4. `openai/gpt-oss-20b:free`
5. `google/gemma-3-12b-it:free`
6. `nousresearch/hermes-3-llama-3.1-405b:free`
7. `openrouter/free` — guaranteed last resort, OpenRouter picks any available free model

You can override the primary model by setting `OPENROUTER_MODEL` in `.env`.

**Note:** `/ingest` makes **zero API calls** — embeddings run entirely locally via ONNX on CPU. Only `/query` calls OpenRouter.

---

## Embedding — `@huggingface/transformers` (local, zero cost)

Model: **`Xenova/all-MiniLM-L6-v2`**

- Runs fully on CPU via ONNX runtime — no GPU, no API key, no cost
- Produces 384-dimensional normalised vectors
- ~23 MB, downloaded once and cached in `.cache/`

---

## Chunking Strategy

**One chunk per FAQ item, combining question + answer:**

```
Q: What is Everdraft and how does it work?
A: Everdraft is Beem's flagship instant cash advance product...
```

**Reasoning:**

1. **Semantic completeness** — Q+A together form the natural unit of meaning. Embedding the answer alone loses the "what is being answered" signal; the question alone loses the answer content. Combined, retrieval is more accurate.
2. **No splitting needed** — Each FAQ answer is 50–150 words, well within the model's 512-token window. Sub-chunk splitting would add complexity with no benefit at this scale.
3. **Category as metadata, not embedding** — The category field (`everdraft`, `direct_deposit`, etc.) is stored separately for optional pre-filtering before similarity search. Including it in the embedding would add noise.
4. **Idempotency** — Each FAQ maps to exactly one chunk with a stable `id` (`FAQ-001`…`FAQ-020`), so upsert cleanly handles repeated `/ingest` calls.

---

## API Reference

### `GET /health`

Returns vector store document count and model status.

```bash
curl http://localhost:3000/health
```
```json
{"status":"ok","vector_store_count":20,"model_loaded":true}
```

---

### `POST /ingest`

Loads `data/beem_faqs.json`, embeds all 20 FAQ chunks, upserts to the vector store, and persists to disk. Idempotent — safe to call multiple times.

| Query param | Description |
|-------------|-------------|
| `?force=true` | Force full re-embed even if store is already populated |

```bash
curl -X POST http://localhost:3000/ingest
```

First call (embeddings generated and saved):
```json
{"message":"Ingestion complete.","count":20,"skipped":false}
```

Subsequent calls (loaded from disk, skipped):
```json
{"message":"Vector store already up-to-date (loaded from disk cache). Use ?force=true to re-embed.","count":20,"skipped":true}
```

---

### `POST /query`

Embeds the question, retrieves top-k chunks by cosine similarity, calls the LLM with context, and returns a grounded answer.

**Request body:**

| Field | Type | Required | Default | Description |
|-------|------|----------|---------|-------------|
| `question` | string | yes | — | The user's question |
| `top_k` | number | no | 3 | Chunks to retrieve (1–10) |
| `category` | string | no | — | Optional filter: `everdraft`, `direct_deposit`, `credit_building`, `cashback`, `account_management`, `security`, `eligibility` |

**Response:**

| Field | Type | Description |
|-------|------|-------------|
| `answer` | string | LLM-generated answer grounded in retrieved FAQ chunks |
| `sources` | string[] | FAQ IDs of the retrieved chunks used as context |
| `latency_ms` | number | Wall-clock time for the full query pipeline |

---

## Sample Requests & Responses

### 1. Health check

```bash
curl http://localhost:3000/health
```
```json
{"status":"ok","vector_store_count":20,"model_loaded":true}
```

---

### 2. Ingest (already cached)

```bash
curl -X POST http://localhost:3000/ingest
```
```json
{"message":"Vector store already up-to-date (loaded from disk cache). Use ?force=true to re-embed.","count":20,"skipped":true}
```

---

### 3. Cash advance question

```bash
curl -X POST http://localhost:3000/query \
  -H "Content-Type: application/json" \
  -d '{"question": "How do I get a cash advance with Beem?", "top_k": 3}'
```
```json
{
  "answer": "To get a cash advance with Beem, first set up direct deposit in the Beem app (Account → Direct Deposit → Get Routing and Account Number). Once your direct deposit is active and Beem has reviewed your deposit history, you can request an Everdraft advance in the app; funds are typically available within seconds of the request. Repayment is automatic from your next paycheck.",
  "sources": ["FAQ-008", "FAQ-001", "FAQ-013"],
  "latency_ms": 14658
}
```

---

### 4. Fees and interest question

```bash
curl -X POST http://localhost:3000/query \
  -H "Content-Type: application/json" \
  -d '{"question": "Does Beem charge interest on cash advances?", "top_k": 2}'
```
```json
{
  "answer": "No, Beem's Everdraft cash advances have zero interest and no mandatory fees. (Optional tips are voluntary and do not affect eligibility.)",
  "sources": ["FAQ-003", "FAQ-013"],
  "latency_ms": 16189
}
```

---

### 5. Edge case — empty question

```bash
curl -X POST http://localhost:3000/query \
  -H "Content-Type: application/json" \
  -d '{"question": ""}'
```
```json
{"error":"Field 'question' is required and must be a non-empty string."}
```

---

## Known Limitations & What I'd Improve

### Limitations

- **Free LLM rate limits** — OpenRouter free tier models allow 200 requests/day and 20/minute per model. The service automatically retries through 7 fallback models, but under heavy load all may be throttled simultaneously. Adding OpenRouter credits resolves this entirely.
- **First ingest is slow (~2–3 min)** — Embedding 20 items on CPU takes time. After the first ingest, the vector store is persisted to disk and restarts are instant.
- **In-memory store is process-local** — Not shared across multiple Node.js processes. Fine for a single-instance service.
- **No authentication** — Endpoints are unauthenticated. In production, `/ingest` would be protected behind an internal service token.

### What I'd Improve With More Time

1. **Streaming responses** — `stream: true` on the LLM call piped via SSE to the client for faster perceived latency.
2. **Hybrid search** — Combine dense (semantic) retrieval with BM25 keyword matching for better recall on exact-match queries.
3. **Input validation with Zod** — Replace manual `typeof` checks with a schema validator.
4. **Structured logging** — Replace `console.log` with `pino` for JSON log output suitable for log aggregation.
5. **Docker** — `Dockerfile` + `docker-compose.yml` for single-command startup in any environment.
6. **Integration tests** — `supertest` + a mock LLM client to verify retrieval correctness without live API calls.
