import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const migrationPath = new URL('../supabase/migrations/20261209034000_initial_application_schema.sql', import.meta.url);
const sql = await readFile(migrationPath, 'utf8');
const normalized = sql.toLowerCase();
const archivePath = new URL('../supabase/migrations/20261209033010_archive_phase1_legacy_schema.sql', import.meta.url);
const archiveSql = await readFile(archivePath, 'utf8');
const archiveNormalized = archiveSql.toLowerCase();

const tables = [...sql.matchAll(/create table public\.([a-z0-9_]+)/g)].map((match) => match[1]);
const dynamicRlsTables = ['profiles', 'organizations', 'institutions', 'internship_listings', 'placement_requests', 'placement_change_requests', 'applications', 'placements', 'logbook_entries', 'logbook_reviews', 'student_skills', 'skill_endorsements', 'coordinator_visits', 'notifications', 'events', 'resources', 'faqs', 'templates', 'news', 'testimonials', 'site_pages', 'site_settings', 'enquiries', 'support_conversations', 'support_messages', 'content_reports', 'audit_logs', 'weekly_email_subscriptions', 'profile_files', 'logbook_attachments', 'assessments'];
const legacyTables = ['admin_accounts', 'profiles', 'organizations', 'institutions', 'placement_requests', 'internships', 'applications', 'placements', 'logbook_entries', 'assessments', 'content_items', 'site_pages', 'site_settings', 'newsletter_subscriptions', 'event_saves', 'student_skills', 'skill_endorsements', 'notifications', 'notification_reads', 'audit_logs', 'coordinator_visits', 'content_reports', 'support_conversations', 'support_messages', 'host_placement_change_requests', 'enquiries', 'private_documents'];

test('the migration has the expected fresh application entities', () => {
  assert.deepEqual([...new Set(tables)].sort(), [...new Set(dynamicRlsTables)].sort());
  assert.match(normalized, /execute format\('alter table public\.%i enable row level security'/);
  for (const table of dynamicRlsTables) assert.ok(sql.includes(`'${table}'`), table);
});

test('no unrestricted true policy remains', () => {
  assert.doesNotMatch(normalized, /using\s*\(\s*true\s*\)/);
  assert.doesNotMatch(normalized, /with check\s*\(\s*true\s*\)/);
});

test('auth bootstrap and privilege protections are present', () => {
  assert.ok(sql.includes('create or replace function public.handle_new_user()'));
  assert.ok(sql.includes('create trigger on_auth_user_created'));
  assert.ok(sql.includes("role in ('student', 'hostSupervisor', 'universityCoordinator', 'platformAdmin')"));
  assert.ok(sql.includes("'pending'"));
  assert.ok(sql.includes("auth.role() <> 'service_role'"));
  assert.ok(sql.includes('create trigger protect_profile_privileges'));
});

test('profile-dependent authorization helpers are declared after profiles', () => {
  const profilesDefinition = normalized.indexOf('create table public.profiles');
  assert.ok(profilesDefinition >= 0);
  assert.ok(normalized.indexOf('create or replace function public.is_platform_admin()') > profilesDefinition);
  assert.ok(normalized.indexOf('create or replace function public.is_active_user()') > profilesDefinition);
});

test('JSONB change objects use a defined immutable key-count helper', () => {
  assert.match(normalized, /create or replace function public\.jsonb_object_key_count\(value jsonb\)/);
  assert.match(normalized, /immutable[\s\S]*set search_path = pg_catalog/);
  assert.match(normalized, /public\.jsonb_object_key_count\(changes\) between 1 and 30/);
  assert.doesNotMatch(normalized, /jsonb_object_length\s*\(/);
});

test('public projections do not expose private application records', () => {
  assert.ok(sql.includes('create view public.public_internship_listings'));
  assert.ok(sql.includes('create view public.public_organizations'));
  assert.ok(sql.includes('create view public.public_institutions'));
  assert.ok(sql.includes('create view public.public_site_pages'));
  assert.ok(sql.includes('create view public.public_events'));
  assert.doesNotMatch(sql, /grant select on public\.applications to anon/);
  assert.doesNotMatch(sql, /grant select on public\.placements to anon/);
  assert.doesNotMatch(sql, /grant select on public\.profile_files to anon/);
});

test('host publication and student privacy boundaries are explicit', () => {
  assert.match(sql, /placement_requests_owner_insert/);
  assert.match(sql, /change_requests_owner_insert/);
  assert.match(sql, /listings_admin_insert/);
  assert.match(sql, /applications_owner_or_related_select/);
  assert.match(sql, /applications_student_insert/);
  assert.match(sql, /applications_admin_update/);
});

test('anonymous access is limited to intended public submissions', () => {
  assert.match(sql, /enquiries_public_insert on public\.enquiries for insert to anon, authenticated/);
  assert.match(sql, /reports_public_insert on public\.content_reports for insert to anon, authenticated/);
  assert.match(sql, /subscriptions_public_insert on public\.weekly_email_subscriptions for insert to anon, authenticated/);
  assert.doesNotMatch(sql, /subscriptions_public_update/);
  assert.doesNotMatch(sql, /grant update on public\.weekly_email_subscriptions to anon/);
});

test('legacy archive locks and refuses any populated table before moving it', () => {
  assert.match(archiveNormalized, /create schema phase1_legacy/);
  assert.match(archiveNormalized, /lock table[\s\S]*in access exclusive mode/);
  assert.match(archiveNormalized, /select exists \(select 1 from public\.%i limit 1\)/);
  assert.match(archiveNormalized, /if has_rows then[\s\S]*raise exception/);
  assert.match(archiveNormalized, /alter table public\.%i set schema phase1_legacy/);
  for (const table of legacyTables) assert.ok(archiveSql.includes(`public.${table}`), table);
  assert.doesNotMatch(archiveNormalized, /\b(drop|truncate|delete)\s+(table|schema)\b/);
});

test('legacy archive removes public access and preserves the automatic RLS event trigger', () => {
  assert.match(archiveNormalized, /revoke all on schema phase1_legacy from public, anon, authenticated, service_role/);
  assert.match(archiveNormalized, /revoke all on all tables in schema phase1_legacy/);
  assert.match(archiveNormalized, /revoke all on all functions in schema phase1_legacy/);
  assert.match(archiveNormalized, /rls auto-enable event trigger[\s\S]*remains in public/);
  for (const routine of ['can_read_logbook_entry', 'can_read_placement', 'can_read_private_document', 'can_read_student_in_scope', 'current_institution_id', 'current_organization_id', 'current_profile_id', 'current_profile_role', 'current_profile_status', 'is_active_platform_admin', 'set_admin_accounts_updated_at']) {
    assert.match(archiveNormalized, new RegExp(`alter function public\\.${routine}\\(`));
  }
});
