#!/usr/bin/env bash
# End-to-end test of the pseudonymised dump and restore, run in CI inside the Greenmask image.
#
# Expects a PostgreSQL test server (PGHOST, PGPORT, PGUSER superuser, PGPASSWORD) holding two
# databases already migrated with `pnpm --filter app db:migrate`: GREENMASK_TEST_SOURCE_DB, also
# filled by `pnpm --filter app db:seed-dev`, and GREENMASK_TEST_TARGET_DB. Loads test/fixtures.sql
# into the source, dumps it, restores it on the target and checks the result. The target is left
# restored from the good dump, so the caller can then run the migrations on it (scenario S3).
# Adapted from packages/greenmask/test/run.sh of the V1 repository (#5159).
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
source_db="${GREENMASK_TEST_SOURCE_DB:?GREENMASK_TEST_SOURCE_DB must name the migrated source database}"
target_db="${GREENMASK_TEST_TARGET_DB:?GREENMASK_TEST_TARGET_DB must name the migrated target database}"

export EGAPRO_ANONYMISATION_SALT="${EGAPRO_ANONYMISATION_SALT:-0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef}"
export GREENMASK_STORAGE_TYPE=directory
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
export GREENMASK_DUMP_DIR="$work/dumps"
mkdir "$GREENMASK_DUMP_DIR"

sql() { psql -X -q -v ON_ERROR_STOP=1 "$@"; }
query() { sql -At -d "$1" -c "$2"; }
restore_on_target() { PGDATABASE="$target_db" GREENMASK_RESTORE_TARGET=test "$here/bin/restore.sh" "$@"; }
restored_rows() { query "$target_db" "SELECT (SELECT count(*) FROM app_user) + (SELECT count(*) FROM app_company) + (SELECT count(*) FROM app_declaration)"; }

failures=0
check() { # check <description> <expected> <actual>
  if [ "$2" = "$3" ]; then
    echo "ok   $1"
  else
    echo "FAIL $1: expected \"$2\", got \"$3\"" >&2
    failures=$((failures + 1))
  fi
}

echo "== Fixtures"
sql -d "$source_db" -f "$here/test/fixtures.sql"
# A row only the target holds: the restore must replace it.
sql -d "$target_db" -c "INSERT INTO app_company (siren, name) VALUES ('000000000', 'LIGNE CIBLE')"

echo "== A short salt blocks the dump"
short_salt="$(EGAPRO_ANONYMISATION_SALT=too-short PGDATABASE="$source_db" "$here/bin/dump.sh" 2>&1 || true)"
check "dump.sh requires at least 32 hexadecimal characters" "1" \
  "$(grep -c '^ERROR: EGAPRO_ANONYMISATION_SALT must hold at least 32 hexadecimal characters.' <<< "$short_salt" || true)"

echo "== Dump of the source"
PGDATABASE="$source_db" "$here/bin/dump.sh"
good_dump="$(greenmask --config "$here/greenmask.yml" list-dumps | awk -F '|' '$9 ~ /done/ { gsub(/ /, "", $2); print $2; exit }')"
check "a completed dump is listed" "1" "$([ -n "$good_dump" ] && echo 1 || echo 0)"

echo "== Disallowed targets are refused"
for target in prod preprod Test; do
  refusal="$(PGDATABASE="$target_db" GREENMASK_RESTORE_TARGET="$target" "$here/bin/restore.sh" "$good_dump" 2>&1 || true)"
  check "restore.sh refuses target $target" "1" "$(grep -c '^Refused: ' <<< "$refusal" || true)"
done

echo "== Restore on the target"
restore_on_target "$good_dump"

echo "== Checks"
leaks="$(pg_dump --data-only --no-owner "$target_db" | grep -Eic 'sentinelle|0612 ?[0-9]{2}|06[ .]12[ .]34|203\.0\.113\.42' || true)"
check "S1: no sentinel value left in the restored database" "0" "$leaks"
check "the row only the target held is replaced" "0" "$(query "$target_db" "SELECT count(*) FROM app_company WHERE siren = '000000000'")"

