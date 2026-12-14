#!/usr/bin/env bash
set -euo pipefail

: "${SUPABASE_PROJECT_REF:?SUPABASE_PROJECT_REF must be configured}"
: "${RESTORE_TEST_PROJECT_REF:?RESTORE_TEST_PROJECT_REF must be configured}"
: "${SUPABASE_DB_URL:?SUPABASE_DB_URL must be configured}"
: "${RESTORE_TEST_DB_URL:?RESTORE_TEST_DB_URL must be configured}"
: "${SUPABASE_ACCESS_TOKEN:?SUPABASE_ACCESS_TOKEN must be configured}"

# This script is intentionally separate from the production backup script. It
# may reset only the explicitly configured, non-production restore target.
[[ "$SUPABASE_PROJECT_REF" != "$RESTORE_TEST_PROJECT_REF" ]] || {
  echo "Refusing to reset: restore project ref matches production project ref" >&2
  exit 1
}

extract_host() {
  python3 - "$1" <<'PY'
import sys
from urllib.parse import urlparse
url = urlparse(sys.argv[1])
if url.scheme not in {"postgres", "postgresql"} or not url.hostname:
    raise SystemExit("invalid PostgreSQL URL")
print(url.hostname)
PY
}

production_host="$(extract_host "$SUPABASE_DB_URL")"
restore_host="$(extract_host "$RESTORE_TEST_DB_URL")"
[[ "$production_host" != "$restore_host" ]] || {
  echo "Refusing to reset: restore database host matches production database host" >&2
  exit 1
}

# Require both configured projects to exist and be active. This also prevents
# an accidental reset caused by a typo or an unauthorized project. The list
# endpoint is the supported Management API project-identity lookup.
projects_json="$(curl --fail --silent --show-error \
  --header "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  --header "Content-Type: application/json" \
  "https://api.supabase.com/v1/projects")"
jq -e \
  --arg production_ref "$SUPABASE_PROJECT_REF" \
  --arg restore_ref "$RESTORE_TEST_PROJECT_REF" \
  '(if type == "array" then . else (.projects // []) end) | [.[] | . as $project | (($project.ref // $project.id) as $ref | select(($ref == $production_ref or $ref == $restore_ref) and (($project.status // "") == "ACTIVE_HEALTHY")) | $ref)] | sort == ([$production_ref, $restore_ref] | sort)' \
  <<<"$projects_json" >/dev/null || {
  echo "Refusing to reset: configured production and restore projects were not both found as active Supabase projects" >&2
  exit 1
}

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

echo "restore_target_reset=passed production_project_ref=${SUPABASE_PROJECT_REF} restore_project_ref=${RESTORE_TEST_PROJECT_REF}"
