#!/usr/bin/env bash
# Anonymisation coverage gate.
#
# Every column of the exported schemas (read from the live database through the PG* variables)
# must be classified in columns.tsv, and every column classified `masked` or `excluded` must be
# handled by greenmask.yml. Runs in CI after `pnpm --filter app db:migrate` on an empty database,
# and before every dump: a column added by a Drizzle migration without an anonymisation decision
# blocks both. Adapted from packages/greenmask/bin/check-coverage.sh of the V1 repository (#5159).
#
# Environment: PG* (connection), GREENMASK_CONFIG and GREENMASK_COLUMNS (overrides, for tests).
# Exit: 0 every column covered · 1 coverage gap
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
config="${GREENMASK_CONFIG:-$here/greenmask.yml}"
columns_file="${GREENMASK_COLUMNS:-$here/columns.tsv}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# Exported schemas: the dump.pg_dump_options.schema allowlist of greenmask.yml. Any other schema
# is never copied, so it needs no decision.
schemas="$(sed -n 's/^ *schema: *\[\(.*\)\].*/\1/p' "$config" | tr '"' "'")"
[ -n "$schemas" ] || { echo "ERROR: schema allowlist missing from $config" >&2; exit 1; }

# Columns of those schemas, minus tables owned by an extension (their content is the extension's).
psql -X -v ON_ERROR_STOP=1 -At -c "
  SELECT n.nspname || '.' || c.relname || '.' || a.attname
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
  WHERE c.relkind IN ('r', 'p')
    AND n.nspname IN ($schemas)
    AND NOT EXISTS (
      SELECT FROM pg_depend d
      WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e'
    )
  ORDER BY 1" > "$tmp/db"

grep -v '^#' "$columns_file" | awk -F '\t' 'NF' > "$tmp/classified"
cut -f1 "$tmp/classified" | sort > "$tmp/classified-columns"

# Columns a transformer of greenmask.yml rewrites: schema.table.column of each transformation block.
awk '
  /^    - schema: "/ { gsub(/.*schema: "|".*/, ""); schema = $0 }
  /^      name: "/   { gsub(/.*name: "|".*/, "");   table = $0 }
  /^ +column: "/     { gsub(/.*column: "|".*/, ""); print schema "." table "." $0 }
' "$config" | sort -u > "$tmp/transformed"
# Tables copied empty: exclude-table-data of greenmask.yml.
sed -n 's/^ *exclude-table-data: *"\(.*\)".*/\1/p' "$config" | tr ',' '\n' | tr -d ' ' > "$tmp/excluded"

errors=0
fail() { echo "ERROR: $*" >&2; errors=$((errors + 1)); }

invalid="$(awk -F '\t' '$2 !~ /^(masked|excluded|public|technical)$/ { print $1 " (" $2 ")" }' "$tmp/classified")"
[ -z "$invalid" ] || fail "unknown treatment in $(basename "$columns_file"): $invalid"

duplicates="$(uniq -d "$tmp/classified-columns")"
[ -z "$duplicates" ] || fail "columns classified more than once: $duplicates"

unclassified="$(comm -23 <(sort -u "$tmp/db") <(sort -u "$tmp/classified-columns"))"
if [ -n "$unclassified" ]; then
  fail "database columns missing from $(basename "$columns_file") (decide masked / excluded / public / technical):"
  sed 's/^/  - /' <<< "$unclassified" >&2
fi

while IFS=$'\t' read -r column treatment _; do
  table="${column%.*}"
  case "$treatment" in
    masked)
      grep -qxF "$column" "$tmp/transformed" || fail "$column is classified masked but no transformer of greenmask.yml rewrites it"
      ;;
    excluded)
      grep -qxF "$table" "$tmp/excluded" || fail "$column is classified excluded but $table is not in exclude-table-data"
      ;;
  esac
done < "$tmp/classified"

while read -r column; do
  grep -qxF "$column" "$tmp/classified-columns" || fail "$column is rewritten by greenmask.yml but missing from $(basename "$columns_file")"
done < "$tmp/transformed"

missing="$(comm -13 <(sort -u "$tmp/db") <(sort -u "$tmp/classified-columns"))"
if [ -n "$missing" ]; then
  echo "Warning: classified columns absent from database ${PGDATABASE:-}:" >&2
  sed 's/^/  - /' <<< "$missing" >&2
fi

if [ "$errors" -gt 0 ]; then
  echo "Anonymisation coverage incomplete ($errors error(s))." >&2
  exit 1
fi
echo "Anonymisation coverage: $(wc -l < "$tmp/db") columns classified."
