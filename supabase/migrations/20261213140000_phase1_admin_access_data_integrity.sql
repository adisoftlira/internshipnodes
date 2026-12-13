begin;

-- Phase 1 admin access and data integrity. This migration is additive and keeps
-- all historical migrations unchanged.

-- The Phase 1 RPCs record institution scope in audit logs. Declare this
-- prerequisite here because the later configuration migration also uses
-- IF NOT EXISTS when it reconciles the same column.
alter table public.audit_logs
  add column if not exists institution_id uuid references public.institutions(id) on delete set null;

create or replace function public.enforce_institution_admin_affiliation()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.role = 'institutionAdmin' and new.status = 'active' then
    if new.institution_id is null then
      raise exception 'Active institution administrators require an institution';
    end if;
    if not exists (
      select 1 from public.institutions i
      where i.id = new.institution_id and i.status = 'verified'
    ) then
      raise exception 'Active institution administrators require a verified institution';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_institution_admin_affiliation_guard on public.profiles;
create trigger profiles_institution_admin_affiliation_guard
before insert or update of role, status, institution_id on public.profiles
for each row execute function public.enforce_institution_admin_affiliation();

create or replace function public.prevent_institution_admin_affiliation_break()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.status is distinct from old.status and new.status <> 'verified' then
    if exists (
      select 1 from public.profiles p
      where p.institution_id = new.id
        and p.role = 'institutionAdmin'
        and p.status = 'active'
    ) then
      raise exception 'An institution with active institution administrators cannot leave verified status';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists institutions_institution_admin_status_guard on public.institutions;
create trigger institutions_institution_admin_status_guard
before update of status on public.institutions
for each row execute function public.prevent_institution_admin_affiliation_break();

alter table public.placements
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by uuid references public.profiles(id) on delete set null,
  add column if not exists cancellation_reason text,
  add column if not exists completed_by uuid references public.profiles(id) on delete set null,
  add column if not exists archived_by uuid references public.profiles(id) on delete set null,
  add column if not exists archive_reason text,
  add column if not exists supervisor_assigned_at timestamptz;

create table if not exists public.placement_history (
  id uuid primary key default gen_random_uuid(),
  placement_id uuid not null references public.placements(id) on delete restrict,
  event_type text not null check (event_type in ('status_changed', 'cancelled', 'archived', 'supervisor_changed', 'supervisor_cleared')),
  from_status text,
  to_status text,
  old_supervisor_id uuid references public.profiles(id) on delete set null,
  new_supervisor_id uuid references public.profiles(id) on delete set null,
  reason text,
  actor_id uuid not null references public.profiles(id) on delete restrict,
  occurred_at timestamptz not null default now(),
  before_data jsonb not null default '{}'::jsonb check (jsonb_typeof(before_data) = 'object'),
  after_data jsonb not null default '{}'::jsonb check (jsonb_typeof(after_data) = 'object'),
  request_id text
);

create or replace function public.prevent_placement_history_mutation()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  raise exception 'Placement history is append-only' using errcode = '42501';
end;
$$;

drop trigger if exists placement_history_append_only_guard on public.placement_history;
create trigger placement_history_append_only_guard
before update or delete on public.placement_history
for each row execute function public.prevent_placement_history_mutation();

create index if not exists placement_history_placement_occurred_idx
  on public.placement_history (placement_id, occurred_at desc, id desc);
create index if not exists placement_history_actor_occurred_idx
  on public.placement_history (actor_id, occurred_at desc);
create index if not exists profiles_institution_role_status_created_idx
  on public.profiles (institution_id, role, status, created_at desc, id desc);
create index if not exists placements_created_id_idx
  on public.placements (created_at desc, id desc);
create index if not exists placements_status_created_id_idx
  on public.placements (status, created_at desc, id desc);
create index if not exists audit_logs_created_id_idx
  on public.audit_logs (created_at desc, id desc);

