begin;

-- Phase 1 extends the existing weekly logbook. Existing logbook_entries,
-- logbook_reviews, and logbook_attachments remain the compatibility layer.
alter table public.logbook_entries
  add column if not exists category text,
  add column if not exists objectives text,
  add column if not exists tools_used text,
  add column if not exists skills_acquired text;

alter table public.logbook_entries
  drop constraint if exists logbook_entries_category_length;
alter table public.logbook_entries
  add constraint logbook_entries_category_length check (category is null or length(btrim(category)) between 2 and 100);

create table if not exists public.logbook_configurations (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid references public.institutions(id) on delete cascade,
  organization_id uuid references public.organizations(id) on delete cascade,
  programme_key text,
  required_fields text[] not null default array['activity_date', 'title', 'work_description', 'hours_spent']::text[],
  activity_categories text[] not null default array['orientation', 'technical', 'administrative', 'community', 'other']::text[],
  target_hours numeric(7,2) not null default 160 check (target_hours between 0 and 10000),
  minimum_weekly_hours numeric(6,2) not null default 0 check (minimum_weekly_hours between 0 and 168),
  maximum_daily_hours numeric(5,2) not null default 24 check (maximum_daily_hours between 1 and 24),
  evidence_required boolean not null default false,
  approval_workflow text not null default 'hostSupervisor' check (approval_workflow in ('hostSupervisor', 'hostAndCoordinator')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (institution_id is not null or organization_id is not null or programme_key is not null)
);

create unique index if not exists logbook_configurations_scope_idx
  on public.logbook_configurations (coalesce(institution_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(organization_id, '00000000-0000-0000-0000-000000000000'::uuid), coalesce(programme_key, ''))
  where active = true;

create table if not exists public.logbook_daily_records (
  id uuid primary key default gen_random_uuid(),
  placement_id uuid not null references public.placements(id) on delete restrict,
  student_id uuid not null references public.profiles(id) on delete restrict,
  activity_date date not null,
  category text not null check (length(btrim(category)) between 2 and 100),
  title text not null check (length(btrim(title)) between 2 and 180),
  objective text,
  work_description text not null check (length(btrim(work_description)) between 2 and 10000),
  tools_used text,
  outcomes text,
  skills_acquired text,
  challenges text,
  lessons_learned text,
  hours_spent numeric(5,2) not null default 0 check (hours_spent between 0 and 24),
  status text not null default 'draft' check (status in ('draft', 'pending', 'returned', 'approved')),
  submitted_at timestamptz,
  reviewed_by uuid references public.profiles(id) on delete set null,
  review_note text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (placement_id, activity_date, title)
);

alter table public.logbook_attachments
  add column if not exists daily_record_id uuid references public.logbook_daily_records(id) on delete cascade;
alter table public.logbook_attachments
  alter column entry_id drop not null;
alter table public.logbook_attachments
  drop constraint if exists logbook_attachment_target_check;
alter table public.logbook_attachments
  add constraint logbook_attachment_target_check check ((entry_id is not null) or (daily_record_id is not null));

create table if not exists public.logbook_attendance (
  id uuid primary key default gen_random_uuid(),
  placement_id uuid not null references public.placements(id) on delete restrict,
  student_id uuid not null references public.profiles(id) on delete restrict,
  attendance_date date not null,
  status text not null default 'present' check (status in ('present', 'absent', 'leave', 'holiday')),
  check_in time,
  check_out time,
  break_minutes integer not null default 0 check (break_minutes between 0 and 480),
  hours_worked numeric(5,2) not null default 0 check (hours_worked between 0 and 24),
  absence_reason text,
  notes text,
  verified_by uuid references public.profiles(id) on delete set null,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (placement_id, attendance_date),
  check (status <> 'present' or (check_in is not null and check_out is not null and check_out > check_in)),
  check (status = 'present' or hours_worked = 0)
);

create table if not exists public.logbook_weekly_reports (
  id uuid primary key default gen_random_uuid(),
  placement_id uuid not null references public.placements(id) on delete restrict,
  student_id uuid not null references public.profiles(id) on delete restrict,
  week_start date not null,
  week_end date not null,
  activities text not null check (length(btrim(activities)) between 2 and 10000),
  achievements text,
  skills text,
  challenges text,
  reflections text not null check (length(btrim(reflections)) between 2 and 10000),
  total_hours numeric(7,2) not null default 0 check (total_hours between 0 and 168),
  upcoming_objectives text,
  status text not null default 'draft' check (status in ('draft', 'pending', 'returned', 'approved')),
  submitted_at timestamptz,
  reviewed_by uuid references public.profiles(id) on delete set null,
  review_note text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (placement_id, week_start),
  check (week_end >= week_start and week_end <= week_start + 6)
);

create index if not exists logbook_daily_records_placement_date_idx on public.logbook_daily_records (placement_id, activity_date desc);
create index if not exists logbook_daily_records_student_status_idx on public.logbook_daily_records (student_id, status, activity_date desc);
create index if not exists logbook_attendance_placement_date_idx on public.logbook_attendance (placement_id, attendance_date desc);
create index if not exists logbook_weekly_reports_placement_week_idx on public.logbook_weekly_reports (placement_id, week_start desc);
create index if not exists logbook_weekly_reports_student_status_idx on public.logbook_weekly_reports (student_id, status, week_start desc);

-- Keep updated_at behavior consistent with the existing application tables.
create trigger logbook_configurations_updated_at before update on public.logbook_configurations for each row execute function public.set_updated_at();
create trigger logbook_daily_records_updated_at before update on public.logbook_daily_records for each row execute function public.set_updated_at();
create trigger logbook_attendance_updated_at before update on public.logbook_attendance for each row execute function public.set_updated_at();
create trigger logbook_weekly_reports_updated_at before update on public.logbook_weekly_reports for each row execute function public.set_updated_at();

alter table public.logbook_configurations enable row level security;
alter table public.logbook_daily_records enable row level security;
alter table public.logbook_attendance enable row level security;
alter table public.logbook_weekly_reports enable row level security;

grant select on public.logbook_configurations, public.logbook_daily_records, public.logbook_attendance, public.logbook_weekly_reports to authenticated;

create policy logbook_configurations_related_select on public.logbook_configurations for select to authenticated using (
  public.is_platform_admin()
  or exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active' and (p.institution_id = logbook_configurations.institution_id or p.organization_id = logbook_configurations.organization_id))
);

create policy logbook_daily_records_related_select on public.logbook_daily_records for select to authenticated using (
  public.is_platform_admin()
  or (student_id = auth.uid() and public.is_active_user())
  or exists (select 1 from public.placements p join public.profiles h on h.id = auth.uid() where p.id = placement_id and p.supervisor_id = h.id and h.role = 'hostSupervisor' and h.status = 'active' and p.organization_id = h.organization_id)
  or exists (select 1 from public.placements p join public.profiles c on c.id = auth.uid() where p.id = placement_id and p.institution_id = c.institution_id and c.role = 'universityCoordinator' and c.status = 'active')
);

create policy logbook_attendance_related_select on public.logbook_attendance for select to authenticated using (
  public.is_platform_admin()
  or (student_id = auth.uid() and public.is_active_user())
  or exists (select 1 from public.placements p join public.profiles h on h.id = auth.uid() where p.id = placement_id and p.supervisor_id = h.id and h.role = 'hostSupervisor' and h.status = 'active' and p.organization_id = h.organization_id)
  or exists (select 1 from public.placements p join public.profiles c on c.id = auth.uid() where p.id = placement_id and p.institution_id = c.institution_id and c.role = 'universityCoordinator' and c.status = 'active')
);

create policy logbook_weekly_reports_related_select on public.logbook_weekly_reports for select to authenticated using (
  public.is_platform_admin()
  or (student_id = auth.uid() and public.is_active_user())
  or exists (select 1 from public.placements p join public.profiles h on h.id = auth.uid() where p.id = placement_id and p.supervisor_id = h.id and h.role = 'hostSupervisor' and h.status = 'active' and p.organization_id = h.organization_id)
  or exists (select 1 from public.placements p join public.profiles c on c.id = auth.uid() where p.id = placement_id and p.institution_id = c.institution_id and c.role = 'universityCoordinator' and c.status = 'active')
);

-- All writes remain behind the authenticated Edge Function contract. Do not expose
-- direct client mutation grants for attendance, daily records, weekly reports, or configuration.
revoke insert, update, delete on public.logbook_configurations, public.logbook_daily_records, public.logbook_attendance, public.logbook_weekly_reports from authenticated;

commit;
