#!/usr/bin/env bash
# Pseudonymised dump of a V2 database to Greenmask storage.
#
# Source database: PG* variables (PGHOST, PGPORT, PGDATABASE, PGUSER, PGPASSWORD, PGSSLMODE).
# Storage: GREENMASK_STORAGE_TYPE / GREENMASK_DUMP_DIR / GREENMASK_S3_*, see greenmask.yml.
# GREENMASK_RETAIN_RECENT: number of dumps kept (3 by default); older and failed dumps are deleted.
# Never run two dumps concurrently on the same storage.
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
config="${GREENMASK_CONFIG:-$here/greenmask.yml}"

: "${EGAPRO_ANONYMISATION_SALT:?EGAPRO_ANONYMISATION_SALT must be set (secret salt of masked emails)}"
: "${PGDATABASE:?PGDATABASE must name the database to pseudonymise}"
if [[ ! "$EGAPRO_ANONYMISATION_SALT" =~ ^[0-9a-fA-F]{32,}$ ]]; then
  echo "ERROR: EGAPRO_ANONYMISATION_SALT must hold at least 32 hexadecimal characters." >&2
  exit 1
fi

if [ "${GREENMASK_STORAGE_TYPE:-directory}" = directory ]; then
  mkdir -p "${GREENMASK_DUMP_DIR:-/tmp/greenmask}"
fi

echo "== Column coverage of $PGDATABASE"
"$here/bin/check-coverage.sh"

echo "== Greenmask configuration check"
greenmask --config "$config" validate

echo "== Pseudonymised dump"
greenmask --config "$config" dump --description "${GREENMASK_DUMP_DESCRIPTION:-egapro V2 pseudonymised}"

echo "== Retention"
# An interrupted dump has no metadata (status "unknown-or-failed"): --prune-unsafe removes it too,
# which is safe as long as a single dump runs at a time.
greenmask --config "$config" delete --prune-failed --prune-unsafe
greenmask --config "$config" delete --retain-recent "${GREENMASK_RETAIN_RECENT:-3}"
greenmask --config "$config" list-dumps
