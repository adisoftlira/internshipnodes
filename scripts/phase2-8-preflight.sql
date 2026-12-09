-- InternshipNodes Uganda Phase 2.8 approval-gate preflight.
-- READ ONLY. Run in a read-only transaction with a catalog-visible role.
-- This script does not verify Dashboard-only project ref/region/health, backup/PITR,
-- GitHub variables, provider settings, or scheduled consumers. Capture those through
-- the authorized provider/GitHub interfaces and attach the redacted evidence.

-- 1. PostgreSQL identity and version. Compare project ref, region, and health separately.
SELECT current_setting('server_version') AS server_version,
       current_setting('server_version_num') AS server_version_num,
       current_database() AS database_name,
       current_user AS connection_role
LIMIT 1;

-- 2. Exact known remote history before Phase 2. The result must be exactly three rows.
WITH expected(version, name) AS (
  VALUES
    ('20261208095341','phase3_schema_foundation_202612080001'),
    ('20261208100556','phase3_firestore_import_control'),
    ('20261209033010','archive_phase1_legacy_schema')
), actual AS (
  SELECT version, name FROM supabase_migrations.schema_migrations
)
SELECT 'expected_missing_or_mismatched' AS result,
       e.version, e.name,
       a.name AS actual_name
FROM expected e
LEFT JOIN actual a ON a.version = e.version AND a.name = e.name
WHERE a.version IS NULL
UNION ALL
SELECT 'unexpected_history_row', a.version, a.name, NULL
FROM actual a
LEFT JOIN expected e ON e.version = a.version AND e.name = a.name
WHERE e.version IS NULL
ORDER BY result, version
LIMIT 20;

-- 3. Every proposed Phase 2 relation must be absent before application.
WITH expected(name, kind) AS (
  SELECT name, 'table' FROM unnest(ARRAY[
    'organizations','institutions','profiles','internship_listings','placement_requests',
    'placement_change_requests','applications','placements','logbook_entries','logbook_reviews',
    'student_skills','skill_endorsements','coordinator_visits','notifications','events',
    'resources','faqs','templates','news','testimonials','site_pages','site_settings','enquiries',
    'support_conversations','support_messages','content_reports','audit_logs',
    'weekly_email_subscriptions','profile_files','logbook_attachments','assessments'
  ]) AS x(name)
  UNION ALL
  SELECT name, 'view' FROM unnest(ARRAY[
    'public_organizations','public_institutions','public_internship_listings',
    'public_site_pages','public_events'
  ]) AS x(name)
)
SELECT e.kind, e.name, c.relkind::text AS existing_kind,
       c.relrowsecurity AS existing_rls, pg_get_userbyid(c.relowner) AS owner
FROM expected e
LEFT JOIN pg_class c ON c.relnamespace = 'public'::regnamespace AND c.relname = e.name
WHERE c.oid IS NOT NULL
ORDER BY e.kind, e.name
LIMIT 50;

-- 4. Preserve all 27 legacy relations and their RLS state. Any missing row is a stop.
WITH expected(name) AS (SELECT unnest(ARRAY[
  'admin_accounts','applications','assessments','audit_logs','content_items','content_reports',
  'coordinator_visits','enquiries','event_saves','host_placement_change_requests','institutions',
  'internships','logbook_entries','newsletter_subscriptions','notification_reads','notifications',
  'organizations','placement_requests','placements','private_documents','profiles','site_pages',
  'site_settings','skill_endorsements','student_skills','support_conversations','support_messages'
]))
SELECT e.name, c.relkind::text AS relation_kind, c.relrowsecurity, c.relforcerowsecurity,
       pg_get_userbyid(c.relowner) AS owner
FROM expected e
LEFT JOIN pg_class c ON c.relnamespace = 'phase1_legacy'::regnamespace AND c.relname = e.name
ORDER BY e.name
LIMIT 40;

-- 5. Auth aggregates and provider names only; do not export user fields.
SELECT (SELECT count(*) FROM auth.users) AS auth_user_count,
       (SELECT count(*) FROM auth.identities) AS auth_identity_count
LIMIT 1;
SELECT provider, count(*) AS identity_count
FROM auth.identities
GROUP BY provider ORDER BY provider
LIMIT 30;

-- 6. Existing Auth triggers, public triggers, and planned helper collisions.
SELECT t.tgname, t.tgenabled::text AS enabled_state, pg_get_triggerdef(t.oid) AS definition,
       p.oid::regprocedure::text AS function_signature
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_proc p ON p.oid = t.tgfoid
WHERE n.nspname = 'auth' AND c.relname = 'users' AND NOT t.tgisinternal
ORDER BY t.tgname
LIMIT 50;
SELECT n.nspname, c.relname, t.tgname, pg_get_triggerdef(t.oid) AS definition,
       p.oid::regprocedure::text AS function_signature
FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_proc p ON p.oid = t.tgfoid
WHERE n.nspname = 'public' AND NOT t.tgisinternal
ORDER BY c.relname, t.tgname
LIMIT 200;

WITH expected(name) AS (SELECT unnest(ARRAY[
  'set_updated_at','is_platform_admin','is_active_user','handle_new_user',
  'protect_profile_privileges','jsonb_object_key_count'
]))
SELECT e.name, p.oid::regprocedure::text AS existing_signature,
       r.rolname AS owner, p.prosecdef, p.proconfig, p.proacl
FROM expected e LEFT JOIN pg_proc p
  ON p.pronamespace = 'public'::regnamespace AND p.proname = e.name
LEFT JOIN pg_roles r ON r.oid = p.proowner
ORDER BY e.name, existing_signature
LIMIT 60;

SELECT grantee, table_name, privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND grantee IN ('anon','authenticated','service_role')
ORDER BY grantee, table_name, privilege_type
LIMIT 300;

-- 7. Preserve provider RLS helper/event-trigger state; do not alter it.
SELECT p.oid::regprocedure::text AS signature, r.rolname AS owner, p.prosecdef,
       p.proconfig, p.proacl, pg_get_functiondef(p.oid) AS definition
FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner
WHERE p.pronamespace = 'public'::regnamespace AND p.proname = 'rls_auto_enable'
LIMIT 10;
SELECT e.evtname, e.evtevent::text, e.evtenabled::text, r.rolname AS owner,
       p.oid::regprocedure::text AS function_signature, p.proconfig, p.proacl
FROM pg_event_trigger e JOIN pg_roles r ON r.oid = e.evtowner JOIN pg_proc p ON p.oid = e.evtefoid
ORDER BY e.evtname
LIMIT 50;

-- 8. Storage and migration-control preservation metadata only.
SELECT id, name, public FROM storage.buckets ORDER BY id LIMIT 100;
SELECT n.nspname, c.relname, c.relrowsecurity, c.relforcerowsecurity,
       pg_get_userbyid(c.relowner) AS owner
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'migration_control'
  AND c.relname IN ('firestore_import_runs','firestore_import_ledger')
ORDER BY c.relname
LIMIT 10;

-- 9. Dashboard/provider evidence and GitHub guard are deliberately external gates:
-- project ref=stgxmbocnxpchndpdutr; region=eu-west-1; health=ACTIVE_HEALTHY;
-- PostgreSQL major must match the approved evidence; guard must be exactly false;
-- backup/PITR identifier, recovery points, retention, restore test, RPO/RTO required.
