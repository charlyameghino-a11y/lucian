#!/bin/sh
set -eu
: "${PGHOST:=127.0.0.1}"
: "${PGPORT:=5432}"
: "${PGUSER:=lucian}"
: "${PGPASSWORD:=test-password}"
: "${SOURCE_DB:=lucian_restore_source}"
: "${RESTORE_DB:=lucian_restore_target}"
export PGHOST PGPORT PGUSER PGPASSWORD
archive="$(mktemp /tmp/lucian-restore-XXXXXX.dump)"
cleanup() {
  rm -f "$archive" "${archive}.sha256"
  dropdb --if-exists --force "$SOURCE_DB" >/dev/null 2>&1 || true
  dropdb --if-exists --force "$RESTORE_DB" >/dev/null 2>&1 || true
}
trap cleanup EXIT INT TERM

dropdb --if-exists --force "$SOURCE_DB" >/dev/null 2>&1 || true
dropdb --if-exists --force "$RESTORE_DB" >/dev/null 2>&1 || true
createdb "$SOURCE_DB"
psql --dbname="$SOURCE_DB" -v ON_ERROR_STOP=1 -f migrations/001_lucian.sql
psql --dbname="$SOURCE_DB" -v ON_ERROR_STOP=1 <<'SQL'
INSERT INTO lucian.companies(id, legal_name, trading_name, domain, segment, status, fit_score)
VALUES ('11111111-1111-4111-8111-111111111111', 'Restauracion SA', 'Marca restaurada', 'restore.example', 'interiorismo', 'qualified', 91);
INSERT INTO lucian.contacts(id, company_id, full_name, job_title, email, email_verification_status, status, decision_role)
VALUES ('22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111', 'Contacto Restaurado', 'Directora', 'restore@example.com', 'verified', 'verified', 'decision_maker');
INSERT INTO lucian.messages(id, contact_id, provider, provider_message_id, idempotency_key, from_address, reply_to, to_address, subject, body_text, status)
VALUES ('33333333-3333-4333-8333-333333333333', '22222222-2222-4222-8222-222222222222', 'resend', 'email_restore_1', 'restore-idempotency-1', 'ventas@example.com', 'ventas@example.com', 'restore@example.com', 'Prueba de restauracion', 'Contenido persistente', 'delivered');
INSERT INTO lucian.message_events(message_id, provider, provider_event_id, type, occurred_at, payload, signature_valid)
VALUES ('33333333-3333-4333-8333-333333333333', 'resend', 'evt_restore_1', 'delivered', now(), '{"restore":true}', true);
SQL

pg_dump --format=custom --compress=9 --no-owner --no-acl --dbname="$SOURCE_DB" --file="$archive"
pg_restore --list "$archive" >/dev/null
sha256sum "$archive" > "${archive}.sha256"
sha256sum --check "${archive}.sha256"

createdb "$RESTORE_DB"
pg_restore --exit-on-error --no-owner --no-acl --dbname="$RESTORE_DB" "$archive"

company_count="$(psql --dbname="$RESTORE_DB" -Atqc "select count(*) from lucian.companies where id='11111111-1111-4111-8111-111111111111' and fit_score=91")"
contact_count="$(psql --dbname="$RESTORE_DB" -Atqc "select count(*) from lucian.contacts where id='22222222-2222-4222-8222-222222222222' and status='verified'")"
message_count="$(psql --dbname="$RESTORE_DB" -Atqc "select count(*) from lucian.messages where id='33333333-3333-4333-8333-333333333333' and status='delivered'")"
event_count="$(psql --dbname="$RESTORE_DB" -Atqc "select count(*) from lucian.message_events where provider_event_id='evt_restore_1' and signature_valid=true")"
function_count="$(psql --dbname="$RESTORE_DB" -Atqc "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='lucian' and p.proname='claim_next_message'")"
[ "$company_count" = 1 ]
[ "$contact_count" = 1 ]
[ "$message_count" = 1 ]
[ "$event_count" = 1 ]
[ "$function_count" = 1 ]
echo "RESTORE_TEST_OK companies=$company_count contacts=$contact_count messages=$message_count events=$event_count functions=$function_count"
