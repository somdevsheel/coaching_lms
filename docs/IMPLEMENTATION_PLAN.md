# Implementation plan

Single-institute coaching management system + LMS. Phases follow the master prompt (`prompt.md`).
Status: ✅ done and tested · 🟡 partly done · ⬜ not started.

| #   | Phase                                                                        | Status | Notes                                                                                      |
| --- | ---------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------ |
| 1   | Monorepo, tooling, Docker, CI, env validation, logging, health               | ✅     | pnpm + Turborepo, NestJS 11, Next 15, Prisma 6                                             |
| 2   | Auth, sessions, RBAC, audit, MFA                                             | 🟡     | Social login not done                                                                      |
| 3   | Institute, courses, subjects, classrooms, sessions, batches, staff, teachers | ✅     |                                                                                            |
| 4   | Students & admissions incl. documents                                        | ✅     |                                                                                            |
| 5   | Timetable                                                                    | ✅     | DB exclusion constraints guard races                                                       |
| 6   | Storage, uploads, FFmpeg → HLS, signed playback, course content              | 🟡     | S3 driver not verified against a real bucket                                               |
| 7   | Live classes (LiveKit), WebSocket notifications                              | 🟡     | Real LiveKit not verified; recordings built (phase 13.1)                                   |
| 8   | Attendance, assignments, exams, grading, results                             | ✅     |                                                                                            |
| 9   | Expo mobile app + push                                                       | 🟡     | Not run on a device; needs EAS project id and real bundle id                               |
| 10  | Fees, invoices, Razorpay, refunds, reminders                                 | 🟡     | Real Razorpay test keys not exercised                                                      |
| 11  | AI tutor + teacher assistant (RAG), analytics dashboards                     | 🟡     | Full-text retrieval instead of pgvector; real Anthropic API not exercised                  |
| 12  | Hardening                                                                    | 🟡     | Prometheus metrics done; Sentry/OTel, load tests, DR drill, a11y audit, parent portal open |

## Phase 13: LMS features from other LMS products

Compared against Moodle, Canvas, Google Classroom, Teachable/Thinkific and Indian coaching apps
(Classplus, Teachmint, Physics Wallah, Unacademy). Built one at a time, each with tests.

| #    | Feature                                                             | Priority | Status |
| ---- | ------------------------------------------------------------------- | -------- | ------ |
| 13.1 | Live-class recordings published automatically (pause/rewind/resume) | P1       | ✅     |
| 13.2 | Doubts / Q&A on lessons (students ask, teachers answer)             | P1       | ⬜     |
| 13.3 | Batch announcements board                                           | P1       | ⬜     |
| 13.4 | Test series: rank, percentile, solutions, topic-wise analysis       | P1       | ⬜     |
| 13.5 | Certificates of completion                                          | P2       | ⬜     |
| 13.6 | Parent portal (attendance, results, fees)                           | P2       | ⬜     |
| 13.7 | Course catalogue and self-enrolment with payment                    | P2       | ⬜     |
| 13.8 | Scheduled content release (by date or order)                        | P3       | ⬜     |
| 13.9 | Streaks and badges                                                  | P3       | ⬜     |

## Next steps (recommended order)

1. Run against real services in staging: Anthropic, Razorpay test mode, LiveKit (incl. Egress
   recording into an S3/R2 bucket), S3, Expo push on devices. Each is currently tested only
   against local stand-ins.
2. Postgres with pgvector (Docker image) → add embeddings for hybrid retrieval (ADR-013).
3. Sentry + alerting on `/health/ready` and the Prometheus metrics.
4. Load test (login, timetable, student list, HLS segment delivery) and backup restore drill.
5. Parent portal; SMS provider.
