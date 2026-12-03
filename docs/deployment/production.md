# Production deployment

Reference topology (any container platform — e.g. AWS ECS/Fargate, GCP Cloud Run, or a VM with Docker):

| Component | Recommendation                                                                                                                    |
| --------- | --------------------------------------------------------------------------------------------------------------------------------- |
| API       | ≥2 containers from `infrastructure/docker/api.Dockerfile`, `RUN_WORKERS=false`, behind an HTTPS load balancer, `TRUST_PROXY=true` |
| Workers   | Same image, `RUN_WORKERS=true`, not exposed publicly                                                                              |
| Web       | `next build && next start` container or a Node-capable host; set `NEXT_PUBLIC_API_URL` at build time                              |
| Database  | Managed PostgreSQL 16 with pgvector, automated snapshots + PITR, private network                                                  |
| Redis     | Managed Redis 7 (TLS), private network                                                                                            |
| Email     | Transactional SMTP provider (SES, Postmark, etc.) with SPF/DKIM/DMARC                                                             |
| Secrets   | Platform secret manager → env vars; rotate JWT/cookie secrets with a planned logout                                               |

Release steps: build images → `prisma migrate deploy` → roll API/worker/web → smoke test
`/api/v1/health/ready`. Same-site domains are required for the refresh cookie (e.g. `app.example.in`
and `api.example.in`).

**Before go-live**, complete the blockers in [../PRODUCTION_READINESS.md](../PRODUCTION_READINESS.md).
