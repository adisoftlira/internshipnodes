import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const migrationPath = new URL('../supabase/migrations/20261208230000_initial_application_schema.sql', import.meta.url);
const sql = await readFile(migrationPath, 'utf8');
const normalized = sql.toLowerCase();

const tables = [...sql.matchAll(/create table public\.([a-z0-9_]+)/g)].map((match) => match[1]);
const dynamicRlsTables = ['profiles', 'organizations', 'institutions', 'internship_listings', 'placement_requests', 'placement_change_requests', 'applications', 'placements', 'logbook_entries', 'logbook_reviews', 'student_skills', 'skill_endorsements', 'coordinator_visits', 'notifications', 'events', 'resources', 'faqs', 'templates', 'news', 'testimonials', 'site_pages', 'site_settings', 'enquiries', 'support_conversations', 'support_messages', 'content_reports', 'audit_logs', 'weekly_email_subscriptions', 'profile_files', 'logbook_attachments', 'assessments'];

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
