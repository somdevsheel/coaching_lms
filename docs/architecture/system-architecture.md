# System architecture

A **single-institute** platform: one coaching institute owns and operates it. There is no tenant,
organisation or institute-registration concept anywhere in the code or schema.

```text
                    ┌──────────────────────┐       ┌───────────────────────┐
   Browser ───────► │  Next.js web (apps/web)│      │ Expo app (apps/mobile)│ ◄─── Android / iOS
                    └──────────┬───────────┘       └───────────┬───────────┘
                               │  HTTPS REST /api/v1 (+ WebSocket, later)│
                               ▼                                ▼
                    ┌────────────────────────────────────────────────────┐
                    │ NestJS API (apps/api) — modular monolith            │
                    │  auth · users/roles · students · teachers · academics│
                    │  timetable · audit · notifications · (later phases) │
                    └───┬──────────────┬──────────────┬──────────────────┘
                        │              │              │
                 PostgreSQL 16     Redis 7         BullMQ workers (same image,
                 (+pgvector)    cache, rate limit,   RUN_WORKERS=true)
                                 sessions, queues     email · SMS · (video, AI, reports…)

   Later phases add: object storage + CDN (media/HLS), LiveKit (live classes), Razorpay
   (payments), FCM/Expo push, an LLM provider (RAG over pgvector), OpenTelemetry/Prometheus.
```

## Principles

- **Modular monolith.** One deployable API with clear module boundaries. Background work runs in
  the same codebase as BullMQ workers and can be deployed as a separate process (`RUN_WORKERS`).
- **Backend is the authority.** Every permission, ownership and business rule is enforced in the
  API. Clients hide UI the user cannot use, nothing more.
- **Shared contracts.** `@cip/validation` Zod schemas validate requests in the API _and_ forms in
  web/mobile; `@cip/shared-types` holds roles, permissions, enums and response types.
- **Database-level integrity** where it matters: exclusion constraints prevent double-booking,
  check constraints guard money, dates and the institute singleton.
- **Heavy traffic stays off the API**: media will be served from object storage/CDN via signed
  URLs, live audio/video from LiveKit.

See also: [application-architecture.md](application-architecture.md),
[scalability.md](scalability.md), [../ARCHITECTURE_DECISIONS.md](../ARCHITECTURE_DECISIONS.md).
