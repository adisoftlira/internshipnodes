-- InternshipNodes Uganda Phase 2.7 preparation preflight.
-- READ ONLY: run in a read-only transaction with an authorized catalog-visible role.
-- Queries return catalog metadata or aggregate Auth counts only; no private user
-- fields or migration-control contents are selected. Every query has LIMIT.
-- Project ref/region/health, Auth settings, backups/PITR and GitHub variable must
-- also be checked through the Dashboard/MCP as described in the Phase 2.7 report.

-- 1. Database version; compare the project ref and region in Dashboard/MCP.
SELECT current_setting('server_version') AS server_version,
       current_setting('server_version_num') AS server_version_num,
       current_database() AS database_name,
       current_user AS connection_role
LIMIT 1;

-- 2. Migration history. Expect the three known rows before Phase 2.
SELECT version, name
FROM supabase_migrations.schema_migrations
ORDER BY version
LIMIT 100;

-- 3. Fresh Phase 2 tables/views must not already exist in public.
WITH expected(name) AS (
  SELECT unnest(ARRAY[
    'organizations','institutions','profiles','internship_listings',
    'placement_requests','placement_change_requests','applications','placements',
    'logbook_entries','logbook_reviews','student_skills','skill_endorsements',
    'coordinator_visits','notifications','events','resources','faqs','templates',
    'news','testimonials','site_pages','site_settings','enquiries',
    'support_conversations','support_messages','content_reports','audit_logs',
    'weekly_email_subscriptions','profile_files','logbook_attachments','assessments',
    'public_organizations','public_institutions','public_internship_listings',
    'public_site_pages','public_events'
  ])
)
SELECT e.name AS expected_name,
       c.relkind::text AS existing_kind,
       c.relrowsecurity AS rls_enabled,
       c.relforcerowsecurity AS rls_forced,
       pg_get_userbyid(c.relowner) AS owner
FROM expected e
JOIN pg_namespace n ON n.nspname = 'public'
JOIN pg_class c ON c.relnamespace = n.oid AND c.relname = e.name
ORDER BY e.name
LIMIT 100;

-- 4. Preserve all 27 legacy relation names, kinds, owners and RLS state.
WITH expected(name) AS (
  SELECT unnest(ARRAY[
    'admin_accounts','applications','assessments','audit_logs','content_items',
    'content_reports','coordinator_visits','enquiries','event_saves',
    'host_placement_change_requests','institutions','internships','logbook_entries',
    'newsletter_subscriptions','notification_reads','notifications','organizations',
    'placement_requests','placements','private_documents','profiles','site_pages',
    'site_settings','skill_endorsements','student_skills','support_conversations',
    'support_messages'
  ])
)
SELECT e.name AS expected_name,
       c.relname AS actual_name,
       c.relkind::text AS relation_kind,
       c.relrowsecurity AS rls_enabled,
       c.relforcerowsecurity AS rls_forced,
       pg_get_userbyid(c.relowner) AS owner
FROM expected e
LEFT JOIN pg_namespace n ON n.nspname = 'phase1_legacy'
LEFT JOIN pg_class c ON c.relnamespace = n.oid AND c.relname = e.name
ORDER BY e.name
LIMIT 50;

-- 5. Auth counts and provider names only; no personal fields are exported.
SELECT (SELECT count(*) FROM auth.users) AS auth_user_count,
       (SELECT count(*) FROM auth.identities) AS auth_identity_count
LIMIT 1;

SELECT provider, count(*) AS identity_count
FROM auth.identities
GROUP BY provider
ORDER BY provider
LIMIT 30;

-- 6. Review all non-internal Auth user triggers before adding the planned one.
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

-- 7. Planned helper function names must not collide; inspect current RLS helper.
WITH expected(name) AS (
  SELECT unnest(ARRAY[
    'set_updated_at','is_platform_admin','is_active_user','handle_new_user',
    'protect_profile_privileges','jsonb_object_key_count'
  ])
)
SELECT e.name AS expected_name,
       p.oid::regprocedure::text AS existing_signature,
       r.rolname AS owner,
       p.prosecdef AS security_definer,
       p.proconfig AS function_settings,
       p.proacl AS function_acl
