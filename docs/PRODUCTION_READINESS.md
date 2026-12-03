# Production readiness

**Verdict: not production-ready.** Phases 1–5 are built and tested; the items below must be closed
before real student data is stored.

## Blockers

- [ ] TOTP MFA for owner/super-admin/admin roles.
- [ ] Production SMS provider (or disable phone OTP in UI).
- [ ] Legal review of privacy notice, consent wording (incl. minors), retention policy — DPDP Act 2023.
- [ ] Error reporting (Sentry or equivalent) and alerting on `/health/ready`.
- [ ] Backup restore drill executed and recorded.
- [ ] Penetration test / independent security review.
- [ ] Load test of login, timetable and student list at expected peak.

## Done

- [x] Env validation; dev secrets and dev drivers rejected outside development/test.
- [x] Helmet, CSP, CORS allow-list, rate limiting, argon2id, token rotation.
- [x] Audit log; structured logs with redaction and request IDs.
- [x] Health endpoints; non-root Docker image with healthcheck.
- [x] CI: format, lint, typecheck, unit, integration, build, dependency audit, secret scanning.
- [x] Encrypted backup script.
