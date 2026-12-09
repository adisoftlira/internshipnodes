-- InternshipNodes Uganda Phase 2.8 approval-gate post-apply verification.
-- READ ONLY. Run only after a separately approved Phase 2 commit.
-- Every result must be saved with the preflight output and reviewed by the owner.
-- This script never repairs, drops, edits history, or changes production state.

-- 1. The history must contain the three preserved rows and exactly one new row.
SELECT version, name FROM supabase_migrations.schema_migrations
ORDER BY version
LIMIT 100;

-- 2. Expected public tables and views are returned even when absent.
WITH expected(name, kind) AS (
  SELECT name, 'r' FROM unnest(ARRAY[
    'organizations','institutions','profiles','internship_listings','placement_requests',
    'placement_change_requests','applications','placements','logbook_entries','logbook_reviews',
    'student_skills','skill_endorsements','coordinator_visits','notifications','events','resources',
    'faqs','templates','news','testimonials','site_pages','site_settings','enquiries',
    'support_conversations','support_messages','content_reports','audit_logs',
    'weekly_email_subscriptions','profile_files','logbook_attachments','assessments'
  ]) AS x(name)
  UNION ALL
  SELECT name, 'v' FROM unnest(ARRAY[
    'public_organizations','public_institutions','public_internship_listings',
    'public_site_pages','public_events'
  ]) AS x(name)
)
SELECT e.name, e.kind AS expected_kind, c.relkind::text AS actual_kind,
       (c.oid IS NOT NULL) AS present, c.relrowsecurity, c.relforcerowsecurity,
       pg_get_userbyid(c.relowner) AS owner
FROM expected e
LEFT JOIN pg_class c ON c.relnamespace = 'public'::regnamespace AND c.relname = e.name
ORDER BY e.kind, e.name
LIMIT 50;

SELECT c.relname AS view_name, c.reloptions AS view_options,
       pg_get_viewdef(c.oid, true) AS view_definition
FROM pg_class c
WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'v'
  AND c.relname IN ('public_organizations','public_institutions','public_internship_listings',
                    'public_site_pages','public_events')
ORDER BY c.relname
LIMIT 10;

-- 3. Unexpected public relations are surfaced for explicit review.
SELECT c.relname, c.relkind::text AS relation_kind, c.relrowsecurity,
       c.relforcerowsecurity, pg_get_userbyid(c.relowner) AS owner
FROM pg_class c
WHERE c.relnamespace = 'public'::regnamespace
  AND c.relkind IN ('r','p','v','m','f')
ORDER BY c.relname
LIMIT 200;

-- 4. Every expected application table must have RLS enabled.
WITH expected(name) AS (SELECT unnest(ARRAY[
  'organizations','institutions','profiles','internship_listings','placement_requests',
  'placement_change_requests','applications','placements','logbook_entries','logbook_reviews',
  'student_skills','skill_endorsements','coordinator_visits','notifications','events','resources',
  'faqs','templates','news','testimonials','site_pages','site_settings','enquiries',
  'support_conversations','support_messages','content_reports','audit_logs',
  'weekly_email_subscriptions','profile_files','logbook_attachments','assessments'
]))
SELECT e.name, c.oid IS NOT NULL AS present, c.relrowsecurity AS rls_enabled,
       c.relforcerowsecurity AS force_rls
FROM expected e
LEFT JOIN pg_class c ON c.relnamespace = 'public'::regnamespace AND c.relname = e.name
ORDER BY e.name
LIMIT 40;

-- 5. Full policy inventory and aggregate coverage for all application tables.
SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies WHERE schemaname = 'public'
ORDER BY tablename, policyname
LIMIT 400;
SELECT tablename, count(*) AS policy_count
FROM pg_policies
WHERE schemaname = 'public'
GROUP BY tablename ORDER BY tablename
LIMIT 100;

SELECT grantee, table_name, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND grantee IN ('anon','authenticated','service_role')
  AND table_name IN (
    'organizations','institutions','profiles','internship_listings','placement_requests',
    'placement_change_requests','applications','placements','logbook_entries','logbook_reviews',
    'student_skills','skill_endorsements','coordinator_visits','notifications','events','resources',
    'faqs','templates','news','testimonials','site_pages','site_settings','enquiries',
    'support_conversations','support_messages','content_reports','audit_logs',
    'weekly_email_subscriptions','profile_files','logbook_attachments','assessments'
  )
ORDER BY grantee, table_name, privilege_type
LIMIT 200;

