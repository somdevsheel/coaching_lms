# Architecture decision records

Short ADRs; newest last.

### ADR-001 Single-institute, no multi-tenancy

No `tenant_id` columns, a singleton `institute_profile` row. Simpler queries and authorisation;
a second institute means a second deployment.

### ADR-002 Modular monolith (NestJS) + background workers

One deployable API with feature modules; workers run the same image with `RUN_WORKERS=true`.
Split services only when a module needs independent scaling (video transcoding is the likely first).

### ADR-003 Prisma 6 + raw SQL where Postgres does it better

Prisma for CRUD and migrations; exclusion constraints, sequences and check constraints live in SQL
migrations. Pinned to Prisma 6 (`prisma-client-js`) for stability.

### ADR-004 Shared Zod schemas

`@cip/validation` is the single source of truth for request validation in API and web forms, and
generates Swagger schemas via `z.toJSONSchema`.

### ADR-005 Token model

Short-lived JWT access token in memory; opaque, hashed, rotating refresh token. Web gets it in an
HttpOnly SameSite=Strict cookie scoped to `/api/v1/auth`; native apps store it in SecureStore.
Rejected: long-lived JWTs (no revocation) and localStorage (XSS exposure).

### ADR-006 Database-enforced scheduling integrity

`btree_gist` exclusion constraints on `tstzrange` prevent double-booking even under concurrent
requests; the app layer pre-checks to return friendly conflict lists.

### ADR-007 Money as integer paise, time as UTC instants

Display in the institute time zone (Asia/Kolkata). Recurring schedules are expanded with the
institute zone, all-or-nothing.

### ADR-008 No fake integrations

Dev-only drivers (mail `log`, SMS `log`/`memory`) are refused outside development/test. Missing
providers fail loudly (503) instead of pretending to succeed.

### ADR-009 Versions

Next.js 15, React 19, NestJS 11, TypeScript 5.9, Tailwind 4 — current stable lines with mature
ecosystems; newer majors deferred until their tooling settles.
