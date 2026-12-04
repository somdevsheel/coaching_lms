# Production readiness

**Verdict: not production-ready.** Phases 1–11 are built and tested against local stand-ins.
Close the items below before real student data or money flows through the system.

## Blockers

- [ ] Verify every external integration in staging with real credentials: Anthropic API, Razorpay
      (test mode, then live), LiveKit, S3-compatible storage, Expo push on physical devices.
- [ ] Production SMS provider (or hide phone OTP in the UI).
- [ ] Legal review of the privacy notice, consent wording (including minors), retention policy and
      the use of an AI provider with student questions. This project makes no compliance claim.
- [ ] Error reporting (Sentry or equivalent); alerts on `/health/ready` and on metrics.
- [ ] Backup restore drill executed and recorded.
- [ ] Penetration test / independent security review.
- [ ] Load test at expected peak (login, timetable, student list, video delivery, exam start).
- [ ] Redis ≥ 6.2 (BullMQ warns on 6.0, which the local dev box runs).
- [ ] Mobile: real bundle id/package name, EAS project id, store listings.

## Done

- [x] Env validation; dev drivers and missing secrets rejected outside development/test.
- [x] Helmet, CSP, CORS allow-list, rate limiting, argon2id, token rotation, MFA for admins.
- [x] Audit log; structured logs with redaction and request IDs.
- [x] Signed, expiring media URLs; upload size caps and content sniffing.
- [x] Webhooks verified (Razorpay HMAC, LiveKit JWT) and de-duplicated.
- [x] AI: answers only from content the user may view; no tools, so it cannot change any record;
      per-user daily limit and monthly budget; usage and estimated cost recorded per call.
- [x] Health endpoints; token-protected Prometheus metrics.
- [x] CI: format, lint, typecheck, unit, integration, build, dependency audit, secret scanning.
- [x] Encrypted backup script.
