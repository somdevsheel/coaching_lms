# Migrations

- Create: `pnpm --filter @cip/api prisma migrate dev --name <change>` (development DB only).
- Apply in staging/production: `pnpm db:deploy` (`prisma migrate deploy`) — run as a release step
  **before** new API instances start. Migrations must be backward compatible with the previous
  release (expand → migrate data → contract over two releases).
- Raw SQL that Prisma cannot express (exclusion/check constraints, partial indexes, sequences) lives
  in hand-written migrations: `timetable_exclusion_constraints`, `code_sequences`.
- Seed reference data (idempotent): `pnpm db:seed` — permissions, system roles, institute profile,
  first owner account from env. It never creates sample people or records.
- Never edit an applied migration; add a new one.
