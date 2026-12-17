begin;

-- SEC-004: authenticated users and the app-api whoAmI path must be able to
-- read the caller's own profile. SEC-003 intentionally removed anonymous base
-- table access, but also revoked the authenticated grant needed for session
-- profile resolution after Supabase Auth succeeds.
grant select on public.profiles to authenticated;

commit;