for table in app_user app_company app_user_company app_declaration app_file app_referent app_representation_declaration; do
  check "$table: every row is copied" \
    "$(query "$source_db" "SELECT count(*) FROM $table")" \
    "$(query "$target_db" "SELECT count(*) FROM $table")"
done
check "audit.action_log is copied empty" "0" "$(query "$target_db" "SELECT count(*) FROM audit.action_log")"
check "drizzle migration journal is copied" \
  "$(query "$source_db" "SELECT count(*) FROM drizzle.__drizzle_migrations")" \
  "$(query "$target_db" "SELECT count(*) FROM drizzle.__drizzle_migrations")"

check "S5: public data kept (SIREN, company name, address)" \
  "552100554|PUBLIQUE SA|1 RUE DE LA PAIX 75002 PARIS" \
  "$(query "$target_db" "SELECT siren, name, address FROM app_company WHERE siren = '552100554'")"
check "S5: aggregate values of the draft kept" "40" \
  "$(query "$target_db" "SELECT draft ->> 'executiveWomenPercent' FROM app_representation_declaration WHERE siren = '552100554'")"
check "referent URL kept" "https://paca.dreets.gouv.fr/egalite-pro" \
  "$(query "$target_db" "SELECT value FROM app_referent WHERE type = 'url'")"

alice="$(query "$target_db" "SELECT email FROM app_user WHERE id = '0b6b3f2e-1111-4c3a-9d55-000000000001'")"
check "masked email has the expected shape" "1" \
  "$(query "$target_db" "SELECT count(*) WHERE '$alice' ~ '^anonyme-[0-9a-f]{16}@egapro\.example$'")"
check "the mask only depends on the email and the salt" \
  "anonyme-$(printf '%s:%s' "$EGAPRO_ANONYMISATION_SALT" 'alice.sentinelle@entreprise-sentinelle.fr' | sha256sum | cut -c1-16)@egapro.example" \
  "$alice"
check "S2: same mask in app_referent.value, whatever the case" "$alice" \
  "$(query "$target_db" "SELECT value FROM app_referent WHERE type = 'email'")"
check "S2: same mask in legacy_declarant" "$alice" \
  "$(query "$target_db" "SELECT legacy_declarant ->> 'email' FROM app_representation_declaration WHERE siren = '552100554'")"
check "S2: user ↔ company ↔ declaration links kept" "1" \
  "$(query "$target_db" "SELECT count(*) FROM app_user u JOIN app_user_company uc ON uc.user_id = u.id JOIN app_declaration d ON d.siren = uc.siren AND d.declarant_id = u.id WHERE u.email = '$alice'")"

check "missing names stay empty: nothing is invented" "||" \
  "$(query "$target_db" "SELECT coalesce(first_name, ''), coalesce(last_name, ''), coalesce(phone, '') FROM app_user WHERE id = '0b6b3f2e-1111-4c3a-9d55-000000000002'")"
check "phones in the Arcep fiction range" "019900|019900" \
  "$(query "$target_db" "SELECT left(u.phone, 6), left(r.legacy_declarant ->> 'phone', 6) FROM app_user u, app_representation_declaration r WHERE u.id = '0b6b3f2e-1111-4c3a-9d55-000000000001' AND r.siren = '552100554'")"
check "unpublished free texts replaced" "[texte anonymisé]|[texte anonymisé]" \
  "$(query "$target_db" "SELECT publish_modalities, draft ->> 'publishModalities' FROM app_representation_declaration WHERE siren = '552100554'")"
