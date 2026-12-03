# Application architecture

## Monorepo

| Path                    | Purpose                                                     |
| ----------------------- | ----------------------------------------------------------- |
| `apps/api`              | NestJS 11 REST API, Prisma 6, BullMQ workers                |
| `apps/web`              | Next.js 15 (App Router) for students, teachers, staff       |
| `apps/mobile`           | Expo / React Native app (Phase 9 — not yet created)         |
| `packages/shared-types` | Roles, permissions, enums, API response types               |
| `packages/validation`   | Zod request schemas shared by API, web and mobile           |
| `packages/api-client`   | Fetch client with in-memory access token + refresh handling |
| `infrastructure/`       | Dockerfiles, DB init, backup scripts                        |

## API request pipeline

1. `requestContextMiddleware` assigns `X-Request-Id`, binds request context (AsyncLocalStorage).
2. `ThrottlerGuard` (Redis storage) — global 300 req/min/IP, stricter on auth routes.
3. `AuthGuard` (global) — verifies JWT, resolves the session + roles + permissions (Redis cached,
   explicitly invalidated on change), enforces `@RequirePermissions` / `@AllowUserTypes`.
4. `ZodValidationPipe` validates bodies/queries with the shared schema.
5. Services apply record-level scope (`ScopeService`) — teachers see assigned batches, students
   their own records; others get **404** (not 403) so IDs cannot be probed.
6. Mutations write an `audit_logs` row in the same transaction.
7. `AllExceptionsFilter` maps errors (incl. Prisma/Postgres constraint errors) to a stable JSON
   error shape `{statusCode, error, message, details?, requestId}`.

## Web app

- Client-rendered dashboard behind an auth shell. Access token in memory; refresh token in an
  HttpOnly, `SameSite=Strict`, signed cookie scoped to `/api/v1/auth`.
- TanStack Query for data fetching with loading / empty / error states on every page.
- Navigation per role from `lib/nav.ts`; every endpoint behind it is authorised server-side.
- All times are displayed in the institute time zone (Asia/Kolkata).
