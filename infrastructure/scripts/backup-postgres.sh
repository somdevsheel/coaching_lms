#!/usr/bin/env bash
# Encrypted logical backup of the PostgreSQL database.
# Usage: DATABASE_URL=... BACKUP_DIR=/backups BACKUP_GPG_RECIPIENT=ops@example ./backup-postgres.sh
# Restore: gpg -d <file>.dump.gpg | pg_restore --clean --if-exists -d "$DATABASE_URL"
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL is required}"
: "${BACKUP_DIR:?BACKUP_DIR is required}"
: "${BACKUP_GPG_RECIPIENT:?BACKUP_GPG_RECIPIENT is required (backups are always encrypted)}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="$BACKUP_DIR/cip-$STAMP.dump.gpg"
pg_dump --format=custom --no-owner --no-privileges "$DATABASE_URL" \
  | gpg --batch --yes --encrypt --recipient "$BACKUP_GPG_RECIPIENT" --output "$OUT"
sha256sum "$OUT" > "$OUT.sha256"
find "$BACKUP_DIR" -name 'cip-*.dump.gpg*' -mtime +"$RETENTION_DAYS" -delete
echo "Backup written: $OUT"
