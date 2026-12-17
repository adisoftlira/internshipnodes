begin;

-- The Edge Function performs approval with the service role after the actor
-- passes the platform-admin authorization check. The original institution
-- trigger recognised only an authenticated platform-admin session.
create or replace function public.prevent_institution_profile_protected_mutation()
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
       or new.created_by is distinct from old.created_by then
      raise exception 'Institution verification and administrative fields are platform-admin controlled';
    end if;
    if exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'universityCoordinator' and p.institution_id = old.id)
       and (new.name is distinct from old.name or new.type is distinct from old.type or new.industry is distinct from old.industry or new.town is distinct from old.town or new.region is distinct from old.region or new.accreditation_details is distinct from old.accreditation_details) then
      raise exception 'University coordinators cannot edit protected institution identity fields';
    end if;
  end if;
  return new;
end;
$$;

comment on function public.prevent_institution_profile_protected_mutation() is
  'Only service_role or an active platform administrator may mutate institution verification and administrative fields; coordinators remain restricted to permitted profile fields.';

commit;
