# Coding standards

- TypeScript strict everywhere. Prettier (100 cols, single quotes); ESLint flat configs per app.
- Request validation only through shared Zod schemas in `@cip/validation`.
- Every mutating service method: permission check (decorator) → scope check → transaction →
  `audit.log(..., tx)`.
- Never trust client-supplied identity or prices; derive from the session and the database.
- Money in integer paise; times as UTC instants, displayed in the institute zone.
- No fabricated data in production paths. Dev-only drivers (`MAIL_DRIVER=log`) are rejected by env
  validation in staging/production.
- Do not mark a feature done in `FEATURE_STATUS.md` until it has passing tests.
