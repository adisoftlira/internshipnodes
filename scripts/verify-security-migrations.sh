#!/usr/bin/env bash
# Verifies that the security-hardening migrations are recorded as applied in the
# production database. These versions were applied by the release workflow but
# were missing from the main schema verifier's expected_migrations list, so a
# deployment could succeed while the least-privilege grants and privacy
# projections were absent. This gate closes that gap.
set -euo pipefail

: "${SUPABASE_DB_URL:?SUPABASE_DB_URL must be configured for security migration verification}"
command -v psql >/dev/null 2>&1 || { echo "psql is required for security migration verification" >&2; exit 1; }

psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 <<'SQL'
create temporary table expected_security_migrations(version text primary key);
insert into expected_security_migrations(version) values
  ('20261217090000'),  -- SEC-001 organization update hardening
  ('20261217100000'),  -- SEC-002 least-privilege grants
  ('20261217110000'),  -- SEC-003 student directory privacy
  ('20261217120000'),  -- SEC-004 storage and media access
  ('20261217130000'),  -- SEC-005 public student directory view
  ('20261225120000');  -- SEC-005 public student directory view (final)

do $$
declare missing text;
begin
  select string_agg(version, ', ' order by version) into missing
  from expected_security_migrations e
  where not exists (
    select 1 from supabase_migrations.schema_migrations m where m.version = e.version
  );
  if missing is not null then
    raise exception 'Required security migration versions are missing: %', missing;
  end if;
end $$;

do $$
begin
  if has_table_privilege('anon', 'public.profiles', 'select') then
    raise exception 'anon can select public.profiles directly';
  end if;
  if not has_table_privilege('anon', 'public.public_student_profiles', 'select') then
    raise exception 'anon cannot select the public student directory projection';
  end if;
end $$;

select 'security migration verification passed' as status;
SQL
