import "dotenv/config";
import express from "express";
import { router } from "./routes";
import { requestLogger } from "./middleware";

const PORT = Number(process.env.PORT ?? 3000);

const app = express();

app.use(express.json());
app.use(requestLogger);
app.use("/", router);

// 404 handler
app.use((_req, res) => {
  res.status(404).json({ error: "Not found." });
});

// Global error handler
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error("[server] Unhandled error:", err);
  res.status(500).json({ error: "Internal server error." });
});

app.listen(PORT, () => {
  console.log(`[server] Beem RAG microservice running on http://localhost:${PORT}`);
  console.log(`[server] Endpoints: POST /ingest  POST /query  GET /health`);
});
