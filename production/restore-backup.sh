#!/bin/sh
set -eu
if [ "$#" -ne 1 ]; then echo "Uso: $0 /backups/archivo.dump" >&2; exit 64; fi
archive="$1"
export PGPASSWORD="$(cat "$POSTGRES_PASSWORD_FILE")"
test -f "$archive"
pg_restore --list "$archive" >/dev/null
pg_restore --exit-on-error --clean --if-exists --no-owner --no-acl --dbname="$PGDATABASE" "$archive"
