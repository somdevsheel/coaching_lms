# Coaching Institute Platform

Management system and LMS for **one** coaching institute: admissions, students, teachers, courses,
batches and timetables today; video lessons, live classes, exams, fees and an AI tutor are planned
(see [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md)).

> Status: phases 1–5 are implemented and tested. **Not production-ready yet**; see
> [docs/PRODUCTION_READINESS.md](docs/PRODUCTION_READINESS.md) and [docs/FEATURE_STATUS.md](docs/FEATURE_STATUS.md).

## Repository layout

```
apps/
  api/        NestJS 11 REST API (Prisma 6, PostgreSQL, Redis, BullMQ), Swagger at /api/docs
  web/        Next.js 15 web app for staff, teachers and students
packages/
  shared-types/  permissions, roles, enums, DTO types
  validation/    Zod schemas shared by API and web
  api-client/    fetch client with token refresh (web + future mobile app)
infrastructure/  Dockerfile, DB init, backup script
docs/            architecture, database, API, security, deployment, development
```

## Quick start

```bash
pnpm install
docker compose up -d
cp .env.example apps/api/.env      # set JWT_ACCESS_SECRET and COOKIE_SECRET
echo "NEXT_PUBLIC_API_URL=http://localhost:4000" > apps/web/.env.local
pnpm --filter "./packages/*" build
pnpm db:deploy
INSTITUTE_NAME="My Institute" SEED_OWNER_EMAIL=you@example.com SEED_OWNER_PASSWORD='ChooseAStrong1' pnpm db:seed
pnpm dev
```

Open http://localhost:3000 and sign in as the owner (you will be asked to change the password).
Full details: [docs/deployment/local-development.md](docs/deployment/local-development.md).

## Common commands

| Command                                              | Purpose                                        |
| ---------------------------------------------------- | ---------------------------------------------- |
| `pnpm dev`                                           | API and web in watch mode                      |
| `pnpm build`                                         | Build everything                               |
| `pnpm lint` / `pnpm typecheck` / `pnpm format:check` | Static checks                                  |
| `pnpm test`                                          | Unit tests                                     |
| `pnpm --filter @cip/api test:e2e`                    | API integration tests (needs Postgres + Redis) |
| `pnpm --filter @cip/web test:e2e`                    | Browser tests (needs running API + web)        |

## Roles

Backend-enforced; custom roles can be created from **Roles & permissions**.

| Role                                 | Can do (default)                                                                               |
| ------------------------------------ | ---------------------------------------------------------------------------------------------- |
| Institute Owner, Super Administrator | Everything, including roles and institute settings                                             |
| Institute Administrator              | Everything except managing roles and institute settings                                        |
| Academic Manager                     | Courses, subjects, batches, classrooms, sessions, timetable, teacher assignment; read students |
| Admission Staff                      | Admissions, create/update/import students, place students in batches                           |
| Accounts Staff                       | Read students; fee permissions reserved for Phase 10                                           |
| Examination Controller               | Read academics; exam permissions reserved for Phase 8                                          |
| Teacher / Assistant Teacher          | Own timetable and assigned batches only                                                        |
| Student                              | Own timetable and batches only                                                                 |
| Parent / Guardian                    | Reserved (parent portal not built)                                                             |
| Support Staff                        | Read-only students, teachers, courses, batches                                                 |

## Documentation

- Architecture: [docs/architecture](docs/architecture)
- Database: [docs/database](docs/database)
- API & auth: [docs/api](docs/api)
- Security & privacy: [docs/security](docs/security)
- Deployment & backups: [docs/deployment](docs/deployment)
- Development: [docs/development](docs/development), [CONTRIBUTING.md](CONTRIBUTING.md)
