begin;

alter table public.institutions
  add column if not exists industry text,
  add column if not exists official_phone text;

create table if not exists public.institution_media (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  kind text not null check (kind in ('logo', 'cover')),
  object_key text not null,
  content_type text not null check (content_type in ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 8388608),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists institution_media_one_active_idx on public.institution_media (institution_id, kind) where active = true;
create index if not exists institution_media_lookup_idx on public.institution_media (institution_id, kind, active);
alter table public.institution_media enable row level security;
drop policy if exists institution_media_public_select on public.institution_media;
create policy institution_media_public_select on public.institution_media for select to anon, authenticated using (active = true and exists (select 1 from public.institutions i where i.id = institution_media.institution_id and i.status = 'verified'));
drop policy if exists institution_media_manager_select on public.institution_media;
create policy institution_media_manager_select on public.institution_media for select to authenticated using (public.is_platform_admin() or exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active' and p.role in ('institutionAdmin','universityCoordinator') and p.institution_id = institution_media.institution_id));
drop policy if exists institution_media_manager_insert on public.institution_media;
create policy institution_media_manager_insert on public.institution_media for insert to authenticated with check (public.is_platform_admin() or exists (select 1 from public.profiles p join public.institutions i on i.id = p.institution_id where p.id = auth.uid() and p.status = 'active' and p.role in ('institutionAdmin','universityCoordinator') and p.institution_id = institution_media.institution_id and i.status = 'verified'));
drop policy if exists institution_media_manager_update on public.institution_media;
create policy institution_media_manager_update on public.institution_media for update to authenticated using (public.is_platform_admin() or exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active' and p.role in ('institutionAdmin','universityCoordinator') and p.institution_id = institution_media.institution_id)) with check (true);

create or replace function public.prevent_institution_profile_protected_mutation()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if not public.is_platform_admin() then
    if new.status is distinct from old.status or new.verification_note is distinct from old.verification_note or new.verified_at is distinct from old.verified_at or new.verified_by is distinct from old.verified_by or new.created_by is distinct from old.created_by then
      raise exception 'Institution verification and administrative fields are platform-admin controlled';
    end if;
    if exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'universityCoordinator' and p.institution_id = old.id) and (new.name is distinct from old.name or new.type is distinct from old.type or new.industry is distinct from old.industry or new.town is distinct from old.town or new.region is distinct from old.region or new.accreditation_details is distinct from old.accreditation_details) then
      raise exception 'University coordinators cannot edit protected institution identity fields';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists institutions_profile_protected_mutation on public.institutions;
create trigger institutions_profile_protected_mutation before update on public.institutions for each row execute function public.prevent_institution_profile_protected_mutation();

drop policy if exists institution_manager_update on public.institutions;
create policy institution_manager_update on public.institutions for update to authenticated using (public.is_platform_admin() or exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active' and p.role in ('institutionAdmin','universityCoordinator') and p.institution_id = institutions.id)) with check (status in ('pending','verified','rejected','archived'));
grant select on public.institution_media to anon, authenticated;
grant update (name, type, industry, town, region, address, website, description, contact_email, official_email, official_phone, accreditation_details) on public.institutions to authenticated;

drop view if exists public.public_institutions;
create view public.public_institutions with (security_invoker = true) as
  select id, name, type, industry, town, region, address, website, description
  from public.institutions where status = 'verified';

create or replace view public.public_internship_listings with (security_invoker = true) as
  select l.id, l.organization_id, l.title, l.role, l.discipline, l.town, l.district, l.region,
         l.slots_available, l.support, l.stipend, l.duration_weeks,
         l.application_deadline, l.expected_start_date, l.expected_end_date,
         l.supervisor_name, l.description, l.requirements,
         l.application_instructions, l.featured, l.published_at,
         o.name as organization_name, l.institution_id
  from public.internship_listings l
  join public.organizations o on o.id = l.organization_id
  where l.status = 'published' and o.status = 'verified';

grant select (id, name, type, industry, town, region, address, website, description) on public.institutions to anon, authenticated;
commit;
