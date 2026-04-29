export interface FaqItem {
  id: string;
  category: string;
  question: string;
  answer: string;
}

export interface VectorEntry {
  id: string;
  category: string;
  chunkText: string;
  embedding: number[];
}

export interface IngestResponse {
  message: string;
  count: number;
}

export interface QueryRequest {
  question: string;
  top_k?: number;
  category?: string;
}

export interface QueryResponse {
  answer: string;
  sources: string[];
  latency_ms: number;
}

export interface HealthResponse {
  status: string;
  vector_store_count: number;
  model_loaded: boolean;
}
