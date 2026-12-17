begin;

-- Phase 3: reusable institution configuration, historical versions, analytics and reporting.
-- Configuration snapshots are append-only. Existing submissions and completed assessments
-- retain their original record values and are never rewritten by a later configuration.

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('student', 'hostSupervisor', 'universityCoordinator', 'institutionAdmin', 'platformAdmin'));
alter table public.placements add column if not exists programme_key text;
alter table public.audit_logs add column if not exists institution_id uuid references public.institutions(id) on delete set null;

create table if not exists public.institution_programmes (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  programme_key text not null check (length(btrim(programme_key)) between 2 and 120),
  name text not null check (length(btrim(name)) between 2 and 240),
  faculty text,
  department text,
  internship_period_label text,
  active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (institution_id, programme_key)
);

create table if not exists public.institution_configuration_versions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  programme_id uuid references public.institution_programmes(id) on delete restrict,
  programme_key text,
  version integer not null check (version > 0),
  status text not null default 'draft' check (status in ('draft', 'active', 'retired')),
  effective_from date,
  effective_to date,
  configuration jsonb not null check (jsonb_typeof(configuration) = 'object'),
  validation_summary jsonb not null default '{}'::jsonb check (jsonb_typeof(validation_summary) = 'object'),
  created_by uuid not null references public.profiles(id) on delete restrict,
  published_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  unique (institution_id, programme_key, version)
);

create unique index if not exists institution_configuration_active_scope_idx
  on public.institution_configuration_versions (institution_id, coalesce(programme_key, ''))
  where status = 'active';

create table if not exists public.logbook_template_versions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  programme_key text,
  version integer not null check (version > 0),
  name text not null check (length(btrim(name)) between 2 and 180),
  template jsonb not null check (jsonb_typeof(template) = 'object'),
  status text not null default 'draft' check (status in ('draft', 'active', 'retired')),
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  unique (institution_id, programme_key, version)
);

create table if not exists public.report_template_versions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  programme_key text,
  report_type text not null check (report_type in ('studentLogbook', 'weeklyProgress', 'monthlyProgress', 'supervisorEvaluation', 'universitySupervision', 'competency', 'finalAssessment', 'institutionSummary')),
  version integer not null check (version > 0),
  name text not null check (length(btrim(name)) between 2 and 180),
  template jsonb not null check (jsonb_typeof(template) = 'object'),
  branding jsonb not null default '{}'::jsonb check (jsonb_typeof(branding) = 'object'),
  status text not null default 'draft' check (status in ('draft', 'active', 'retired')),
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  unique (institution_id, programme_key, report_type, version)
);

create unique index if not exists report_template_active_scope_idx
  on public.report_template_versions (institution_id, coalesce(programme_key, ''), report_type)
  where status = 'active';

create table if not exists public.report_exports (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  programme_key text,
  report_type text not null check (report_type in ('studentLogbook', 'weeklyProgress', 'monthlyProgress', 'supervisorEvaluation', 'universitySupervision', 'competency', 'finalAssessment', 'institutionSummary')),
  format text not null check (format in ('csv', 'json', 'print')),
  filters jsonb not null default '{}'::jsonb check (jsonb_typeof(filters) = 'object'),
  template_version integer,
  row_count integer not null default 0 check (row_count >= 0),
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now()
);

create index if not exists institution_configuration_versions_scope_idx on public.institution_configuration_versions (institution_id, programme_key, status, version desc);
create index if not exists report_exports_scope_idx on public.report_exports (institution_id, created_at desc);
create index if not exists audit_logs_scope_created_idx on public.audit_logs (created_at desc, action);

create or replace function public.prevent_published_configuration_mutation() returns trigger language plpgsql as $$
begin
  if old.status = 'retired' then raise exception 'Retired configuration versions are immutable'; end if;
  if old.status = 'active' and (to_jsonb(new) - 'status' - 'effective_to' - 'published_at' is distinct from to_jsonb(old) - 'status' - 'effective_to' - 'published_at') then raise exception 'Published configuration versions are immutable'; end if;
  return new;
end;
$$;

create trigger institution_configuration_versions_immutable before update or delete on public.institution_configuration_versions for each row execute function public.prevent_published_configuration_mutation();
create trigger logbook_template_versions_immutable before update or delete on public.logbook_template_versions for each row execute function public.prevent_published_configuration_mutation();
create trigger report_template_versions_immutable before update or delete on public.report_template_versions for each row execute function public.prevent_published_configuration_mutation();

create trigger institution_programmes_updated_at before update on public.institution_programmes for each row execute function public.set_updated_at();

alter table public.institution_programmes enable row level security;
alter table public.institution_configuration_versions enable row level security;
alter table public.logbook_template_versions enable row level security;
alter table public.report_template_versions enable row level security;
alter table public.report_exports enable row level security;

grant select on public.institution_programmes, public.institution_configuration_versions, public.logbook_template_versions, public.report_template_versions, public.report_exports to authenticated;

create policy institution_programmes_scoped_select on public.institution_programmes for select to authenticated using (
  public.is_platform_admin() or exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active' and p.role in ('institutionAdmin', 'universityCoordinator') and p.institution_id = institution_programmes.institution_id)
);
create policy institution_configuration_versions_scoped_select on public.institution_configuration_versions for select to authenticated using (
  public.is_platform_admin() or exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active' and p.role in ('institutionAdmin', 'universityCoordinator') and p.institution_id = institution_configuration_versions.institution_id)
);
create policy logbook_template_versions_scoped_select on public.logbook_template_versions for select to authenticated using (
  public.is_platform_admin() or exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active' and p.role in ('institutionAdmin', 'universityCoordinator') and p.institution_id = logbook_template_versions.institution_id)
);
create policy report_template_versions_scoped_select on public.report_template_versions for select to authenticated using (
  public.is_platform_admin() or exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active' and p.role in ('institutionAdmin', 'universityCoordinator') and p.institution_id = report_template_versions.institution_id)
);
create policy report_exports_scoped_select on public.report_exports for select to authenticated using (
  public.is_platform_admin() or created_by = auth.uid() or exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active' and p.role in ('institutionAdmin', 'universityCoordinator') and p.institution_id = report_exports.institution_id)
);

revoke insert, update, delete on public.institution_programmes, public.institution_configuration_versions, public.logbook_template_versions, public.report_template_versions, public.report_exports from authenticated;

commit;