check "contacts typed in the publication URL replaced, rest of the text kept" \
  "https://publique.example.org/index Contact : anonyme-0000000000000000@egapro.example ou 0199000000|anonyme-0000000000000000@egapro.example" \
  "$(query "$target_db" "SELECT publish_url, draft ->> 'publishUrl' FROM app_representation_declaration WHERE siren = '552100554'")"
check "uploaded file name replaced, extension and folder kept" \
  "fichier-anonymise.pdf|552100554/2026/fichier-anonymise" \
  "$(query "$target_db" "SELECT file_name, file_path FROM app_file WHERE id = '0b6b3f2e-3333-4c3a-9d55-000000000001'")"

echo "== Verification catches an email or a phone typed in a free field"
sql -d "$target_db" <<'SQL'
UPDATE app_company SET address = 'Contact : rh@entreprise.fr' WHERE siren = '552100554';
UPDATE app_representation_declaration SET draft = draft || ('{"note": "rappeler le 06' || chr(160) || '12 34 56 78"}')::jsonb WHERE siren = '552100554';
UPDATE app_job_category SET name = 'Cadres 0033 6 12 34 56 78' WHERE id = (SELECT id FROM app_job_category LIMIT 1);
SQL
verification_output="$(PGDATABASE="$target_db" psql -X -q -v ON_ERROR_STOP=1 -At -F ' : ' -f "$here/sql/verification.sql")"
detected="$(cut -d ' ' -f1 <<< "$verification_output" | sort | tr '\n' ' ')"
expected_detected="public.app_company.address public.app_representation_declaration.draft "
if [ "$(query "$target_db" "SELECT count(*) FROM app_job_category")" -gt 0 ]; then
  expected_detected="public.app_company.address public.app_job_category.name public.app_representation_declaration.draft "
fi
check "detected: email in a column, phone with a non-breaking space in JSONB, 0033 prefix" "$expected_detected" "$detected"

echo "== A verification error empties the target"
mkdir -p "$work/test-bin"
real_psql="$(command -v psql)"
cat > "$work/test-bin/psql" <<'SH'
#!/bin/sh
case " $* " in
  *verification.sql*) exit 3 ;;
esac
exec "$REAL_PSQL" "$@"
SH
chmod +x "$work/test-bin/psql"
verification_error_log="$work/verification-error.log"
if REAL_PSQL="$real_psql" PATH="$work/test-bin:$PATH" restore_on_target "$good_dump" > "$verification_error_log" 2>&1; then
  status=success
else
  status=failure
fi
check "restore.sh fails when the verification cannot run" "failure" "$status"
check "the verification error is explicit" "1" "$(grep -c '^ERROR: verification could not run.' "$verification_error_log" || true)"
check "tables are emptied after a verification error" "0" "$(restored_rows)"

echo "== A dump without transformations is caught and the target emptied"
unsafe_config="$work/no-transformation.yml"
sed '/^  transformation:/,$d' "$here/greenmask.yml" > "$unsafe_config"
echo "  transformation: []" >> "$unsafe_config"
PGDATABASE="$source_db" greenmask --config "$unsafe_config" dump > /dev/null 2>&1
unsafe_dump="$(greenmask --config "$unsafe_config" list-dumps | awk -F '|' '$9 ~ /done/ { gsub(/ /, "", $2); print $2; exit }')"
unsafe_log="$work/unsafe-restore.log"
if GREENMASK_CONFIG="$unsafe_config" restore_on_target "$unsafe_dump" > "$unsafe_log" 2>&1; then
  status=success
else
  status=failure
fi
check "restore.sh fails on a dump that is not pseudonymised" "failure" "$status"
check "the failure is explicit" "1" "$(grep -c '^ERROR: values not pseudonymised' "$unsafe_log" || true)"
check "tables are emptied after the failure" "0" "$(restored_rows)"

echo "== Target left restored from the good dump"
restore_on_target "$good_dump"

if [ "$failures" -gt 0 ]; then
  echo "$failures check(s) failed." >&2
  exit 1
fi
echo "All checks pass."
