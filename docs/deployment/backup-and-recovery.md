# Backup and recovery

- **Primary:** managed Postgres automated backups with point-in-time recovery (≥7 days).
- **Secondary:** nightly encrypted logical dump via `infrastructure/scripts/backup-postgres.sh`
  (pg_dump custom format → GPG public-key encryption → checksum; 30-day retention) to a separate
  storage account/bucket.
- Redis holds only caches, rate-limit counters and queue state; it is not a system of record.
- **Restore drill (quarterly):** restore the latest dump to a scratch instance, run
  `prisma migrate status`, start the API against it, and verify login and a student record.
  Record RPO/RTO achieved.
