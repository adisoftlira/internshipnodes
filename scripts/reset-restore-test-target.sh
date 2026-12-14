#!/usr/bin/env bash
set -euo pipefail

: "${SUPABASE_PROJECT_REF:?SUPABASE_PROJECT_REF must be configured}"
: "${RESTORE_TEST_PROJECT_REF:?RESTORE_TEST_PROJECT_REF must be configured}"
: "${SUPABASE_DB_URL:?SUPABASE_DB_URL must be configured}"
: "${RESTORE_TEST_DB_URL:?RESTORE_TEST_DB_URL must be configured}"

# The restore project is provisioned and managed separately. This script never
# creates, pauses, resumes, or deletes a Supabase project; it resets database
# contents only after both URLs are bound to distinct, configured project refs.
for command in python3 psql; do
  command -v "$command" >/dev/null 2>&1 || { echo "$command is required" >&2; exit 1; }
done
export PGCONNECT_TIMEOUT="${PGCONNECT_TIMEOUT:-30}"
python3 scripts/supabase_target_validation.py

# Confirm that both configured databases are reachable before any destructive
# statement. Do not print either connection string or credential.
if ! psql "$SUPABASE_DB_URL" --no-psqlrc --tuples-only --no-align --set ON_ERROR_STOP=1 \
  --command 'SELECT 1;' >/dev/null; then
  echo "Production database connection preflight failed; verify SUPABASE_DB_URL credentials, URI encoding, and project state" >&2
  exit 1
fi
if ! psql "$RESTORE_TEST_DB_URL" --no-psqlrc --tuples-only --no-align --set ON_ERROR_STOP=1 \
  --command 'SELECT 1;' >/dev/null; then
  echo "Restore-test database connection preflight failed; verify RESTORE_TEST_DB_URL credentials, URI encoding, and the persistent test project state" >&2
  exit 1
fi

# Reset application objects and restore-test provider data only. The production
# URL is never used by the destructive statement below, and provider schemas
# themselves are preserved so Supabase can continue managing them.
# Keep this cleanup aligned with the backup dump's excluded provider tables.
# Read stdin with -f so psql applies --single-transaction to the whole reset.
psql "$RESTORE_TEST_DB_URL" --no-psqlrc --set ON_ERROR_STOP=1 \
  --single-transaction --file=- <<'SQL'
DROP SCHEMA public CASCADE;
CREATE SCHEMA public;
GRANT USAGE ON SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT ALL ON SCHEMA public TO postgres;

DO $$
DECLARE
  relation record;
BEGIN
  FOR relation IN
    SELECT schemaname, tablename
    FROM pg_catalog.pg_tables
    WHERE schemaname IN ('auth', 'storage')
      AND tablename NOT LIKE '%migration%'
      AND NOT (schemaname = 'storage' AND tablename IN ('buckets_vectors', 'vector_indexes'))
  LOOP
    EXECUTE format('TRUNCATE TABLE %I.%I CASCADE', relation.schemaname, relation.tablename);
  END LOOP;
END;
$$;
SQL

remaining_state="$(psql "$RESTORE_TEST_DB_URL" --no-psqlrc --tuples-only --no-align --set ON_ERROR_STOP=1 \
  --command "SELECT (to_regclass('public.profiles') IS NOT NULL) OR EXISTS (SELECT 1 FROM auth.users LIMIT 1);")"
[[ "$remaining_state" == "f" ]] || {
  echo "Restore target reset did not remove application or Auth state" >&2
  exit 1
}

echo "restore_target_reset=passed production_ref_match=true restore_ref_match=true separate_projects=true"
