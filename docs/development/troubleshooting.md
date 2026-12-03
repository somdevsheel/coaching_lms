# Troubleshooting

| Symptom                                            | Fix                                                                                                            |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| API exits with "Invalid environment configuration" | Read the listed variables; copy `.env.example` and fill secrets (≥32 chars).                                   |
| Web stuck on the login page after signing in       | API and web must be same-site and `WEB_ORIGINS` must include the web origin; check the `cip_rt` cookie is set. |
| `403 Origin not allowed` on refresh                | Add the web origin to `WEB_ORIGINS`.                                                                           |
| `409 Schedule conflict`                            | The response `details.conflicts` lists the clashing sessions.                                                  |
| Prisma `P1001`                                     | Database not reachable: `docker compose ps`, check `DATABASE_URL`.                                             |
| BullMQ warning about Redis < 6.2                   | Use Redis 7 (docker-compose provides it).                                                                      |
| Emails not arriving locally                        | Use Mailpit (`SMTP_HOST=localhost`, `SMTP_PORT=1025`) or `MAIL_DRIVER=log`.                                    |
