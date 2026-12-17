begin;

-- SEC-001: direct clients may update only the host profile fields exposed by
-- updateMyOrganizationProfile. The earlier Phase 2 table-level UPDATE grant
-- would otherwise authorize every organization column.
revoke update on table public.organizations from anon, authenticated;
grant update (
  name,
  type,
  industry,
  town,
  region,
  address,
  website,
  description,
  official_phone,
  contact_email
) on public.organizations to authenticated;

-- Host updates must remain scoped to an active host supervisor's own row.
-- Protected lifecycle fields are enforced independently by the trigger below.
drop policy if exists organization_member_update on public.organizations;
create policy organization_member_update on public.organizations
for update to authenticated
using (
  exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.status = 'active'
      and p.role = 'hostSupervisor'
      and p.organization_id = organizations.id
  )
)
with check (
  exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.status = 'active'
      and p.role = 'hostSupervisor'
      and p.organization_id = organizations.id
  )
);

-- Keep verification, ownership, registration, and media identity fields out
-- of all non-admin authenticated writes, including writes that arrive outside
-- the Edge Function. The service-role API and platform-admin operations retain
-- the trusted path for these fields.
create or replace function public.prevent_organization_protected_mutation()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
begin
  if auth.role() <> 'service_role' and not public.is_platform_admin() then
    if new.status is distinct from old.status
       or new.verification_note is distinct from old.verification_note
       or new.verified_at is distinct from old.verified_at
       or new.verified_by is distinct from old.verified_by
       or new.created_by is distinct from old.created_by
       or new.registration_number is distinct from old.registration_number
       or new.logo_object_key is distinct from old.logo_object_key
       or new.logo_content_type is distinct from old.logo_content_type
       or new.cover_object_key is distinct from old.cover_object_key
       or new.cover_content_type is distinct from old.cover_content_type then
      raise exception 'Organization verification and administrative fields are platform-admin controlled';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists organizations_profile_protected_mutation on public.organizations;
create trigger organizations_profile_protected_mutation
before update on public.organizations
for each row execute function public.prevent_organization_protected_mutation();

-- Release-time invariants: a broad table UPDATE must not be available to the
-- authenticated role, and the intended profile-column grant must be present.
do $$
declare
  column_name text;
begin
  if has_table_privilege('authenticated', 'public.organizations', 'UPDATE') then
    raise exception 'SEC-001 invariant failed: authenticated retains table-level UPDATE on public.organizations';
  end if;

  foreach column_name in array array[
    'name', 'type', 'industry', 'town', 'region', 'address', 'website',
    'description', 'official_phone', 'contact_email'
  ] loop
    if not has_column_privilege('authenticated', 'public.organizations', column_name, 'UPDATE') then
      raise exception 'SEC-001 invariant failed: authenticated is missing UPDATE on public.organizations.%', column_name;
    end if;
  end loop;

  foreach column_name in array array[
    'status', 'verification_note', 'verified_at', 'verified_by', 'created_by',
    'registration_number', 'logo_object_key', 'logo_content_type',
    'cover_object_key', 'cover_content_type'
  ] loop
    if has_column_privilege('authenticated', 'public.organizations', column_name, 'UPDATE') then
      raise exception 'SEC-001 invariant failed: authenticated retains protected UPDATE on public.organizations.%', column_name;
    end if;
  end loop;
end;
$$;

comment on function public.prevent_organization_protected_mutation() is
  'SEC-001: only service_role or an active platform administrator may mutate organization verification, ownership, registration, or media identity fields.';
comment on policy organization_member_update on public.organizations is
  'SEC-001: active host supervisors may update only their own organization row; protected fields are blocked by explicit grants and trigger enforcement.';

commit;
