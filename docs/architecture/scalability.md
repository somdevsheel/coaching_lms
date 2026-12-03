# Scalability

Target: one institute, 1,000–10,000 users, multiple concurrent live classes, large video library.

| Concern         | Approach                                                                                                                     |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| API instances   | Stateless; sessions/permissions/rate limits in Postgres + Redis, so instances scale horizontally behind a load balancer.     |
| DB connections  | Prisma pool per instance (`connection_limit` in `DATABASE_URL`); add PgBouncer (transaction mode) beyond ~4 instances.       |
| Hot reads       | Principal (roles/permissions) cached in Redis for 60 s with explicit invalidation.                                           |
| Lists           | All list endpoints paginated (max 100) with allow-listed sort fields and supporting indexes.                                 |
| Background work | BullMQ queues with retries/backoff; run workers as a separate deployment in production.                                      |
| Media           | (Phase 6) Uploads direct to object storage via pre-signed URLs; HLS via CDN with signed URLs. API never proxies media bytes. |
| Live classes    | (Phase 7) LiveKit SFU carries all audio/video; the API only issues tokens and processes webhooks.                            |
| Exams           | (Phase 8) Server-authoritative timing; autosave writes are small upserts keyed by attempt + question.                        |

**Capacity is not claimed until measured.** Load tests (k6) are a Phase 12 deliverable.
