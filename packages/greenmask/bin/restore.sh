#!/usr/bin/env bash
# Restore a pseudonymised dump outside production, then verify the resulting database.
#
# Usage: restore.sh [dump ID | latest]
#
# The PG* variables select the target database; its egapro tables (public, audit and drizzle
# schemas) are replaced. GREENMASK_RESTORE_TARGET must name an allowed target: local (the docker
# stack of a developer) or test (CI). Deployed environments are added with the production job.
# Until verification succeeds, any failure or interruption empties the restored tables.
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
config="${GREENMASK_CONFIG:-$here/greenmask.yml}"
dump_id="${1:-latest}"
restored_schemas="'public', 'audit', 'drizzle'"

: "${GREENMASK_RESTORE_TARGET:?GREENMASK_RESTORE_TARGET must name the target (local, test)}"
: "${PGDATABASE:?PGDATABASE must name the target database}"
case "$GREENMASK_RESTORE_TARGET" in
  local | test) ;;
  *)
    echo "Refused: target \"$GREENMASK_RESTORE_TARGET\" is not allowed (local, test)." >&2
    exit 1
    ;;
esac

purge() {
  echo "Emptying the restored tables." >&2
  if ! psql -X -q -v ON_ERROR_STOP=1 <<SQL
SELECT format('TRUNCATE %s CASCADE', string_agg(format('%I.%I', n.nspname, c.relname), ', '))
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE c.relkind IN ('r', 'p')
  AND n.nspname IN ($restored_schemas)
  AND NOT EXISTS (
    SELECT FROM pg_depend d
    WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e'
  )
HAVING count(*) > 0
\gexec
SQL
  then
    echo "ERROR: purge failed; the database may hold unverified data." >&2
    return 1
  fi
}

# Resolve latest once: a dump completed meanwhile must not change the selected one.
if [ "$dump_id" = latest ]; then
  dump_id="$(greenmask --config "$config" list-dumps \
    | awk -F '|' '$9 ~ /done/ { gsub(/ /, "", $2); print $2; exit }')"
  [ -n "$dump_id" ] || { echo "ERROR: no completed dump in storage." >&2; exit 1; }
fi

work="$(mktemp -d)"
toc="$work/toc"
needs_purge=false
child_pid=""

cleanup() {
  status=$?
  set +e
  trap - EXIT TERM INT
  rm -rf "$work"
  if [ "$needs_purge" = true ]; then
    purge || true
    [ "$status" -ne 0 ] || status=1
  fi
  exit "$status"
}

interrupt() {
  trap - TERM INT
  echo "ERROR: restore interrupted before verification." >&2
  if [ -n "$child_pid" ]; then
    kill -TERM "$child_pid" 2> /dev/null || true
    wait "$child_pid" 2> /dev/null || true
    child_pid=""
  fi
  exit 1
}

trap cleanup EXIT
trap interrupt TERM INT

# The public schema already exists on the target: dropping its TOC entry keeps --clean from
# trying to drop it.
greenmask --config "$config" show-dump "$dump_id" | grep -v ' SCHEMA - public ' > "$toc"

run_step() { # run_step <error message> <command...>
  local error="$1"
  shift
  "$@" &
  child_pid=$!
  if ! wait "$child_pid"; then
    child_pid=""
    echo "ERROR: $error" >&2
    exit 1
  fi
  child_pid=""
}

echo "== Restoring dump $dump_id on $GREENMASK_RESTORE_TARGET ($PGDATABASE)"
needs_purge=true
run_step "restore failed." greenmask --config "$config" restore "$dump_id" --use-list "$toc" \
  --clean --if-exists --no-owner --no-privileges --exit-on-error

echo "== Anonymisation check"
run_step "verification could not run." \
  psql -X -q -v ON_ERROR_STOP=1 -At -F ' : ' -f "$here/sql/verification.sql" > "$work/problems"
problems="$(cat "$work/problems")"
if [ -n "$problems" ]; then
  echo "ERROR: values not pseudonymised (count per column):" >&2
  sed 's/^/  - /' <<< "$problems" >&2
  exit 1
fi
needs_purge=false
echo "No unmasked email, phone or audit entry found."
