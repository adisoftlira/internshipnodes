begin;

alter table public.organizations
  add column if not exists industry text,
  add column if not exists logo_object_key text,
  add column if not exists logo_content_type text,
  add column if not exists cover_object_key text,
  add column if not exists cover_content_type text;

create table if not exists public.organization_media (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  kind text not null check (kind in ('logo', 'cover')),
  object_key text not null,
  content_type text not null check (content_type in ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 8388608),
  active boolean not null default true,
  created_at timestamptz not null default now(),
);

create unique index if not exists organization_media_one_active_idx on public.organization_media (organization_id, kind) where active = true;
create index if not exists organization_media_lookup_idx on public.organization_media (organization_id, kind, active);
alter table public.organization_media enable row level security;
drop policy if exists organization_media_public_select on public.organization_media;
create policy organization_media_public_select on public.organization_media for select to anon, authenticated using (
  active = true and exists (select 1 from public.organizations o where o.id = organization_id and o.status = 'verified')
);
drop policy if exists organization_media_owner_select on public.organization_media;
create policy organization_media_owner_select on public.organization_media for select to authenticated using (
  exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active' and p.role = 'hostSupervisor' and p.organization_id = organization_media.organization_id)
  or public.is_platform_admin()
);
drop policy if exists organization_media_owner_insert on public.organization_media;
create policy organization_media_owner_insert on public.organization_media for insert to authenticated with check (
  exists (select 1 from public.profiles p join public.organizations o on o.id = p.organization_id where p.id = auth.uid() and p.status = 'active' and p.role = 'hostSupervisor' and p.organization_id = organization_media.organization_id and o.status = 'verified')
  or public.is_platform_admin()
);
drop policy if exists organization_media_owner_update on public.organization_media;
create policy organization_media_owner_update on public.organization_media for update to authenticated using (
  exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active' and p.role = 'hostSupervisor' and p.organization_id = organization_media.organization_id)
  or public.is_platform_admin()
) with check (true);

drop policy if exists organization_member_update on public.organizations;
create policy organization_member_update on public.organizations for update to authenticated using (
  exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active' and p.role = 'hostSupervisor' and p.organization_id = organizations.id)
) with check (status = 'verified');

drop view if exists public.public_organizations;
create view public.public_organizations with (security_invoker = true) as
  select id, name, type, industry, town, region, address, website, description
  from public.organizations
  where status = 'verified';

drop view if exists public.public_internship_listings;
create view public.public_internship_listings with (security_invoker = true) as
  select l.id, l.organization_id, l.title, l.role, l.discipline, l.town, l.district, l.region,
         l.slots_available, l.support, l.stipend, l.duration_weeks,
         l.application_deadline, l.expected_start_date, l.expected_end_date,
         l.supervisor_name, l.description, l.requirements,
         l.application_instructions, l.featured, l.published_at,
         o.name as organization_name
  from public.internship_listings l
  join public.organizations o on o.id = l.organization_id
  where l.status = 'published' and o.status = 'verified';

grant select on public.organization_media to anon, authenticated;
grant select (id, name, type, industry, town, region, address, website, description) on public.organizations to anon, authenticated;
grant update (name, type, industry, town, region, address, website, description, official_phone, contact_email) on public.organizations to authenticated;

commit;