create or replace function public.admin_change_placement_status(
  p_actor uuid,
  p_placement_id uuid,
  p_to_status text,
  p_reason text default null,
  p_request_id text default null
)
returns public.placements
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_old public.placements%rowtype;
  v_new public.placements%rowtype;
  v_now timestamptz := now();
  v_reason text := nullif(btrim(p_reason), '');
  v_event text;
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = p_actor and p.status = 'active' and p.role = 'platformAdmin'
  ) then
    raise exception 'Administrator access is required' using errcode = '42501';
  end if;
  if p_to_status not in ('completed', 'cancelled', 'archived') then
    raise exception 'Unsupported placement status' using errcode = '22023';
  end if;
  if p_to_status in ('cancelled', 'archived') and (v_reason is null or length(v_reason) > 2000) then
    raise exception 'A cancellation or archive reason is required' using errcode = '22023';
  end if;

  select * into v_old from public.placements where id = p_placement_id for update;
  if not found then raise exception 'Placement not found' using errcode = 'P0002'; end if;
  if not (
    (v_old.status = 'active' and p_to_status in ('completed', 'cancelled'))
    or (v_old.status in ('completed', 'cancelled') and p_to_status = 'archived')
  ) then
    raise exception 'This placement state transition is not permitted' using errcode = '22023';
  end if;

  update public.placements
  set status = p_to_status,
      completed_at = case when p_to_status = 'completed' then v_now else completed_at end,
      completed_by = case when p_to_status = 'completed' then p_actor else completed_by end,
      cancelled_at = case when p_to_status = 'cancelled' then v_now else cancelled_at end,
      cancelled_by = case when p_to_status = 'cancelled' then p_actor else cancelled_by end,
      cancellation_reason = case when p_to_status = 'cancelled' then v_reason else cancellation_reason end,
      archived_at = case when p_to_status = 'archived' then v_now else archived_at end,
      archived_by = case when p_to_status = 'archived' then p_actor else archived_by end,
      archive_reason = case when p_to_status = 'archived' then v_reason else archive_reason end,
      updated_at = v_now
  where id = p_placement_id
  returning * into v_new;

  v_event := case when p_to_status = 'cancelled' then 'cancelled' when p_to_status = 'archived' then 'archived' else 'status_changed' end;
  insert into public.placement_history (placement_id, event_type, from_status, to_status, reason, actor_id, before_data, after_data, request_id)
  values (v_new.id, v_event, v_old.status, v_new.status, v_reason, p_actor, to_jsonb(v_old), to_jsonb(v_new), p_request_id);
  insert into public.audit_logs (actor_id, action, target_type, target_id, before_data, after_data, request_id, metadata, institution_id)
  values (p_actor, 'placement_' || v_event, 'placement', v_new.id, to_jsonb(v_old), to_jsonb(v_new), p_request_id,
          jsonb_build_object('fromStatus', v_old.status, 'toStatus', v_new.status, 'reason', v_reason), v_new.institution_id);
  return v_new;
end;
$$;

create or replace function public.admin_change_placement_supervisor(
  p_actor uuid,
  p_placement_id uuid,
  p_supervisor_id uuid default null,
  p_reason text default null,
  p_request_id text default null
)
returns public.placements
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_old public.placements%rowtype;
  v_new public.placements%rowtype;
  v_supervisor public.profiles%rowtype;
  v_org public.organizations%rowtype;
  v_now timestamptz := now();
  v_event text;
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = p_actor and p.status = 'active' and p.role = 'platformAdmin'
  ) then
    raise exception 'Administrator access is required' using errcode = '42501';
  end if;
  select * into v_old from public.placements where id = p_placement_id for update;
  if not found then raise exception 'Placement not found' using errcode = 'P0002'; end if;
  if v_old.status <> 'active' then
    raise exception 'Supervisors can only be changed on active placements' using errcode = '22023';
  end if;
  if p_reason is not null and length(btrim(p_reason)) > 1000 then
    raise exception 'The supervisor-change reason is too long' using errcode = '22023';
  end if;
  if p_supervisor_id is not null then
    select * into v_supervisor from public.profiles where id = p_supervisor_id;
    if not found or v_supervisor.role <> 'hostSupervisor' or v_supervisor.status <> 'active' or v_supervisor.organization_id <> v_old.organization_id then
      raise exception 'The supervisor must be active and linked to the placement host' using errcode = '22023';
    end if;
    select * into v_org from public.organizations where id = v_old.organization_id;
    if not found or v_org.status <> 'verified' then
      raise exception 'The host organisation is not verified' using errcode = '22023';
    end if;
  end if;
  if p_supervisor_id is not distinct from v_old.supervisor_id then
    raise exception 'The supervisor assignment is unchanged' using errcode = '22023';
  end if;

  update public.placements
  set supervisor_id = p_supervisor_id,
      supervisor_assigned_at = case when p_supervisor_id is null then null else v_now end,
      updated_at = v_now
  where id = p_placement_id
  returning * into v_new;

  v_event := case when p_supervisor_id is null then 'supervisor_cleared' else 'supervisor_changed' end;
  insert into public.placement_history (placement_id, event_type, from_status, to_status, old_supervisor_id, new_supervisor_id, reason, actor_id, before_data, after_data, request_id)
  values (v_new.id, v_event, v_old.status, v_new.status, v_old.supervisor_id, v_new.supervisor_id, nullif(btrim(p_reason), ''), p_actor, to_jsonb(v_old), to_jsonb(v_new), p_request_id);
  insert into public.audit_logs (actor_id, action, target_type, target_id, before_data, after_data, request_id, metadata, institution_id)
  values (p_actor, 'placement_' || v_event, 'placement', v_new.id, to_jsonb(v_old), to_jsonb(v_new), p_request_id,
          jsonb_build_object('oldSupervisorId', v_old.supervisor_id, 'newSupervisorId', v_new.supervisor_id, 'reason', nullif(btrim(p_reason), '')), v_new.institution_id);
  return v_new;
