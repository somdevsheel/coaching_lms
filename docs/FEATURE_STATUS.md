# Feature status

Only features with passing automated tests are marked **Tested**. "Built" means the code exists
and has been exercised manually but lacks a dedicated test.

## Implemented

| Area          | Feature                                                                                                          | Status                 | Evidence                                                        |
| ------------- | ---------------------------------------------------------------------------------------------------------------- | ---------------------- | --------------------------------------------------------------- |
| Auth          | Self-registration (student) with consent, email verification                                                     | Tested                 | `auth.e2e-spec.ts`                                              |
| Auth          | Login by email or phone; lockout after 5 failures; enumeration-safe responses                                    | Tested                 | `auth.e2e-spec.ts`                                              |
| Auth          | Access + rotating refresh tokens; reuse detection; HttpOnly cookie (web), body token (mobile)                    | Tested                 | `auth.e2e-spec.ts`                                              |
| Auth          | Forgot/reset password, change password, session list/revoke, login history                                       | Tested                 | `auth.e2e-spec.ts`                                              |
| Auth          | Phone OTP (send/verify)                                                                                          | Tested (memory driver) | No production SMS provider yet                                  |
| Auth          | Staff invites (set-password link)                                                                                | Tested                 | `rbac.e2e-spec.ts`                                              |
| RBAC          | 12 system roles, custom roles, permission checks, privilege-escalation guards, IDOR → 404                        | Tested                 | `rbac.e2e-spec.ts`                                              |
| Audit         | Transactional audit log + viewer                                                                                 | Tested (API)           | `rbac.e2e-spec.ts`                                              |
| Rate limiting | Redis-backed throttling                                                                                          | Tested                 | `throttle.e2e-spec.ts`                                          |
| Institute     | Profile (public + admin), settings                                                                               | Built                  | Used by web E2E                                                 |
| Academics     | Subjects, courses (draft/publish/archive, public catalog), classrooms, academic sessions                         | Tested                 | `academics.e2e-spec.ts`, Playwright                             |
| Batches       | Capacity-checked enrolment (row lock), roster, teacher assignment                                                | Tested                 | `academics.e2e-spec.ts`                                         |
| Students      | Admission (transactional with batch placement), status workflow, guardians, notes, ID card data                  | Tested                 | `academics.e2e-spec.ts`, Playwright                             |
| Students      | CSV import with dry run, all-or-nothing                                                                          | Tested                 | `academics.e2e-spec.ts`, `csv.spec.ts`                          |
| Teachers      | Profiles, subject expertise, assignment                                                                          | Built                  |                                                                 |
| Timetable     | Single & recurring sessions, conflict check (teacher/room/batch), reschedule, substitute, cancel, "my timetable" | Tested                 | `academics.e2e-spec.ts` (incl. concurrent race), `time.spec.ts` |
| Web           | Role-based dashboard and all admin screens above; teacher/student schedule views; dark mode                      | Tested (key flows)     | `tests/*.test.ts(x)`, `e2e/admin-workflow.spec.ts`              |

## Known gaps (not implemented)

- TOTP MFA for admin roles; social login.
- Student document uploads (needs object storage).
- Production SMS provider (SMS returns 503 in staging/production until configured).
- Parent portal and guardian accounts.
- WebSocket gateway / real-time notifications.
- OpenTelemetry tracing, Sentry error reporting.
- Mobile app (Phase 9).
- Load and performance testing.
- Phases 6–12 functionality: video, live classes, attendance, exams, fees/payments, AI, analytics.