FROM expected e
JOIN pg_namespace n ON n.nspname = 'public'
JOIN pg_proc p ON p.pronamespace = n.oid AND p.proname = e.name
JOIN pg_roles r ON r.oid = p.proowner
ORDER BY e.name, existing_signature
LIMIT 60;

SELECT p.oid::regprocedure::text AS signature,
       r.rolname AS owner,
       p.prosecdef AS security_definer,
       p.proconfig AS function_settings,
       p.proacl AS function_acl,
       pg_get_functiondef(p.oid) AS definition
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
JOIN pg_roles r ON r.oid = p.proowner
WHERE n.nspname = 'public' AND p.proname = 'rls_auto_enable'
LIMIT 10;

-- Event-trigger inventory and implementation references; no changes are made.
SELECT e.evtname AS event_trigger_name,
       e.evtevent::text AS event_name,
       e.evtenabled::text AS enabled_state,
       r.rolname AS owner,
       p.oid::regprocedure::text AS function_signature,
       p.proconfig AS function_settings,
       p.proacl AS function_acl
FROM pg_event_trigger e
JOIN pg_roles r ON r.oid = e.evtowner
JOIN pg_proc p ON p.oid = e.evtfoid
ORDER BY e.evtname
LIMIT 50;

-- 8. A Phase 2 policy must not already exist on any expected application table.
SELECT schemaname, tablename, policyname, cmd
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN (
    'organizations','institutions','profiles','internship_listings',
    'placement_requests','placement_change_requests','applications','placements',
    'logbook_entries','logbook_reviews','student_skills','skill_endorsements',
    'coordinator_visits','notifications','events','resources','faqs','templates',
    'news','testimonials','site_pages','site_settings','enquiries',
    'support_conversations','support_messages','content_reports','audit_logs',
    'weekly_email_subscriptions','profile_files','logbook_attachments','assessments'
  )
ORDER BY tablename, policyname
LIMIT 200;

-- Review any existing non-internal trigger in public for collisions or owners.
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
WHERE n.nspname = 'public' AND NOT t.tgisinternal
ORDER BY c.relname, t.tgname
LIMIT 200;

-- 9. Index names are schema-wide; any planned-name collision is a stop.
WITH expected(name) AS (
  SELECT unnest(ARRAY[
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
  ])
)
SELECT e.name AS planned_index_name,
       i.tablename AS existing_table,
       i.indexname AS existing_index_name,
       i.indexdef AS existing_definition
FROM expected e
JOIN pg_indexes i ON i.schemaname = 'public' AND i.indexname = e.name
ORDER BY e.name
LIMIT 50;

-- 10. Extension location and API-role schema privileges.
SELECT e.extname AS extension_name,
       n.nspname AS extension_schema,
       e.extversion AS extension_version
FROM pg_extension e
JOIN pg_namespace n ON n.oid = e.extnamespace
WHERE e.extname IN ('pgcrypto','uuid-ossp')
ORDER BY e.extname
LIMIT 10;

SELECT n.nspname AS schema_name,
       r.rolname AS role_name,
       pg_get_userbyid(n.nspowner) AS schema_owner,
       has_schema_privilege(r.oid,n.oid,'USAGE') AS has_usage,
       has_schema_privilege(r.oid,n.oid,'CREATE') AS has_create
FROM pg_namespace n
CROSS JOIN pg_roles r
WHERE n.nspname IN ('public','auth','phase1_legacy','migration_control')
  AND r.rolname IN ('anon','authenticated','service_role','postgres')
ORDER BY n.nspname,r.rolname
LIMIT 40;

-- 11. Storage bucket metadata only. Do not query stored object contents.
SELECT id, name, public
FROM storage.buckets
ORDER BY id
LIMIT 100;

-- 12. Do not alter migration_control; report the current RLS flags only.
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