end;
$$;

alter table public.placement_history enable row level security;
revoke all on public.placement_history from anon, authenticated;
grant select on public.placement_history to authenticated;
create policy placement_history_admin_select on public.placement_history
for select to authenticated using (public.is_platform_admin());

grant execute on function public.admin_change_placement_status(uuid, uuid, text, text, text) to service_role;
grant execute on function public.admin_change_placement_supervisor(uuid, uuid, uuid, text, text) to service_role;
revoke execute on function public.admin_change_placement_status(uuid, uuid, text, text, text) from anon, authenticated;
revoke execute on function public.admin_change_placement_supervisor(uuid, uuid, uuid, text, text) from anon, authenticated;

create or replace function public.admin_dashboard_metrics(p_actor uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_users jsonb;
  v_internships jsonb;
  v_applications jsonb;
  v_placements jsonb;
  v_logbooks jsonb;
  v_organizations jsonb;
  v_institutions jsonb;
  v_requests jsonb;
  v_enquiries jsonb;
begin
  if not exists (select 1 from public.profiles p where p.id = p_actor and p.role = 'platformAdmin' and p.status = 'active') then
    raise exception 'Administrator access is required' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'total', count(*),
    'byRole', coalesce((select jsonb_object_agg(role, count) from (select role, count(*) from public.profiles group by role) roles), '{}'::jsonb),
    'byStatus', coalesce((select jsonb_object_agg(status, count) from (select status, count(*) from public.profiles group by status) statuses), '{}'::jsonb),
    'students', (select count(*) from public.profiles where role = 'student'),
    'placedStudents', (select count(distinct student_id) from public.placements where status in ('active', 'completed')),
    'seekingStudents', greatest(0, (select count(*) from public.profiles where role = 'student') - (select count(distinct student_id) from public.placements where status in ('active', 'completed')))
  ) into v_users from public.profiles;
  select jsonb_build_object(
    'total', count(*),
    'byStatus', coalesce((select jsonb_object_agg(status, count) from (select status, count(*) from public.internship_listings group by status) statuses), '{}'::jsonb),
    'availableSlots', coalesce((select sum(slots_available) from public.internship_listings where status = 'published'), 0)
  ) into v_internships from public.internship_listings;
  select jsonb_build_object('total', count(*), 'byStatus', coalesce((select jsonb_object_agg(status, count) from (select status, count(*) from public.applications group by status) statuses), '{}'::jsonb)) into v_applications from public.applications;
  select jsonb_build_object('total', count(*), 'byStatus', coalesce((select jsonb_object_agg(status, count) from (select status, count(*) from public.placements group by status) statuses), '{}'::jsonb)) into v_placements from public.placements;
  select jsonb_build_object('total', count(*), 'byStatus', coalesce((select jsonb_object_agg(status, count) from (select status, count(*) from public.logbook_entries group by status) statuses), '{}'::jsonb)) into v_logbooks from public.logbook_entries;
  select jsonb_build_object('total', count(*), 'byStatus', coalesce((select jsonb_object_agg(status, count) from (select status, count(*) from public.organizations group by status) statuses), '{}'::jsonb)) into v_organizations from public.organizations;
  select jsonb_build_object('total', count(*), 'byStatus', coalesce((select jsonb_object_agg(status, count) from (select status, count(*) from public.institutions group by status) statuses), '{}'::jsonb)) into v_institutions from public.institutions;
  select jsonb_build_object('total', count(*), 'byStatus', coalesce((select jsonb_object_agg(status, count) from (select status, count(*) from public.placement_requests group by status) statuses), '{}'::jsonb)) into v_requests from public.placement_requests;
  select jsonb_build_object('total', count(*), 'byStatus', coalesce((select jsonb_object_agg(status, count) from (select status, count(*) from public.enquiries group by status) statuses), '{}'::jsonb)) into v_enquiries from public.enquiries;
  return jsonb_build_object('users', v_users, 'internships', v_internships, 'applications', v_applications, 'placements', v_placements, 'logbookEntries', v_logbooks, 'organizations', v_organizations, 'institutions', v_institutions, 'placementRequests', v_requests, 'enquiries', v_enquiries);
end;
$$;

grant execute on function public.admin_dashboard_metrics(uuid) to service_role;
revoke execute on function public.admin_dashboard_metrics(uuid) from anon, authenticated;

commit;
