-- Checks a restored database: no row must come out.
-- Each row names a column and how many of its values are not pseudonymised. The values
-- themselves are never printed.
--
-- 1. Scan of every text and JSONB column of the restored schemas (any string of a JSONB
--    document, whatever its path): no email outside the mask, no French phone number outside the
--    fictional range. Catches a contact typed in a free field, or a column added without a rule.
-- 2. Targeted checks: email columns only hold masks, phones are all in the fictional range,
--    uploaded file names are replaced, the audit log is empty.
--
-- Accepted emails: anonyme-<16 hex>@egapro.example. Accepted phones: 019900xxxx (Arcep fiction
-- range). Names cannot be detected automatically: their masking relies on greenmask.yml and on
-- test/run.sh. Adapted from packages/greenmask/sql/verification.sql of the V1 repository.

CREATE FUNCTION pg_temp.without_masks(v text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN strpos(v, 'anonyme-') > 0
    THEN regexp_replace(v,
      '(?<![A-Za-z0-9._%+-])anonyme-[0-9a-f]{16}@egapro\.example(?![A-Za-z0-9-]|\.[A-Za-z0-9-])', ' ', 'g')
    ELSE v END
$$;

CREATE FUNCTION pg_temp.without_fictional_phones(v text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN strpos(v, '019900') > 0
    THEN regexp_replace(v, '(?<![0-9])019900[0-9]{4}(?![0-9])', ' ', 'g')
    ELSE v END
$$;

-- UUIDs are skipped: a hexadecimal identifier made of digits and dashes can look like a phone.
CREATE FUNCTION pg_temp.personal_data(v text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT v !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' AND (
    pg_temp.without_masks(v) ~* '[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+'
    OR translate(pg_temp.without_fictional_phones(pg_temp.without_masks(v)), chr(160) || chr(8239) || '/', '  -') ~
      '(^|[^0-9])((\+33|0033)[ .-]?(\(0\))?|0)[1-9]([ .-]?[0-9]{2}){4}([^0-9]|$)'
  )
$$;

-- 1. Generic scan: one query per column, generated from the catalog.
SELECT string_agg(query, E'\nUNION ALL\n') || E'\nORDER BY 1'
FROM (
  SELECT CASE
    WHEN a.atttypid IN ('json'::regtype, 'jsonb'::regtype) THEN format(
      $q$SELECT %1$L AS source, count(*) FROM %2$I.%3$I AS t,
        jsonb_path_query(t.%4$I::jsonb, 'strict $.**') AS j
        WHERE jsonb_typeof(j) = 'string' AND pg_temp.personal_data(j #>> '{}') HAVING count(*) > 0$q$,
      n.nspname || '.' || c.relname || '.' || a.attname || ' (email or phone)',
      n.nspname, c.relname, a.attname)
    ELSE format(
      $q$SELECT %L AS source, count(*) FROM %I.%I
        WHERE pg_temp.personal_data(%I::text) HAVING count(*) > 0$q$,
      n.nspname || '.' || c.relname || '.' || a.attname || ' (email or phone)',
      n.nspname, c.relname, a.attname)
    END AS query
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
  JOIN pg_type ty ON ty.oid = a.atttypid
  WHERE c.relkind IN ('r', 'p')
    AND n.nspname IN ('public', 'audit')
    AND (ty.typcategory = 'S' OR a.atttypid IN ('json'::regtype, 'jsonb'::regtype))
    AND NOT EXISTS (
      SELECT FROM pg_depend d
      WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e'
    )
) AS columns_to_scan
\gexec

-- 2. Targeted checks.
WITH
emails (source, value) AS (
            SELECT 'app_user.email', email FROM public.app_user
  UNION ALL SELECT 'app_referent.value', value FROM public.app_referent WHERE type = 'email'
  UNION ALL SELECT 'app_referent.substitute_email', substitute_email FROM public.app_referent
  UNION ALL SELECT 'app_representation_declaration.legacy_declarant.email', legacy_declarant ->> 'email'
    FROM public.app_representation_declaration
),
phones (source, value) AS (
            SELECT 'app_user.phone', phone FROM public.app_user
  UNION ALL SELECT 'app_representation_declaration.legacy_declarant.phone', legacy_declarant ->> 'phone'
    FROM public.app_representation_declaration
),
problems (source, count) AS (
  SELECT source || ' (unmasked email)', count(*) FROM emails
  WHERE coalesce(value, '') <> '' AND value !~ '^anonyme-[0-9a-f]{16}@egapro\.example$'
  GROUP BY source
  UNION ALL
  SELECT source || ' (unmasked phone)', count(*) FROM phones
  WHERE coalesce(value, '') <> '' AND value !~ '^019900[0-9]{4}$'
  GROUP BY source
  UNION ALL
  SELECT 'app_file.file_name (original name kept)', count(*) FROM public.app_file
  WHERE file_name !~ '^fichier-anonymise(\.[A-Za-z0-9]{1,5})?$' HAVING count(*) > 0
  UNION ALL
  SELECT 'audit.action_log (not empty)', count(*) FROM audit.action_log HAVING count(*) > 0
)
SELECT source, count FROM problems ORDER BY source;
