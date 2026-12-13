begin;

-- Phase 4: production safeguards and extensibility. This migration is additive,
-- keeps existing workflows intact, and leaves provider credentials outside SQL.

create table if not exists public.notification_preferences (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  in_app_enabled boolean not null default true,
  email_enabled boolean not null default true,
  event_preferences jsonb not null default '{}'::jsonb check (jsonb_typeof(event_preferences) = 'object'),
  quiet_hours_start time,
  quiet_hours_end time,
  updated_at timestamptz not null default now()
);

create table if not exists public.notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid references public.notifications(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  channel text not null check (channel in ('in_app', 'email')),
  status text not null default 'queued' check (status in ('queued', 'sent', 'delivered', 'failed', 'suppressed')),
  provider_message_id text,
  attempt_count integer not null default 0 check (attempt_count >= 0 and attempt_count <= 20),
  last_error text,
  queued_at timestamptz not null default now(),
  delivered_at timestamptz,
  updated_at timestamptz not null default now()
);

create unique index if not exists notification_deliveries_notification_channel_idx
  on public.notification_deliveries (notification_id, channel);
create index if not exists notification_deliveries_recipient_status_idx
  on public.notification_deliveries (recipient_id, status, queued_at desc);
create unique index if not exists notifications_recipient_dedupe_idx
  on public.notifications (recipient_id, dedupe_key)
  where dedupe_key is not null;

