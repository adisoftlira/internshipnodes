import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const migration = await readFile(new URL('supabase/migrations/20261214100000_phase4_production_readiness.sql', root), 'utf8');
const api = await readFile(new URL('supabase/functions/app-api/index.ts', root), 'utf8');
const page = await readFile(new URL('src/components/NotificationBell.tsx', root), 'utf8');
const workflow = await readFile(new URL('.github/workflows/firebase-hosting-merge.yml', root), 'utf8');
const migrationWorkflow = await readFile(new URL('.github/workflows/apply-supabase-migrations.yml', root), 'utf8');
const packageJson = await readFile(new URL('package.json', root), 'utf8');
const contains = (source, pattern, message) => assert.match(source, pattern, message);

test('Phase 4 adds scoped notification preferences and delivery state', () => {
  contains(migration, /create table if not exists public\.notification_preferences/, 'preferences table missing');
  contains(migration, /profile_id uuid primary key references public\.profiles/, 'preferences must be account scoped');
  contains(migration, /notification_deliveries/, 'delivery tracking missing');
  contains(migration, /notification_preferences_owner_select[\s\S]*profile_id = auth\.uid\(\)/, 'preference reads must be owner scoped');
  contains(migration, /unique index if not exists notifications_recipient_dedupe_idx/, 'notification dedupe index missing');
});

test('Phase 4 protects approved logbook records and adds scale-oriented indexes', () => {
  contains(migration, /prevent_approved_logbook_mutation/, 'approved record guard missing');
  contains(migration, /logbook_daily_approved_guard/, 'daily record guard missing');
  contains(migration, /logbook_weekly_approved_guard/, 'weekly record guard missing');
  contains(migration, /placements_institution_status_dates_idx/, 'placement scope index missing');
  contains(migration, /logbook_entries_placement_status_submitted_idx/, 'logbook query index missing');
  contains(migration, /assessments_due_status_idx/, 'assessment due-date index missing');
});

test('Phase 4 provides controlled integration and bulk-exchange contracts without storing credentials', () => {
  contains(migration, /create table if not exists public\.integration_endpoints/, 'integration endpoint contract missing');
  contains(migration, /endpoint_url text not null check \(endpoint_url ~ '\^https:/, 'integration endpoints must require HTTPS');
  contains(migration, /secret_hash text not null/, 'integration secrets must be represented as hashes');
  contains(migration, /create table if not exists public\.data_exchange_jobs/, 'bulk exchange job tracking missing');
  assert.doesNotMatch(migration, /secret_key text|api_key text|private_key text/i, 'raw integration credentials must not be stored');
});

test('API rate limiting and notification preference APIs are server-side and authenticated', () => {
  contains(api, /RATE_LIMITS = \{ anonymous: 60, authenticated: 120 \}/, 'rate-limit policy missing');
  contains(api, /enforceRateLimit\(request, actor, action\)/, 'rate limiting is not on the request path');
  contains(api, /case 'getMyNotificationPreferences'/, 'preference read action missing');
  contains(api, /case 'updateMyNotificationPreferences'/, 'preference update action missing');
  contains(api, /eq\('profile_id', actor!\.id\)/, 'preference access must be account scoped');
  contains(api, /notification_deliveries.*upsert|from\('notification_deliveries'\)/, 'delivery tracking is not recorded');
  assert.doesNotMatch(api, /VITE_|SUPABASE_SERVICE_ROLE_KEY.*browser/i);
});

test('notification UI exposes both channels and explains provider dependency', () => {
  contains(page, /In-app notifications/, 'in-app preference missing');
  contains(page, /Email notifications/, 'email preference missing');
  contains(page, /institution-approved provider configuration/, 'email provider dependency must be explicit');
});

test('production workflow verifies Phase 4 before deployment', () => {
  contains(workflow, /pnpm test:all/, 'the full test suite must run before deployment');
  contains(packageJson, /"test:all":\s*"[^"]*pnpm test:phase4/, 'test:all must include the Phase 4 suite');
  contains(workflow, /SUPABASE_DB_URL/, 'deployment must require a database URL for live schema verification');
  contains(workflow, /scripts\/verify-production-schema\.sh/, 'deployment must run the live schema verifier');
  assert.doesNotMatch(workflow, /SUPABASE_PHASE[234]_MIGRATION_APPLIED/, 'manual migration variables must not be the deployment proof');
});

test('controlled migration workflow includes the pending sequence and recovery gate', () => {
  contains(migrationWorkflow, /recovery_confirmed/, 'production DDL must require recovery confirmation');
  contains(migrationWorkflow, /20261213090000_phase2_university_supervision_assessment\.sql/, 'Phase 2 migration must be in the controlled release set');
  contains(migrationWorkflow, /20261214100000_phase4_production_readiness\.sql/, 'Phase 4 migration must be in the controlled release set');
  contains(migrationWorkflow, /20261215120000_media_format_support\.sql/, 'media-format migration must be in the controlled release set');
  contains(migrationWorkflow, /20261224180000_student_service_requests\.sql/, 'student service request migration must be in the controlled release set');
  contains(migrationWorkflow, /scripts\/verify-production-schema\.sh/, 'migration workflow must verify the live catalog after push');
  assert.ok(migrationWorkflow.indexOf('20261213090000_phase2_university_supervision_assessment.sql') < migrationWorkflow.indexOf('20261214100000_phase4_production_readiness.sql'));
});
