# Feature status

**Tested** means a passing automated test covers the feature. **Built** means the code exists and
has been exercised, but has no dedicated test. **Not verified** marks integrations tested only
against local stand-ins (fake HTTP servers or recorded clients), never the real service.

Last full run (2026-12-04): API end-to-end 74/74 across 14 suites, plus API unit, web
(Vitest), mobile (Jest), validation, lint and typecheck, all passing; `next build` succeeds.

## Implemented

| Area          | Feature                                                                                                                                               | Status                                                                                                                       | Evidence                                     |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Auth          | Registration, email verification, login by email/phone, lockout, rotating refresh tokens, reset/change password, sessions, login history              | Tested                                                                                                                       | `auth.e2e-spec.ts`                           |
| Auth          | TOTP MFA (required for owner/super-admin/admin), recovery codes                                                                                       | Tested                                                                                                                       | `mfa.e2e-spec.ts`                            |
| Auth          | Phone OTP                                                                                                                                             | Tested (memory driver)                                                                                                       | No production SMS provider                   |
| RBAC          | 12 system roles, custom roles, escalation guards, IDOR → 404                                                                                          | Tested                                                                                                                       | `rbac.e2e-spec.ts`                           |
| Audit         | Transactional audit log + viewer                                                                                                                      | Tested (API)                                                                                                                 | `rbac.e2e-spec.ts`                           |
| Rate limiting | Redis-backed throttling                                                                                                                               | Tested                                                                                                                       | `throttle.e2e-spec.ts`                       |
| Academics     | Subjects, courses, classrooms, sessions, batches, enrolment with capacity lock                                                                        | Tested                                                                                                                       | `academics.e2e-spec.ts`                      |
| Students      | Admission workflow, guardians, notes, CSV import, documents (upload, verify, signed view)                                                             | Tested                                                                                                                       | `academics.e2e-spec.ts`, `media.e2e-spec.ts` |
| Timetable     | Single/recurring sessions, conflict checks, reschedule, substitute, cancel                                                                            | Tested                                                                                                                       | `academics.e2e-spec.ts`                      |
| Media         | Uploads with size caps and byte sniffing; local storage with signed URLs                                                                              | Tested                                                                                                                       | `media.e2e-spec.ts`                          |
| Media         | S3-compatible storage driver                                                                                                                          | Verified manually 2026-12-04 against AWS S3 (uploads, HLS streaming via the API)                                             | No automated test against S3                 |
| Video         | FFmpeg → HLS in one pass (240/360/480/720/1080, no upscaling), signed playback, retry, orphan cleanup; player with quality menu, speed, ±10 s, resume | Tested (real FFmpeg)                                                                                                         | `media.e2e-spec.ts`, `jobs.e2e-spec.ts`      |
| LMS           | Modules, lessons (video/document/text), ordering, publish rules, progress                                                                             | Tested                                                                                                                       | `media.e2e-spec.ts`                          |
| Learning      | Attendance (marking, corrections, live minutes), assignments with attachments, online/offline exams, grading, result release                          | Tested                                                                                                                       | `learning.e2e-spec.ts`, `live.e2e-spec.ts`   |
| Fees          | Fee plans, invoices, offline payments, Razorpay orders/webhooks/refunds, receipts, reminders                                                          | Tested against a fake Razorpay server; real Razorpay **not verified**                                                        | `fees.e2e-spec.ts`, `jobs.e2e-spec.ts`       |
| Live classes  | LiveKit tokens (host/listener), go-live, end, signed webhooks → participation                                                                         | Tested with real token signing; real LiveKit server **not verified**                                                         | `live.e2e-spec.ts`                           |
| Live classes  | Automatic recording (LiveKit Egress → S3) → HLS → published to the batch, students notified; failed/processing states; delete                         | Tested with a fake recorder and real FFmpeg; verified manually 2026-12-04 with real LiveKit Cloud Egress → AWS S3 → playback | `recordings.e2e-spec.ts`                     |
| Notifications | In-app inbox, Socket.IO real-time delivery, Expo push with dead-token pruning                                                                         | Tested against a fake Expo server; real push **not verified**                                                                | `live.e2e-spec.ts`                           |
| AI assistant  | Student tutor with retrieval over published lessons + PDF text, inline citations, conversations                                                       | Tested against a fake Anthropic server; real API **not verified**                                                            | `ai.e2e-spec.ts`, `ai/text.spec.ts`          |
| AI assistant  | Teacher assistant drafts (MCQs, summaries, lesson plans); drafts only, never saved as records                                                         | Tested (fake server)                                                                                                         | `ai.e2e-spec.ts`                             |
| AI assistant  | Per-user daily limit, monthly budget cap, usage and estimated-cost report                                                                             | Tested                                                                                                                       | `ai.e2e-spec.ts`                             |
| Analytics     | Institute, teacher and student dashboards from live records; CSV exports (batches, exam results, payments)                                            | Tested (API)                                                                                                                 | `analytics.e2e-spec.ts`                      |
| Monitoring    | Health (live/ready), Prometheus `/api/v1/metrics` (token-protected, route-pattern labels)                                                             | Tested                                                                                                                       | `metrics.e2e-spec.ts`                        |
| Web           | All admin, teacher and student screens incl. video player, live room, AI assistant, analytics                                                         | Tested (key flows)                                                                                                           | `apps/web/tests`, Playwright `e2e/`          |
| Mobile        | Expo app: login + MFA, today, courses, lessons (HLS), tasks with uploads, fees, alerts, push registration                                             | Typecheck/lint/unit tested; Android bundle exports; **not run on a device**                                                  | `apps/mobile`                                |

## Known issues

- Two timing-sensitive e2e tests (concurrent classroom double-booking; document signed links)
  failed once each under full-suite load on 2026-12-04 and pass on their own and in later full
  runs. Not yet investigated.
- Recordings need `STORAGE_DRIVER=s3`; with local storage the live room says recording is off.
- After a server restart the API dev build can fail with "Cannot find module dist/main"; delete
  `apps/api/tsconfig.build.tsbuildinfo` and start again.

## Known gaps (not implemented)

- **pgvector semantic search.** Retrieval uses Postgres full-text search (see ADR-013). The local
  pgvector build was not permitted on this machine, so vector search waits for a Postgres with the
  extension (e.g. the `pgvector/pgvector` Docker image).
- Video speech transcription (video lessons contribute only their written notes to the AI index);
  OCR for scanned PDFs.
- Parent portal and guardian logins.
- Production SMS provider.
- Sentry error reporting and OpenTelemetry tracing.
- Load tests, backup restore drill, accessibility audit, penetration test.
- Social login.
- LMS features planned from the comparison with other LMS products (see `IMPLEMENTATION_PLAN.md`,
  phase 13): doubts/Q&A, batch announcements, test series with ranks, certificates, course
  catalogue with self-enrolment, scheduled content release, streaks and badges.
