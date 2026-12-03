# AI learning assistant (Phase 11 — design, not yet implemented)

- Provider-agnostic `LlmProvider` interface (chat + embeddings) chosen by env (`LLM_PROVIDER`).
- Ingestion worker: extract text from approved PDFs/transcripts → chunk → embed → store in
  `document_chunks` with a `vector` column (pgvector; the docker-compose Postgres image ships it).
- Retrieval is **filtered by the caller's access** (course enrolment / teacher assignment) _before_
  similarity search, so the model never sees content the user cannot open. Answers cite chunks.
- Every call is metered in `ai_usage_records` with per-user/day limits.
- The assistant has **no tools that write** marks, fees, records or permissions.
