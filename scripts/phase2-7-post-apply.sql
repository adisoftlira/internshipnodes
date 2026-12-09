-- InternshipNodes Uganda Phase 2.7 post-apply verification.
-- READ ONLY: run only after a future approved Phase 2 commit.
-- Each query has LIMIT. Compare output against the reviewed migration and the
-- saved preflight output. Do not use this file to remediate discrepancies.

-- 1. Database engine and migration history. Expected new version/name only.
SELECT current_setting('server_version') AS server_version,
       current_setting('server_version_num') AS server_version_num,
       current_database() AS database_name
LIMIT 1;

SELECT version, name
FROM supabase_migrations.schema_migrations
ORDER BY version
LIMIT 100;

-- 2. Exact relation inventory: expect 31 tables and 5 views listed below,
-- with RLS enabled on every table and security_invoker on each view.
WITH expected(name, expected_kind) AS (
  SELECT * FROM (VALUES
    ('organizations','r'),('institutions','r'),('profiles','r'),
    ('internship_listings','r'),('placement_requests','r'),
    ('placement_change_requests','r'),('applications','r'),('placements','r'),
    ('logbook_entries','r'),('logbook_reviews','r'),('student_skills','r'),
    ('skill_endorsements','r'),('coordinator_visits','r'),('notifications','r'),
    ('events','r'),('resources','r'),('faqs','r'),('templates','r'),('news','r'),
    ('testimonials','r'),('site_pages','r'),('site_settings','r'),('enquiries','r'),
    ('support_conversations','r'),('support_messages','r'),('content_reports','r'),
    ('audit_logs','r'),('weekly_email_subscriptions','r'),('profile_files','r'),
    ('logbook_attachments','r'),('assessments','r'),
    ('public_organizations','v'),('public_institutions','v'),
    ('public_internship_listings','v'),('public_site_pages','v'),('public_events','v')
  ) AS x(name, expected_kind)
)
SELECT e.name AS expected_name,
       e.expected_kind,
       c.relkind::text AS actual_kind,
       c.relrowsecurity AS rls_enabled,
       c.relforcerowsecurity AS rls_forced,
       pg_get_userbyid(c.relowner) AS owner,
       CASE WHEN c.relkind = 'v' THEN c.reloptions ELSE NULL END AS view_options
FROM expected e
LEFT JOIN pg_namespace n ON n.nspname = 'public'
LEFT JOIN pg_class c ON c.relnamespace = n.oid AND c.relname = e.name
ORDER BY e.name
LIMIT 50;

-- 3. All public tables/views should be exactly the expected application inventory
-- plus any separately approved pre-existing provider objects. Review every row.
SELECT c.relname AS relation_name,
       c.relkind::text AS relation_kind,
       c.relrowsecurity AS rls_enabled,
       c.relforcerowsecurity AS rls_forced,
       pg_get_userbyid(c.relowner) AS owner
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m','f')
ORDER BY c.relname
LIMIT 200;

-- 4. Policy inventory for all Phase 2 application tables.
SELECT schemaname, tablename, policyname, permissive, roles, cmd,
       qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname
LIMIT 300;

-- 5. Verify RLS on all 31 Phase 2 application tables (expected 31 rows true).
SELECT count(*) AS application_tables,
       count(*) FILTER (WHERE c.relrowsecurity) AS tables_with_rls,
       count(*) FILTER (WHERE NOT c.relrowsecurity) AS tables_without_rls
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind IN ('r','p')
  AND c.relname IN (
    'organizations','institutions','profiles','internship_listings',
    'placement_requests','placement_change_requests','applications','placements',
    'logbook_entries','logbook_reviews','student_skills','skill_endorsements',
    'coordinator_visits','notifications','events','resources','faqs','templates',
    'news','testimonials','site_pages','site_settings','enquiries',
    'support_conversations','support_messages','content_reports','audit_logs',
    'weekly_email_subscriptions','profile_files','logbook_attachments','assessments'
  )
LIMIT 1;

-- 6. Function owner, SECURITY DEFINER flag, fixed search_path, ACL and definition.
SELECT p.oid::regprocedure::text AS signature,
       r.rolname AS owner,
       p.prosecdef AS security_definer,
       p.proconfig AS function_settings,
       p.proacl AS function_acl,
       pg_get_functiondef(p.oid) AS definition
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
JOIN pg_roles r ON r.oid = p.proowner
WHERE n.nspname = 'public'
  AND p.proname IN (
    'set_updated_at','is_platform_admin','is_active_user','handle_new_user',
    'protect_profile_privileges','jsonb_object_key_count'
  )
ORDER BY p.proname, p.oid::regprocedure::text
LIMIT 30;

-- 7. Auth trigger: exactly one reviewed on_auth_user_created trigger should point
-- to public.handle_new_user; compare all triggers against saved preflight output.
SELECT t.tgname AS trigger_name,
       t.tgenabled::text AS enabled_state,
       pg_get_triggerdef(t.oid) AS trigger_definition,
       p.oid::regprocedure::text AS function_signature
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_proc p ON p.oid = t.tgfoid
WHERE n.nspname = 'auth' AND c.relname = 'users' AND NOT t.tgisinternal
ORDER BY t.tgname
LIMIT 50;

-- 8. Phase 2 grants. Expect four authenticated table privileges on all 31
-- application tables in this intermediate Phase 2 state; this is deliberately
-- a stop-before-traffic state until the separate Phase 3 release is approved.
SELECT grantee, table_name, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND grantee IN ('anon','authenticated')
  AND table_name IN (
    'organizations','institutions','profiles','internship_listings',
    'placement_requests','placement_change_requests','applications','placements',
    'logbook_entries','logbook_reviews','student_skills','skill_endorsements',
    'coordinator_visits','notifications','events','resources','faqs','templates',
    'news','testimonials','site_pages','site_settings','enquiries',
    'support_conversations','support_messages','content_reports','audit_logs',
    'weekly_email_subscriptions','profile_files','logbook_attachments','assessments'
  )
