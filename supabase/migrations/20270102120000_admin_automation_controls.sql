-- Admin automation controls: persisted pause/resume state and rate limits for
-- the event-triggered email automations surfaced in the admin panel.
create table if not exists public.automation_settings (
  event_key text primary key,
  status text not null default 'active' check (status in ('active', 'paused')),
  max_runs_per_hour integer not null default 0 check (max_runs_per_hour >= 0),
  dedupe_window_hours integer not null default 0 check (dedupe_window_hours >= 0),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.automation_settings enable row level security;

drop policy if exists automation_settings_admin_read on public.automation_settings;
create policy automation_settings_admin_read on public.automation_settings
  for select to authenticated
  using (public.is_platform_admin());

drop policy if exists automation_settings_admin_write on public.automation_settings;
create policy automation_settings_admin_write on public.automation_settings
  for all to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

grant select, insert, update, delete on public.automation_settings to authenticated;
grant all on public.automation_settings to service_role;
