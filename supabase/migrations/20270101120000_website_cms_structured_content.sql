-- Structured website content management.
-- Adds page sections, feature entries, announcements, navigation items and
-- content version history. Public reads go through security_invoker views that
-- expose published rows only; writes stay behind is_platform_admin().

begin;

-- ---------------------------------------------------------------------------
-- Page sections
-- ---------------------------------------------------------------------------
create table if not exists public.site_sections (
  id uuid primary key default gen_random_uuid(),
  page_key text not null check (page_key ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  section_key text not null check (section_key ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  label text not null check (length(label) between 2 and 160),
  heading text,
  body text,
  image_slot text,
  cta_label text,
  cta_href text,
  sort_order integer not null default 0 check (sort_order >= 0),
  status text not null default 'draft' check (status in ('draft','published','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  updated_by uuid references public.profiles(id) on delete set null,
  unique (page_key, section_key)
);

create index if not exists site_sections_page_order_idx on public.site_sections(page_key, sort_order);

alter table public.site_sections enable row level security;
revoke all on public.site_sections from anon, authenticated;

create policy site_sections_admin_all on public.site_sections
  for all to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy site_sections_public_read on public.site_sections
  for select to anon, authenticated using (status = 'published');

create or replace view public.public_site_sections with (security_invoker = true) as
  select id, page_key, section_key, label, heading, body, image_slot, cta_label, cta_href, sort_order, updated_at
  from public.site_sections
  where status = 'published';
grant select on public.public_site_sections to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Content version history (sections and pages)
-- ---------------------------------------------------------------------------
create table if not exists public.site_content_versions (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null check (entity_type in ('page','section','feature','announcement','navigation')),
  entity_id text not null,
  page_key text,
  version integer not null check (version > 0),
  snapshot jsonb not null,
  change_summary text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (entity_type, entity_id, version)
);

create index if not exists site_content_versions_entity_idx on public.site_content_versions(entity_type, entity_id, version desc);

alter table public.site_content_versions enable row level security;
revoke all on public.site_content_versions from anon, authenticated;
create policy site_content_versions_admin_read on public.site_content_versions
  for select to authenticated using (public.is_platform_admin());
create policy site_content_versions_admin_write on public.site_content_versions
  for insert to authenticated with check (public.is_platform_admin());

-- ---------------------------------------------------------------------------
-- Feature entries (public Features page)
-- ---------------------------------------------------------------------------
create table if not exists public.site_features (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 2 and 160),
  category text not null default 'general' check (length(category) between 2 and 80),
  description text not null check (length(description) between 2 and 2000),
  icon text,
  image_slot text,
  link_label text,
  link_href text,
  sort_order integer not null default 0 check (sort_order >= 0),
  status text not null default 'draft' check (status in ('draft','published','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  updated_by uuid references public.profiles(id) on delete set null
);

create index if not exists site_features_order_idx on public.site_features(sort_order, name);

alter table public.site_features enable row level security;
revoke all on public.site_features from anon, authenticated;
create policy site_features_admin_all on public.site_features
  for all to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy site_features_public_read on public.site_features
  for select to anon, authenticated using (status = 'published');

create or replace view public.public_site_features with (security_invoker = true) as
  select id, name, category, description, icon, image_slot, link_label, link_href, sort_order, updated_at
  from public.site_features
  where status = 'published';
grant select on public.public_site_features to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Announcements
-- ---------------------------------------------------------------------------
create table if not exists public.site_announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(title) between 2 and 200),
  body text not null check (length(body) between 2 and 4000),
  tone text not null default 'info' check (tone in ('info','success','warning')),
  link_label text,
  link_href text,
  starts_at timestamptz,
  ends_at timestamptz,
  status text not null default 'draft' check (status in ('draft','published','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  updated_by uuid references public.profiles(id) on delete set null
);

alter table public.site_announcements enable row level security;
revoke all on public.site_announcements from anon, authenticated;
create policy site_announcements_admin_all on public.site_announcements
  for all to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy site_announcements_public_read on public.site_announcements
  for select to anon, authenticated using (status = 'published');

create or replace view public.public_site_announcements with (security_invoker = true) as
  select id, title, body, tone, link_label, link_href, starts_at, ends_at, updated_at
  from public.site_announcements
  where status = 'published'
    and (starts_at is null or starts_at <= now())
    and (ends_at is null or ends_at >= now());
grant select on public.public_site_announcements to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Navigation and footer links
-- ---------------------------------------------------------------------------
create table if not exists public.site_navigation_items (
  id uuid primary key default gen_random_uuid(),
  area text not null check (area in ('header','footer')),
  group_label text,
  label text not null check (length(label) between 1 and 120),
  href text not null check (href ~ '^(/|https://)'),
  sort_order integer not null default 0 check (sort_order >= 0),
  status text not null default 'draft' check (status in ('draft','published','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  updated_by uuid references public.profiles(id) on delete set null
);

create index if not exists site_navigation_area_order_idx on public.site_navigation_items(area, sort_order);

alter table public.site_navigation_items enable row level security;
revoke all on public.site_navigation_items from anon, authenticated;
create policy site_navigation_admin_all on public.site_navigation_items
  for all to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());
create policy site_navigation_public_read on public.site_navigation_items
  for select to anon, authenticated using (status = 'published');

create or replace view public.public_site_navigation with (security_invoker = true) as
  select id, area, group_label, label, href, sort_order
  from public.site_navigation_items
  where status = 'published';
grant select on public.public_site_navigation to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Seed the existing public feature list so the Features page has real records
-- ---------------------------------------------------------------------------
insert into public.site_features (name, category, description, icon, sort_order, status)
select * from (values
  ('Placement discovery', 'Students', 'Search verified host organisations by region, field and support offered, and apply from one account.', 'search', 10, 'published'),
  ('Digital logbook', 'Students', 'Record weekly tasks, hours and learning outcomes. Supervisors review and sign each entry.', 'notebook', 20, 'published'),
  ('CV builder', 'Students', 'Build private CVs from your profile and tailor a version for each opportunity you apply to.', 'file-text', 30, 'published'),
  ('Application tracking', 'Students', 'Follow every application from submission through shortlisting to the final decision.', 'list-checks', 40, 'published'),
  ('Host organisation workspace', 'Organisations', 'Publish opportunities, review applications and supervise interns from a single dashboard.', 'building', 50, 'published'),
  ('Placement requests', 'Organisations', 'Submit a supervised opportunity for review before it appears in the public directory.', 'inbox', 60, 'published'),
  ('Institution coordination', 'Institutions', 'Follow student progress across placements, review logbook activity and export reports.', 'graduation-cap', 70, 'published'),
  ('Supervision and assessment', 'Institutions', 'Record university visits, assessments and final grades against each placement.', 'clipboard-check', 80, 'published')
) as seed(name, category, description, icon, sort_order, status)
where not exists (select 1 from public.site_features);

commit;
