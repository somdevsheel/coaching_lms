# Implementation plan

Single-institute coaching management system + LMS. Phases follow the master prompt (`prompt.md`).
Status legend: ✅ done and tested · 🟡 partly done · ⬜ not started.

| #   | Phase                                                                                  | Status | Notes                                                                              |
| --- | -------------------------------------------------------------------------------------- | ------ | ---------------------------------------------------------------------------------- |
| 1   | Monorepo, tooling, Docker, CI, env validation, logging, health                         | ✅     | pnpm + Turborepo, NestJS 11, Next 15, Prisma 6, GitHub Actions (verify + security) |
| 2   | Auth, sessions, RBAC, audit                                                            | 🟡     | All except TOTP MFA for admin roles and social login                               |
| 3   | Institute profile, courses, subjects, classrooms, sessions, batches, staff, teachers   | ✅     |                                                                                    |
| 4   | Students & admissions (status workflow, guardians, notes, CSV import, ID card)         | 🟡     | Document uploads wait for object storage (Phase 6)                                 |
| 5   | Timetable (single + recurring, conflicts, reschedule, substitute, cancel)              | ✅     | DB exclusion constraints guard races                                               |
| 6   | Media storage, video upload, FFmpeg → HLS, signed playback, course content             | ⬜     | Design: `architecture/video-pipeline.md`                                           |
| 7   | Live classes (LiveKit), recordings, chat, WebSocket gateway                            | ⬜     | Design: `architecture/live-class-architecture.md`                                  |
| 8   | Attendance, assignments, exams/quizzes, grading, results                               | ⬜     |                                                                                    |
| 9   | Expo mobile app (student/teacher) + push notifications                                 | ⬜     | `@cip/api-client` already supports native token storage                            |
| 10  | Fees, invoices, Razorpay payments + webhooks, refunds, reports                         | ⬜     |                                                                                    |
| 11  | AI tutor (RAG on pgvector), analytics dashboards                                       | ⬜     | Design: `architecture/ai-architecture.md`                                          |
| 12  | Hardening: MFA, observability (OTel/Sentry), load tests, DR drill, accessibility audit | ⬜     | See `PRODUCTION_READINESS.md`                                                      |

## Next steps (recommended order)

1. TOTP MFA for `MFA_REQUIRED_ROLES` (Phase 2 gap; production blocker).
2. Phase 6 object storage (S3-compatible) — unblocks student documents, then video.
3. Phase 8 attendance (depends only on timetable sessions, already built).
4. Phase 10 fees — high business value; needs Razorpay test keys from the institute.
5. Phase 9 mobile, 7 live classes, 11 AI.
