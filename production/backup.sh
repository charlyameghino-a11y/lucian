#!/bin/sh
set -eu
export PGPASSWORD="$(cat "$POSTGRES_PASSWORD_FILE")"
mkdir -p /backups
while true; do
  stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  target="/backups/${PGDATABASE}-${stamp}.dump"
  tmp="${target}.partial"
  pg_dump --format=custom --compress=9 --no-owner --no-acl --file="$tmp"
  pg_restore --list "$tmp" >/dev/null
  mv "$tmp" "$target"
  sha256sum "$target" > "${target}.sha256"
  find /backups -type f \( -name '*.dump' -o -name '*.dump.sha256' \) -mtime "+${BACKUP_RETENTION_DAYS:-14}" -delete
  sleep "${BACKUP_INTERVAL_SECONDS:-86400}"
done
