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

### ADR-010 Storage and video delivery

One `StorageService` with a local driver (disk + HMAC-signed URLs, for development) and an S3
driver (presigned GETs, works with R2/MinIO/Spaces). Videos are transcoded by a BullMQ worker into
HLS (H.264/AAC, 6 s segments, no upscaling). Playlists are served through the API with the signed
token in the path so relative segment URLs inherit it.

### ADR-011 Live classes on LiveKit

The API mints room tokens: hosts publish and administer, students subscribe and chat. Students
join only after the host starts. Attendance minutes come from signed LiveKit webhooks. Without
credentials, live endpoints answer 503.

### ADR-012 Notifications

Rows in `notifications` are the source of truth; Redis pub/sub fans out to a Socket.IO gateway for
open browsers, and a queue job sends Expo push. `PUSH_ENABLED=false` records pushes in the outbox.

### ADR-013 AI assistant: Claude, full-text retrieval now, vectors later

- Provider seam `LlmProvider`; the adapter uses the official Anthropic SDK, model
  `claude-opus-5-5` by default (`AI_MODEL`), with server-side refusal fallback enabled.
- Text in, text out: the model gets no tools, so it cannot read or change marks, fees, records
  or permissions. Teacher-assistant output is a draft the teacher copies; nothing is saved.
- Retrieval: lesson text and PDF text layers (poppler `pdftotext`) are chunked into `ai_chunks`.
  Search is Postgres full-text (`to_tsvector`, OR query), and the access rule (this course;
  published lessons unless the caller manages the course) is applied in the same SQL query.
- Why not pgvector yet: the local Postgres lacks the extension and building it was not permitted
  on the dev machine. Full-text search needs no embedding provider and works today. Upgrade path:
  add an `embedding vector` column, embed chunks in the indexing job, and rank by a hybrid of
  vector similarity and `ts_rank_cd`.
- Cost control: per-user daily request limit, institute monthly budget on estimated cost
  (list prices × tokens, stored per call). Both are soft caps checked before each call.

### ADR-014 Analytics from live queries

Dashboards run aggregate SQL at request time; nothing is precomputed or estimated. Missing data
shows as null/"—". CSV exports neutralise spreadsheet formulas.

### ADR-015 Mobile app

Expo (SDK 58, Expo Router). Native video and uploads in-app; live classes, online payment and
timed exams open the web app in the browser to avoid duplicating sensitive flows.

### ADR-016 Live-class recordings

LiveKit Egress records each online class (room composite, speaker layout, MP4) straight into the
institute's S3-compatible bucket at `recordings/<yyyy>/<mm>/<id>/original.mp4`. When the class
ends, a finaliser polls Egress until the upload completes (BullMQ, up to 40 minutes; also
triggered by the `egress_ended` webhook, with a 5-minute sweep as a safety net), then registers the
file as a media asset so the existing FFmpeg → HLS pipeline and signed playback apply unchanged.
When the video is ready, the recording is published to the batch and its students are notified.

- Recording starts when the host's browser connects (the room must exist first) and again on the
  host's `participant_joined` webhook; an advisory lock keeps it to one recording per session.
- Access follows the live class: hosts (class teacher, batch teachers, staff with
  `live_classes.start`) see all states and can delete; current batch students see READY ones
  only. Recordings are not added to course lessons, because a course is shared by several
  batches and a recording shows one batch's students.
- Requires `STORAGE_DRIVER=s3` with explicit keys; LiveKit cannot write to this server's disk.
  With local storage recording reports itself off rather than pretending.
- Rewind during the class itself (delayed HLS of the live room) was not built: it removes
  interaction for viewers and recordings cover the need.
- Recorded at 1080p by default (`LIVE_RECORDING_QUALITY`): LiveKit's 720p default made shared
  slides illegible. Videos get a 240p–1080p ladder encoded in a single FFmpeg pass, and the web
  player uses hls.js wherever Media Source exists (even where Chrome could play HLS natively) so
  viewers get a manual quality menu.
