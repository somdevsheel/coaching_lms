# Local development

Prerequisites: Node 20.11+ (22 LTS recommended), pnpm 9, Docker.

```bash
pnpm install
docker compose up -d                     # Postgres (pgvector) :5432, Redis :6379, Mailpit :8025
cp .env.example apps/api/.env            # then set JWT_ACCESS_SECRET / COOKIE_SECRET (openssl rand -base64 48)
echo "NEXT_PUBLIC_API_URL=http://localhost:4000" > apps/web/.env.local
pnpm --filter "./packages/*" build
pnpm db:deploy                            # apply migrations
INSTITUTE_NAME="My Institute" SEED_OWNER_EMAIL=you@example.com SEED_OWNER_PASSWORD='ChooseAStrong1' pnpm db:seed
pnpm dev                                  # API :4000 (Swagger at /api/docs), web :3000
```

Emails (verification, invites, resets) appear in Mailpit at http://localhost:8025 when
`MAIL_DRIVER=smtp` with `SMTP_HOST=localhost SMTP_PORT=1025`; with `MAIL_DRIVER=log` they are
printed in the API console.

Tests:

```bash
pnpm test                                       # unit tests (all packages)
pnpm --filter @cip/api test:e2e                 # API integration tests: needs TEST_DATABASE_URL (default cip_test) + Redis
pnpm --filter @cip/web test:e2e                 # browser tests: API + web running, seeded owner (E2E_OWNER_EMAIL/PASSWORD)
```