create table if not exists public.integration_endpoints (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid references public.institutions(id) on delete cascade,
  name text not null check (length(btrim(name)) between 2 and 160),
  endpoint_url text not null check (endpoint_url ~ '^https://[^[:space:]]+$'),
  event_types text[] not null default array[]::text[],
  secret_hash text not null,
  status text not null default 'active' check (status in ('active', 'paused', 'revoked')),
  last_delivery_at timestamptz,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists integration_endpoints_scope_idx
  on public.integration_endpoints (institution_id, status, created_at desc);

create table if not exists public.integration_deliveries (
  id uuid primary key default gen_random_uuid(),
  endpoint_id uuid not null references public.integration_endpoints(id) on delete cascade,
  event_type text not null check (length(btrim(event_type)) between 2 and 100),
  event_id uuid,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  status text not null default 'queued' check (status in ('queued', 'sent', 'delivered', 'failed')),
  attempt_count integer not null default 0 check (attempt_count >= 0 and attempt_count <= 20),
  response_status integer,
  last_error text,
  next_attempt_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists integration_delivery_dedupe_idx
  on public.integration_deliveries (endpoint_id, event_type, event_id)
  where event_id is not null;
create index if not exists integration_deliveries_retry_idx
  on public.integration_deliveries (status, next_attempt_at);

create table if not exists public.data_exchange_jobs (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid references public.institutions(id) on delete cascade,
  requested_by uuid not null references public.profiles(id) on delete restrict,
  direction text not null check (direction in ('import', 'export')),
  entity_type text not null check (entity_type in ('students', 'placements', 'internships', 'applications', 'logbook')),
  status text not null default 'queued' check (status in ('queued', 'running', 'completed', 'completed_with_errors', 'failed', 'cancelled')),
  source_name text,
  row_count integer not null default 0 check (row_count >= 0),
  success_count integer not null default 0 check (success_count >= 0),
  error_count integer not null default 0 check (error_count >= 0),
  validation_report jsonb not null default '{}'::jsonb check (jsonb_typeof(validation_report) = 'object'),
  artifact_key text,
  error_message text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists data_exchange_jobs_scope_idx
  on public.data_exchange_jobs (institution_id, requested_by, created_at desc);

create table if not exists public.api_rate_limit_events (
  id uuid primary key default gen_random_uuid(),
  subject_key text not null,
  action text not null,
  window_started_at timestamptz not null,
  request_count integer not null default 1 check (request_count > 0),
  last_request_at timestamptz not null default now()
);
create unique index if not exists api_rate_limit_window_idx
  on public.api_rate_limit_events (subject_key, action, window_started_at);
create index if not exists api_rate_limit_cleanup_idx
  on public.api_rate_limit_events (window_started_at);

create index if not exists placements_institution_status_dates_idx
  on public.placements (institution_id, status, start_date, end_date);
create index if not exists logbook_entries_placement_status_submitted_idx
  on public.logbook_entries (placement_id, status, submitted_at desc);
create index if not exists assessments_due_status_idx
  on public.assessments (due_date, status);

create or replace function public.prevent_approved_logbook_mutation() returns trigger language plpgsql as $$
begin
  if old.status = 'approved' and (to_jsonb(new) - 'updated_at' is distinct from to_jsonb(old) - 'updated_at') then
    raise exception 'Approved logbook records are immutable';
  end if;
  return new;
end;
$$;
drop trigger if exists logbook_daily_approved_guard on public.logbook_daily_records;
create trigger logbook_daily_approved_guard before update on public.logbook_daily_records for each row execute function public.prevent_approved_logbook_mutation();
drop trigger if exists logbook_weekly_approved_guard on public.logbook_weekly_reports;
create trigger logbook_weekly_approved_guard before update on public.logbook_weekly_reports for each row execute function public.prevent_approved_logbook_mutation();

create trigger notification_preferences_updated_at before update on public.notification_preferences for each row execute function public.set_updated_at();
create trigger notification_deliveries_updated_at before update on public.notification_deliveries for each row execute function public.set_updated_at();
create trigger integration_endpoints_updated_at before update on public.integration_endpoints for each row execute function public.set_updated_at();
create trigger integration_deliveries_updated_at before update on public.integration_deliveries for each row execute function public.set_updated_at();
create trigger data_exchange_jobs_updated_at before update on public.data_exchange_jobs for each row execute function public.set_updated_at();

alter table public.notification_preferences enable row level security;
alter table public.notification_deliveries enable row level security;
alter table public.integration_endpoints enable row level security;
alter table public.integration_deliveries enable row level security;
alter table public.data_exchange_jobs enable row level security;
alter table public.api_rate_limit_events enable row level security;

grant select, insert, update on public.notification_preferences to authenticated;
grant select on public.notification_deliveries, public.integration_endpoints, public.integration_deliveries, public.data_exchange_jobs to authenticated;
revoke insert, update, delete on public.notification_deliveries, public.integration_endpoints, public.integration_deliveries, public.data_exchange_jobs, public.api_rate_limit_events from authenticated;

create policy notification_preferences_owner_select on public.notification_preferences for select to authenticated using (profile_id = auth.uid() or public.is_platform_admin());
create policy notification_preferences_owner_insert on public.notification_preferences for insert to authenticated with check (profile_id = auth.uid());
create policy notification_preferences_owner_update on public.notification_preferences for update to authenticated using (profile_id = auth.uid()) with check (profile_id = auth.uid());
create policy notification_deliveries_owner_select on public.notification_deliveries for select to authenticated using (recipient_id = auth.uid() or public.is_platform_admin());
create policy integration_endpoints_manager_select on public.integration_endpoints for select to authenticated using (public.is_platform_admin() or exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active' and p.institution_id = integration_endpoints.institution_id and p.role in ('institutionAdmin','universityCoordinator')));
create policy integration_deliveries_manager_select on public.integration_deliveries for select to authenticated using (public.is_platform_admin() or exists (select 1 from public.integration_endpoints e join public.profiles p on p.institution_id = e.institution_id where e.id = endpoint_id and p.id = auth.uid() and p.status = 'active' and p.role in ('institutionAdmin','universityCoordinator')));
create policy data_exchange_jobs_owner_select on public.data_exchange_jobs for select to authenticated using (requested_by = auth.uid() or public.is_platform_admin() or exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active' and p.institution_id = data_exchange_jobs.institution_id and p.role in ('institutionAdmin','universityCoordinator')));

commit;
