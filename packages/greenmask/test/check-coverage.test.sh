#!/usr/bin/env bash
# Proves bin/check-coverage.sh blocks a column without an anonymisation decision. Runs in CI on a
# migrated database (PG* variables), after the gate passed on the clean schema. Each case alters
# the database or a copy of the registry, and the database is put back as it was.
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
probe_column="greenmask_test_column"
trap 'psql -X -q -c "ALTER TABLE public.app_user DROP COLUMN IF EXISTS $probe_column" >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT

expect_failure() {
  local label="$1" expected="$2"
  shift 2
  if "$@" >"$tmp/out" 2>&1; then
    echo "FAIL: $label — the gate should have refused" >&2
    exit 1
  fi
  if ! grep -qF "$expected" "$tmp/out"; then
    echo "FAIL: $label — expected message missing: $expected" >&2
    cat "$tmp/out" >&2
    exit 1
  fi
  echo "ok: $label"
}

psql -X -q -v ON_ERROR_STOP=1 -c "ALTER TABLE public.app_user ADD COLUMN $probe_column varchar(10)"
expect_failure "column added without a decision" "public.app_user.$probe_column" \
  "$here/bin/check-coverage.sh"
psql -X -q -v ON_ERROR_STOP=1 -c "ALTER TABLE public.app_user DROP COLUMN $probe_column"

sed 's/^public\.app_user\.is_admin\ttechnical\t/public.app_user.is_admin\tmasked\t/' "$here/columns.tsv" > "$tmp/columns.tsv"
expect_failure "masked column without a transformer" "public.app_user.is_admin is classified masked" \
  env GREENMASK_COLUMNS="$tmp/columns.tsv" "$here/bin/check-coverage.sh"

grep -v '^public\.app_user\.email	' "$here/columns.tsv" > "$tmp/columns.tsv"
expect_failure "transformed column missing from the registry" "public.app_user.email" \
  env GREENMASK_COLUMNS="$tmp/columns.tsv" "$here/bin/check-coverage.sh"