ORDER BY grantee, table_name, privilege_type
LIMIT 200;

-- 9. Public projection views must remain security_invoker.
SELECT c.relname AS view_name,
       c.reloptions AS view_options,
       pg_get_viewdef(c.oid, true) AS view_definition
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'v'
  AND c.relname IN (
    'public_organizations','public_institutions','public_internship_listings',
    'public_site_pages','public_events'
  )
ORDER BY c.relname
LIMIT 10;

-- 10. Index inventory and definitions. Expect all 33 reviewed names.
SELECT schemaname, tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname IN (
    'one_published_site_settings','organizations_status_region_idx',
    'institutions_status_region_idx','profiles_role_status_created_idx',
    'profiles_organization_status_idx','profiles_institution_status_idx',
    'profiles_directory_visible_idx','listings_public_filter_idx',
    'listings_organization_status_idx','listings_deadline_idx',
    'placement_requests_org_status_idx','change_requests_listing_status_idx',
    'applications_student_status_idx','applications_listing_status_idx',
    'placements_student_status_idx','placements_org_status_idx',
    'placements_supervisor_status_idx','placements_institution_status_idx',
    'logbook_placement_week_idx','logbook_student_created_idx',
    'logbook_status_submitted_idx','skills_student_idx','endorsements_placement_idx',
    'visits_institution_date_idx','notifications_recipient_idx',
    'content_reports_status_idx','support_host_updated_idx',
    'support_messages_conversation_idx','audit_target_created_idx',
    'audit_actor_created_idx','files_profile_kind_idx','attachments_entry_idx',
    'assessments_student_status_idx'
  )
ORDER BY indexname
LIMIT 40;

-- 11. Constraint inventory for all 31 Phase 2 application tables.
SELECT table_name, constraint_name, constraint_type
FROM information_schema.table_constraints
WHERE table_schema = 'public'
  AND table_name IN (
    'organizations','institutions','profiles','internship_listings',
    'placement_requests','placement_change_requests','applications','placements',
    'logbook_entries','logbook_reviews','student_skills','skill_endorsements',
    'coordinator_visits','notifications','events','resources','faqs','templates',
    'news','testimonials','site_pages','site_settings','enquiries',
    'support_conversations','support_messages','content_reports','audit_logs',
    'weekly_email_subscriptions','profile_files','logbook_attachments','assessments'
  )
ORDER BY table_name, constraint_name
LIMIT 300;

-- 12. Auth and public non-internal trigger inventory, including definitions.
SELECT n.nspname AS schema_name,
       c.relname AS table_name,
       t.tgname AS trigger_name,
       t.tgenabled::text AS enabled_state,
       pg_get_triggerdef(t.oid) AS trigger_definition,
       p.oid::regprocedure::text AS function_signature
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_proc p ON p.oid = t.tgfoid
WHERE (n.nspname = 'public' OR (n.nspname = 'auth' AND c.relname = 'users'))
  AND NOT t.tgisinternal
ORDER BY n.nspname, c.relname, t.tgname
LIMIT 300;

-- 13. Public function signature, owner, SECURITY DEFINER, path and ACL inventory.
SELECT p.oid::regprocedure::text AS signature,
       r.rolname AS owner,
       p.prosecdef AS security_definer,
       p.proconfig AS function_settings,
       p.proacl AS function_acl
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
JOIN pg_roles r ON r.oid = p.proowner
WHERE n.nspname = 'public'
ORDER BY p.proname, p.oid::regprocedure::text
LIMIT 300;

-- 14. Confirm all 27 legacy relations remain present with RLS enabled.
SELECT n.nspname AS schema_name,
       c.relname AS relation_name,
       c.relkind::text AS relation_kind,
       c.relrowsecurity AS rls_enabled,
       c.relforcerowsecurity AS rls_forced,
       pg_get_userbyid(c.relowner) AS owner
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'phase1_legacy'
  AND c.relname IN (
    'admin_accounts','applications','assessments','audit_logs','content_items',
    'content_reports','coordinator_visits','enquiries','event_saves',
    'host_placement_change_requests','institutions','internships','logbook_entries',
    'newsletter_subscriptions','notification_reads','notifications','organizations',
    'placement_requests','placements','private_documents','profiles','site_pages',
    'site_settings','skill_endorsements','student_skills','support_conversations',
    'support_messages'
  )
ORDER BY c.relname
LIMIT 40;

-- 11. Auth aggregate counts/provider names only and storage bucket metadata.
SELECT (SELECT count(*) FROM auth.users) AS auth_user_count,
       (SELECT count(*) FROM auth.identities) AS auth_identity_count
LIMIT 1;

SELECT provider, count(*) AS identity_count
FROM auth.identities
GROUP BY provider
ORDER BY provider
LIMIT 30;

SELECT id, name, public
FROM storage.buckets
ORDER BY id
LIMIT 100;

-- 12. Do not change migration_control: report only current RLS flags.
SELECT n.nspname AS schema_name,
       c.relname AS relation_name,
       c.relrowsecurity AS rls_enabled,
       c.relforcerowsecurity AS rls_forced,
       pg_get_userbyid(c.relowner) AS owner
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'migration_control'
  AND c.relname IN ('firestore_import_runs','firestore_import_ledger')
ORDER BY c.relname
LIMIT 10;