-- 6. Function ownership, SECURITY DEFINER, fixed path, and ACL, including rls_auto_enable.
SELECT p.oid::regprocedure::text AS signature, r.rolname AS owner, p.prosecdef,
       p.proconfig, p.proacl
FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner
WHERE p.pronamespace = 'public'::regnamespace
ORDER BY p.proname, p.oid::regprocedure::text
LIMIT 400;
SELECT p.oid::regprocedure::text AS signature, r.rolname AS owner, p.prosecdef,
       p.proconfig, p.proacl
FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner
WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'rls_auto_enable'
LIMIT 10;

-- 7. All expected indexes and constraints, including missing entries.
WITH expected(name) AS (SELECT unnest(ARRAY[
  'one_published_site_settings','organizations_status_region_idx','institutions_status_region_idx',
  'profiles_role_status_created_idx','profiles_organization_status_idx','profiles_institution_status_idx',
  'profiles_directory_visible_idx','listings_public_filter_idx','listings_organization_status_idx',
  'listings_deadline_idx','placement_requests_org_status_idx','change_requests_listing_status_idx',
  'applications_student_status_idx','applications_listing_status_idx','placements_student_status_idx',
  'placements_org_status_idx','placements_supervisor_status_idx','placements_institution_status_idx',
  'logbook_placement_week_idx','logbook_student_created_idx','logbook_status_submitted_idx',
  'skills_student_idx','endorsements_placement_idx','visits_institution_date_idx',
  'notifications_recipient_idx','content_reports_status_idx','support_host_updated_idx',
  'support_messages_conversation_idx','audit_target_created_idx','audit_actor_created_idx',
  'files_profile_kind_idx','attachments_entry_idx','assessments_student_status_idx'
]))
SELECT e.name AS expected_index, i.schemaname, i.tablename, i.indexdef,
       (i.indexname IS NOT NULL) AS present
FROM expected e LEFT JOIN pg_indexes i
  ON i.schemaname = 'public' AND i.indexname = e.name
ORDER BY e.name
LIMIT 50;
SELECT table_name, constraint_name, constraint_type
FROM information_schema.table_constraints
WHERE table_schema = 'public'
  AND table_name IN (
    'organizations','institutions','profiles','internship_listings','placement_requests',
    'placement_change_requests','applications','placements','logbook_entries','logbook_reviews',
    'student_skills','skill_endorsements','coordinator_visits','notifications','events','resources',
    'faqs','templates','news','testimonials','site_pages','site_settings','enquiries',
    'support_conversations','support_messages','content_reports','audit_logs',
    'weekly_email_subscriptions','profile_files','logbook_attachments','assessments'
  )
ORDER BY table_name, constraint_name
LIMIT 400;

-- 8. Auth/public triggers and provider-managed preservation state.
SELECT n.nspname, c.relname, t.tgname, t.tgenabled::text AS enabled_state,
       pg_get_triggerdef(t.oid) AS definition, p.oid::regprocedure::text AS function_signature
FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_proc p ON p.oid = t.tgfoid
WHERE (n.nspname = 'public' OR (n.nspname = 'auth' AND c.relname = 'users'))
  AND NOT t.tgisinternal
ORDER BY n.nspname, c.relname, t.tgname
LIMIT 300;
SELECT (SELECT count(*) FROM auth.users) AS auth_user_count,
       (SELECT count(*) FROM auth.identities) AS auth_identity_count
LIMIT 1;
SELECT provider, count(*) AS identity_count FROM auth.identities
GROUP BY provider ORDER BY provider LIMIT 30;
SELECT id, name, public FROM storage.buckets ORDER BY id LIMIT 100;

-- 9. Legacy and migration-control preservation checks.
SELECT c.relname, c.relkind::text, c.relrowsecurity, c.relforcerowsecurity,
       pg_get_userbyid(c.relowner) AS owner
FROM pg_class c
WHERE c.relnamespace = 'phase1_legacy'::regnamespace
ORDER BY c.relname
LIMIT 100;
SELECT n.nspname, c.relname, c.relrowsecurity, c.relforcerowsecurity,
       pg_get_userbyid(c.relowner) AS owner
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'migration_control'
ORDER BY c.relname
LIMIT 50;

-- 10. External evidence remains mandatory: project ref/region/health, exact CLI
-- dry-run selection, backup/PITR, provider settings, traffic isolation, and guard.
-- Do not generate public types, run live RLS tests, or release traffic until all pass.
