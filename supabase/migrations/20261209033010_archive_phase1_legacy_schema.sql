begin;

-- This project has a Phase 1 schema that conflicts with the repository's
-- canonical Phase 2/3 schema. Preserve it in a private schema before installing
-- the repository migrations. Never drop or truncate these tables.
create schema phase1_legacy;
revoke all on schema phase1_legacy from public, anon, authenticated, service_role;

-- Prevent concurrent writes between the empty-table check and the schema move.
lock table
  public.admin_accounts,
  public.profiles,
  public.organizations,
  public.institutions,
  public.placement_requests,
  public.internships,
  public.applications,
  public.placements,
  public.logbook_entries,
  public.assessments,
  public.content_items,
  public.site_pages,
  public.site_settings,
  public.newsletter_subscriptions,
  public.event_saves,
  public.student_skills,
  public.skill_endorsements,
  public.notifications,
  public.notification_reads,
  public.audit_logs,
  public.coordinator_visits,
  public.content_reports,
  public.support_conversations,
  public.support_messages,
  public.host_placement_change_requests,
  public.enquiries,
  public.private_documents
in access exclusive mode;

do $$
declare
  table_name text;
  has_rows boolean;
begin
  foreach table_name in array array[
    'admin_accounts', 'profiles', 'organizations', 'institutions',
    'placement_requests', 'internships', 'applications', 'placements',
    'logbook_entries', 'assessments', 'content_items', 'site_pages',
    'site_settings', 'newsletter_subscriptions', 'event_saves',
    'student_skills', 'skill_endorsements', 'notifications',
    'notification_reads', 'audit_logs', 'coordinator_visits',
    'content_reports', 'support_conversations', 'support_messages',
    'host_placement_change_requests', 'enquiries', 'private_documents'
  ] loop
    if to_regclass(format('%I.%I', 'public', table_name)) is null then
      raise exception 'Expected legacy table public.% is missing; refusing schema reconciliation', table_name;
    end if;
    execute format('select exists (select 1 from public.%I limit 1)', table_name) into has_rows;
    if has_rows then
      raise exception 'Legacy table public.% contains data; review and migrate it before schema reconciliation', table_name;
    end if;
  end loop;
end;
$$;

-- Keep legacy SECURITY DEFINER helpers and the old admin timestamp trigger
-- function with the legacy schema. The separate RLS auto-enable event trigger
-- remains in public so new tables continue to receive RLS automatically.
alter function public.can_read_logbook_entry(text, text) set schema phase1_legacy;
alter function public.can_read_placement(text) set schema phase1_legacy;
alter function public.can_read_private_document(text) set schema phase1_legacy;
alter function public.can_read_student_in_scope(text) set schema phase1_legacy;
alter function public.current_institution_id() set schema phase1_legacy;
alter function public.current_organization_id() set schema phase1_legacy;
alter function public.current_profile_id() set schema phase1_legacy;
alter function public.current_profile_role() set schema phase1_legacy;
alter function public.current_profile_status() set schema phase1_legacy;
alter function public.is_active_platform_admin() set schema phase1_legacy;
alter function public.set_admin_accounts_updated_at() set schema phase1_legacy;

-- Relation names and constraints remain intact inside the private archive.
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'admin_accounts', 'profiles', 'organizations', 'institutions',
    'placement_requests', 'internships', 'applications', 'placements',
    'logbook_entries', 'assessments', 'content_items', 'site_pages',
    'site_settings', 'newsletter_subscriptions', 'event_saves',
    'student_skills', 'skill_endorsements', 'notifications',
    'notification_reads', 'audit_logs', 'coordinator_visits',
    'content_reports', 'support_conversations', 'support_messages',
    'host_placement_change_requests', 'enquiries', 'private_documents'
  ] loop
    execute format('alter table public.%I set schema phase1_legacy', table_name);
  end loop;
end;
$$;

-- Old grants do not carry public access into the private archive.
revoke all on all tables in schema phase1_legacy from public, anon, authenticated, service_role;
revoke all on all functions in schema phase1_legacy from public, anon, authenticated, service_role;

commit;
