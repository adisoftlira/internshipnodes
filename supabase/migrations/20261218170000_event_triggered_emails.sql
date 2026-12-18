begin;

-- Phase 6: business events enqueue through the existing notification ledger.
-- These triggers run after successful row mutations and therefore roll back with
-- the originating business transaction. They never run on notification delivery
-- updates, which prevents delivery-status loops.

alter table public.notification_deliveries
  add column if not exists email_template_key text;

create index if not exists notification_deliveries_template_key_idx
  on public.notification_deliveries (email_template_key, channel, status, queued_at)
  where channel = 'email';

create or replace function public.phase6_queue_email_notification(
  p_recipient_id uuid,
  p_type text,
  p_title text,
  p_message text,
  p_href text,
  p_dedupe_key text,
  p_category_key text default 'account_transactional'
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_category public.email_categories%rowtype;
  v_notification_id uuid;
  v_template_id uuid;
  v_role text;
  v_email_enabled boolean;
  v_event_preferences jsonb;
begin
  if p_recipient_id is null or not exists (
    select 1 from public.profiles p
    where p.id = p_recipient_id and p.status = 'active'
  ) then
    return;
  end if;

  select * into v_category
  from public.email_categories
  where category_key = p_category_key and enabled;
  if not found then
    return;
  end if;

  select p.role, coalesce(np.email_enabled, true), coalesce(np.event_preferences, '{}'::jsonb)
    into v_role, v_email_enabled, v_event_preferences
  from public.profiles p
  left join public.notification_preferences np on np.profile_id = p.id
  where p.id = p_recipient_id and p.status = 'active';

  if not (v_role = any(v_category.eligible_roles)) then
    return;
  end if;

  -- Optional categories require administrator enablement and explicit user
  -- consent. Transactional and security messages remain mandatory.
  if v_category.category_type = 'optional' and (
    not v_email_enabled
    or coalesce(v_event_preferences ->> p_type, 'true') = 'false'
    or not exists (
      select 1 from public.email_preferences ep
      where ep.profile_id = p_recipient_id
        and ep.category_key = p_category_key
        and ep.subscribed
    )
  ) then
    return;
  end if;

  select id into v_template_id
  from public.email_templates
  where template_key = p_type and category_key = p_category_key
    and locale = 'en' and status = 'active'
  order by version desc
  limit 1;

  insert into public.notifications (recipient_id, type, title, message, href, dedupe_key)
  values (p_recipient_id, p_type, left(btrim(p_title), 180), left(btrim(p_message), 4000), p_href, p_dedupe_key)
  on conflict (recipient_id, dedupe_key) where dedupe_key is not null do nothing
  returning id into v_notification_id;

  if v_notification_id is null then
    select id into v_notification_id
    from public.notifications
    where recipient_id = p_recipient_id and dedupe_key = p_dedupe_key;
  end if;
  if v_notification_id is null then
    return;
  end if;

  insert into public.notification_deliveries (
    notification_id, recipient_id, channel, status, attempt_count,
    email_category_key, email_template_id, email_template_key
  ) values (
    v_notification_id, p_recipient_id, 'email', 'queued', 0,
    p_category_key, v_template_id, p_type
  ) on conflict (notification_id, channel) do nothing;
end;
$$;

revoke all on function public.phase6_queue_email_notification(uuid, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.phase6_queue_email_notification(uuid, text, text, text, text, text, text) to service_role;

-- If an older RPC writes a notification after the event trigger already wrote
-- the idempotent row, skip the legacy duplicate. This only applies to the
-- same transaction and leaves unrelated notifications unchanged.
create or replace function public.phase6_skip_legacy_notification_duplicate()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.dedupe_key is null and exists (
    select 1 from public.notifications n
    where n.recipient_id = new.recipient_id
      and n.type = new.type
      and n.created_at >= transaction_timestamp()
  ) then
    return null;
  end if;
  return new;
end;
$$;

drop trigger if exists phase6_skip_legacy_notification_duplicate on public.notifications;
create trigger phase6_skip_legacy_notification_duplicate
before insert on public.notifications
for each row execute function public.phase6_skip_legacy_notification_duplicate();

create or replace function public.phase6_application_email_events()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_listing public.internship_listings%rowtype;
  v_profile record;
  v_status text;
  v_type text;
begin
  select * into v_listing from public.internship_listings where id = new.internship_id;
  if tg_op = 'INSERT' then
    perform public.phase6_queue_email_notification(
      new.student_id, 'application_submitted', 'Application submitted',
      'Your application for ' || v_listing.title || ' was submitted successfully.', '/dashboard',
      'application:' || new.id::text || ':submitted', 'account_transactional'
    );
    for v_profile in
      select p.id, p.role from public.profiles p
      where p.status = 'active' and (
        (p.role = 'hostSupervisor' and p.organization_id = v_listing.organization_id)
        or (p.role = 'universityCoordinator' and v_listing.institution_id is not null and p.institution_id = v_listing.institution_id)
      )
    loop
      v_type := case when v_profile.role = 'hostSupervisor' then 'application_received' else 'institution_application_received' end;
      perform public.phase6_queue_email_notification(
        v_profile.id, v_type, 'New placement application',
        'A student submitted an application for ' || v_listing.title || '.',
        case when v_profile.role = 'hostSupervisor' then '/organization' else '/university' end,
        'application:' || new.id::text || ':received:' || v_profile.role, 'account_transactional'
      );
    end loop;
    return new;
  end if;

  if old.status is distinct from new.status then
    v_status := new.status;
    v_type := 'application_' || lower(v_status);
    perform public.phase6_queue_email_notification(
      new.student_id, v_type, 'Application status updated',
      'Your application for ' || v_listing.title || ' is now ' || v_status || '.', '/dashboard',
      'application:' || new.id::text || ':status:' || v_status, 'account_transactional'
    );
  end if;
  return new;
end;
$$;

drop trigger if exists phase6_application_email_events on public.applications;
create trigger phase6_application_email_events
after insert or update of status on public.applications
for each row execute function public.phase6_application_email_events();

create or replace function public.phase6_placement_email_events()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_listing public.internship_listings%rowtype;
  v_profile record;
begin
  select * into v_listing from public.internship_listings where id = new.internship_id;
  perform public.phase6_queue_email_notification(
    new.student_id, 'placement_assigned', 'Placement confirmed',
    'Your placement at ' || coalesce(v_listing.title, 'your host organisation') || ' is confirmed.', '/dashboard',
    'placement:' || new.id::text || ':assigned', 'account_transactional'
  );
  for v_profile in
    select p.id, p.role from public.profiles p
    where p.status = 'active' and (
      (p.role = 'hostSupervisor' and p.id = new.supervisor_id)
      or (p.role = 'universityCoordinator' and new.institution_id is not null and p.institution_id = new.institution_id)
    )
  loop
    perform public.phase6_queue_email_notification(
      v_profile.id, 'placement_assigned', 'Student placement assigned',
      'A student placement has been assigned for ' || coalesce(v_listing.title, 'a placement') || '.',
      case when v_profile.role = 'hostSupervisor' then '/organization' else '/university' end,
      'placement:' || new.id::text || ':assigned:' || v_profile.role, 'account_transactional'
    );
  end loop;
  return new;
end;
$$;

drop trigger if exists phase6_placement_email_events on public.placements;
create trigger phase6_placement_email_events
after insert on public.placements
for each row execute function public.phase6_placement_email_events();

create or replace function public.phase6_logbook_email_events()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_placement public.placements%rowtype;
  v_profile record;
  v_type text;
begin
  select * into v_placement from public.placements where id = new.placement_id;
  if new.status = 'pending' and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    for v_profile in
      select p.id, p.role from public.profiles p
      where p.status = 'active' and (
        (p.role = 'hostSupervisor' and p.id = v_placement.supervisor_id)
        or (p.role = 'universityCoordinator' and v_placement.institution_id is not null and p.institution_id = v_placement.institution_id)
      )
    loop
      perform public.phase6_queue_email_notification(
        v_profile.id, 'logbook_submitted', 'Logbook action required',
        'A student submitted week ' || new.week::text || ' of a placement logbook for review.',
        case when v_profile.role = 'hostSupervisor' then '/logbook' else '/university' end,
        'logbook:' || new.id::text || ':submitted:' || v_profile.role, 'account_transactional'
      );
    end loop;
  elsif tg_op = 'UPDATE' and old.status is distinct from new.status and new.status in ('signed', 'returned') then
    v_type := 'logbook_' || new.status;
    perform public.phase6_queue_email_notification(
      new.student_id, v_type, 'Logbook update',
      case when new.status = 'signed' then 'Your week ' || new.week::text || ' logbook entry was signed.' else 'Your week ' || new.week::text || ' logbook entry was returned with feedback.' end,
      '/logbook', 'logbook:' || new.id::text || ':' || new.status, 'account_transactional'
    );
  end if;
  return new;
end;
$$;

drop trigger if exists phase6_logbook_email_events on public.logbook_entries;
create trigger phase6_logbook_email_events
after insert or update of status on public.logbook_entries
for each row execute function public.phase6_logbook_email_events();

create or replace function public.phase6_assessment_email_events()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_placement public.placements%rowtype;
  v_type text;
begin
  if tg_op = 'INSERT' or old.status is distinct from new.status then
    select * into v_placement from public.placements where id = new.placement_id;
    if new.status in ('submitted', 'finalised') then
      v_type := 'assessment_' || new.status;
      perform public.phase6_queue_email_notification(
        v_placement.student_id, v_type,
        case when new.status = 'finalised' then 'Assessment result available' else 'Assessment submitted' end,
        case when new.status = 'finalised' then 'Your placement assessment has been finalised and is available in InternshipNodes.' else 'A placement assessment has been submitted for your placement.' end,
        '/assessments', 'assessment:' || new.id::text || ':' || new.status, 'account_transactional'
      );
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists phase6_assessment_email_events on public.placement_assessments;
create trigger phase6_assessment_email_events
after insert or update of status on public.placement_assessments
for each row execute function public.phase6_assessment_email_events();

create or replace function public.phase6_placement_request_email_events()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_profile record;
  v_type text;
  v_status text;
begin
  v_status := new.status;
  if tg_op = 'INSERT' or old.status is distinct from new.status then
    v_type := 'placement_request_' || lower(v_status);
    perform public.phase6_queue_email_notification(
      new.submitted_by, v_type, 'Placement request update',
      'Your placement request for ' || new.title_or_field || ' is now ' || v_status || '.', '/organization',
      'placement-request:' || new.id::text || ':' || v_status, 'account_transactional'
    );
    for v_profile in select id from public.profiles where role = 'platformAdmin' and status = 'active' loop
      perform public.phase6_queue_email_notification(
        v_profile.id, 'placement_request_review_required', 'Placement request requires review',
        'A host organisation submitted a placement request for ' || new.title_or_field || '.', '/admin',
        'placement-request:' || new.id::text || ':admin:' || v_status, 'account_transactional'
      );
    end loop;
  end if;
  return new;
end;
$$;

drop trigger if exists phase6_placement_request_email_events on public.placement_requests;
create trigger phase6_placement_request_email_events
after insert or update of status on public.placement_requests
for each row execute function public.phase6_placement_request_email_events();

create or replace function public.phase6_supervision_email_events()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_placement public.placements%rowtype;
begin
  select * into v_placement from public.placements where id = new.placement_id;
  perform public.phase6_queue_email_notification(
    v_placement.student_id, 'supervision_update', 'Supervision update',
    'A supervision update is available for your placement.', '/logbook',
    'supervision:' || new.id::text, 'account_transactional'
  );
  if v_placement.supervisor_id is not null then
    perform public.phase6_queue_email_notification(
      v_placement.supervisor_id, 'supervision_update', 'Supervision update',
      'A supervision visit was recorded for your assigned placement.', '/logbook',
      'supervision:' || new.id::text || ':host', 'account_transactional'
    );
  end if;
  return new;
end;
$$;

drop trigger if exists phase6_supervision_email_events on public.coordinator_visits;
create trigger phase6_supervision_email_events
after insert on public.coordinator_visits
for each row execute function public.phase6_supervision_email_events();

-- Templates are metadata managed by administrators. Seed the Phase 6 keys when
-- a platform administrator already exists; otherwise the worker records a
-- missing_template failure until an administrator activates the template.
insert into public.email_templates (template_key, version, category_key, locale, display_name, subject, status, metadata, created_by)
select t.template_key, 1, 'account_transactional', 'en', t.display_name, t.subject, 'active', jsonb_build_object('renderer', 'notification-v1'), p.id
from (values
  ('email_test', 'Email delivery test', 'InternshipNodes email delivery test'),
  ('application_submitted', 'Application submitted', 'Your InternshipNodes application was submitted'),
  ('application_received', 'Application received', 'New InternshipNodes placement application'),
  ('institution_application_received', 'Institution application received', 'New placement application for your institution'),
  ('application_applied', 'Application status applied', 'Your application status was updated'),
  ('application_underreview', 'Application status under review', 'Your application is under review'),
  ('application_shortlisted', 'Application shortlisted', 'Your application was shortlisted'),
  ('application_accepted', 'Application accepted', 'Your placement application was accepted'),
  ('application_rejected', 'Application rejected', 'Your placement application was not accepted'),
  ('placement_assigned', 'Placement assigned', 'Your InternshipNodes placement was confirmed'),
  ('logbook_submitted', 'Logbook submitted', 'A logbook entry requires your review'),
  ('logbook_signed', 'Logbook signed', 'Your logbook entry was signed'),
  ('logbook_returned', 'Logbook returned', 'Your logbook entry needs an update'),
  ('assessment_submitted', 'Assessment submitted', 'A placement assessment was submitted'),
  ('assessment_finalised', 'Assessment finalised', 'Your placement assessment result is available'),
  ('placement_request_pending', 'Placement request received', 'Your placement request was received'),
  ('placement_request_review_required', 'Placement request review', 'A placement request requires review'),
  ('application_withdrawn', 'Application withdrawn', 'Your application was withdrawn'),
  ('placement_request_underreview', 'Placement request under review', 'Your placement request is under review'),
  ('placement_request_changesrequested', 'Placement request changes', 'Changes are requested for your placement request'),
  ('placement_request_rejected', 'Placement request rejected', 'Your placement request was rejected'),
  ('placement_request_approved', 'Placement request approved', 'Your placement request was approved'),
  ('placement_request_published', 'Placement request published', 'Your placement request was published'),
  ('supervision_update', 'Supervision update', 'There is a new supervision update for your placement')
) as t(template_key, display_name, subject)
cross join lateral (select id from public.profiles where role = 'platformAdmin' and status = 'active' order by created_at limit 1) p
where not exists (select 1 from public.email_templates e where e.template_key = t.template_key and e.version = 1);

commit;
