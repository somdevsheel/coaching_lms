# Staging

Mirror production at smaller scale with **separate** database, Redis, SMTP credentials and secrets.

- `NODE_ENV=staging` — enables production safety checks (SMTP required, dev secrets rejected,
  Swagger off unless `SWAGGER_ENABLED=true`, Secure cookies).
- Deploy on every merge to `main` after CI passes; run `prisma migrate deploy` as a release step.
- Use anonymised or synthetic data only; never copy production personal data into staging.
