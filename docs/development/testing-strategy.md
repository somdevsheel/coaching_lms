# Testing strategy

| Layer           | Tool                                   | Scope                                                                                             | Location                            |
| --------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------- | ----------------------------------- |
| Shared schemas  | Vitest                                 | phone normalisation, password rules, schedule rules                                               | `packages/validation/src/*.test.ts` |
| API unit        | Jest                                   | timezone expansion, CSV parsing                                                                   | `apps/api/src/**/*.spec.ts`         |
| API integration | Jest + Supertest + real Postgres/Redis | auth flows, RBAC/IDOR, admissions, batches, timetable conflicts incl. concurrent race, CSV import | `apps/api/test/*.e2e-spec.ts`       |
| Web unit        | Vitest + Testing Library               | role-based navigation, accessible components                                                      | `apps/web/tests`                    |
| Browser E2E     | Playwright (system Chrome)             | sign-in, course → batch → admission → roster, sign-out                                            | `apps/web/e2e`                      |
| Mobile          | Jest + Maestro                         | Phase 9                                                                                           | —                                   |
| Load            | k6                                     | Phase 12                                                                                          | —                                   |

Integration tests use a dedicated database whose URL must contain `test`; they apply migrations
with `migrate deploy` and create uniquely named records so they can be re-run safely.
