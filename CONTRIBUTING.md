# Contributing

1. Branch from `main` (`feat/…`, `fix/…`).
2. Follow [docs/development/coding-standards.md](docs/development/coding-standards.md).
3. Add or update tests; never weaken existing tests to make a change pass.
4. Before pushing, run:
   ```bash
   pnpm format:check && pnpm lint && pnpm typecheck && pnpm test
   pnpm --filter @cip/api test:e2e
   ```
5. Schema changes: `pnpm --filter @cip/api prisma migrate dev --name <change>`; commit the generated
   migration. Never edit an applied migration.
6. Update `docs/FEATURE_STATUS.md` when a feature becomes tested, and add an ADR for significant
   design choices.
7. Never commit secrets or real personal data. CI runs gitleaks and `pnpm audit`.
