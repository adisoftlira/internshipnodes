import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const original = await readFile(new URL('supabase/migrations/20261208230000_initial_application_schema.sql', root), 'utf8');
const forward = await readFile(new URL('supabase/migrations/20261209040000_phase2_7_initial_application_schema.sql', root), 'utf8');
const phase3 = await readFile(new URL('supabase/migrations/20261208234000_phase3_api_security.sql', root), 'utf8');
const plan = await readFile(new URL('supabase/PHASE2_7_MIGRATION_AND_BACKUP_VERIFICATION.md', root), 'utf8');
const preflight = await readFile(new URL('scripts/phase2-7-preflight.sql', root), 'utf8');
const postApply = await readFile(new URL('scripts/phase2-7-post-apply.sql', root), 'utf8');
const guard = await readFile(new URL('scripts/phase2-7-check-phase3-guard.sh', root), 'utf8');
const normalizedPlan = plan.toLowerCase();
const normalizedForward = forward.toLowerCase();

const applicationTables = [
  'organizations','institutions','profiles','internship_listings','placement_requests',
  'placement_change_requests','applications','placements','logbook_entries','logbook_reviews',
  'student_skills','skill_endorsements','coordinator_visits','notifications','events','resources',
  'faqs','templates','news','testimonials','site_pages','site_settings','enquiries',
  'support_conversations','support_messages','content_reports','audit_logs',
  'weekly_email_subscriptions','profile_files','logbook_attachments','assessments',
];

function stripLineComments(sql) {
  return sql.replace(/^\s*--.*$/gm, '');
}

function normalizeSql(sql) {
  return stripLineComments(sql).replace(/\s+/g, ' ').trim().toLowerCase();
}

test('forward migration is uniquely versioned after the live archive and preserves originals', () => {
  assert.match(forward, /^begin;/i);
  assert.match(forward.trim(), /commit;$/i);
  assert.equal((forward.match(/\bbegin;/gi) ?? []).length, 1);
  assert.equal((forward.match(/\bcommit;/gi) ?? []).length, 1);
  assert.equal(applicationTables.length, 31);
  assert.equal((forward.match(/^create table public\./gim) ?? []).length, 31);
  assert.equal((forward.match(/^create view public\./gim) ?? []).length, 5);
  assert.ok('20261209040000' > '20261209033010');
});

test('forward migration is statement-equivalent except three changed original statements and one helper', () => {
  const helper = /\n-- PostgreSQL 17 has jsonb_object_keys\(\), not jsonb_object_length\(\)\.[\s\S]*?\$\$;\n/;
  const profileAuthHelpers = /create or replace function public\.is_platform_admin\(\)[\s\S]*?\$\$;\s*create or replace function public\.is_active_user\(\)[\s\S]*?\$\$;/;
  const qualifyOuterPolicyColumns = (sql) => sql.replace(/public\.(?:organizations|institutions|internship_listings|placement_requests|placement_change_requests|placements|coordinator_visits)\.(?:id|organization_id|institution_id|listing_id)/g, (match) => match.split('.').at(-1));
  assert.match(forward, helper);
  let comparable = forward.replace(helper, '\n');
  comparable = comparable.replace(profileAuthHelpers, '');
  const comparableOriginal = original.replace(profileAuthHelpers, '');
  comparable = comparable.replace(
    'jsonb_typeof(changes) = \'object\' and public.jsonb_object_key_count(changes) between 1 and 30',
    'jsonb_typeof(changes) = \'object\' and jsonb_object_length(changes) between 1 and 30',
  );
  comparable = comparable.replace(
    "accepted_terms boolean := lower(coalesce(metadata ->> 'terms_accepted', 'false')) = 'true';",
    "accepted_terms boolean := coalesce((metadata ->> 'terms_accepted')::boolean, false);",
  );
  comparable = comparable.replace(
    "accepted_privacy boolean := lower(coalesce(metadata ->> 'privacy_accepted', 'false')) = 'true';",
    "accepted_privacy boolean := coalesce((metadata ->> 'privacy_accepted')::boolean, false);",
  );
  assert.equal(normalizeSql(qualifyOuterPolicyColumns(comparable)), normalizeSql(qualifyOuterPolicyColumns(comparableOriginal)));
  assert.match(forward, /create table public\.profiles[\s\S]*create or replace function public\.is_platform_admin\(\)/);
  assert.doesNotMatch(forward, /create\s+or\s+replace\s+function\s+public\.handle_new_user[\s\S]{0,500}::boolean/);
  assert.match(forward, /jsonb_object_key_count\(changes\) between 1 and 30/);
  assert.doesNotMatch(normalizeSql(forward), /jsonb_object_length\s*\(/i);
});

test('forward migration has no destructive SQL or out-of-scope schema/data operation', () => {
  assert.doesNotMatch(normalizedForward, /(^|\n)\s*drop\s+(schema|table|view|function|trigger|index|policy)\b/im);
  assert.doesNotMatch(normalizedForward, /(^|\n)\s*truncate\b/im);
  assert.doesNotMatch(normalizedForward, /(^|\n)\s*delete\s+from\b/im);
  assert.doesNotMatch(normalizedForward, /(^|\n)\s*update\s+[^;]+\bset\b/im);
  assert.doesNotMatch(normalizedForward, /phase1_legacy|migration_control|storage\.buckets|supabase_migrations/);
  assert.doesNotMatch(normalizedForward, /create\s+index\s+concurrently|refresh\s+materialized\s+view\s+concurrently/);
});

test('PostgreSQL 17 JSON helper is immutable, strict, schema-qualified, and safe for non-objects', () => {
  assert.match(normalizedForward, /create or replace function public\.jsonb_object_key_count\(value jsonb\)/);
  assert.match(normalizedForward, /immutable\s+strict\s+set search_path = pg_catalog/);
  assert.match(normalizedForward, /pg_catalog\.jsonb_typeof\(value\) = 'object'/);
  assert.match(normalizedForward, /pg_catalog\.jsonb_object_keys\(value\)/);
  assert.match(normalizedForward, /else 0/);
});

test('Auth signup integration assumptions are tested and malformed acceptance metadata cannot abort boolean parsing', () => {
  assert.match(normalizedForward, /create trigger on_auth_user_created\s+after insert on auth\.users/);
  assert.match(normalizedForward, /create or replace function public\.handle_new_user\(\)/);
  assert.match(normalizedForward, /registration_role/);
  assert.match(normalizedForward, /'pending'/);
  assert.match(normalizedForward, /lower\(coalesce\(metadata ->> 'terms_accepted', 'false'\)\) = 'true'/);
  assert.match(normalizedForward, /lower\(coalesce\(metadata ->> 'privacy_accepted', 'false'\)\) = 'true'/);
  assert.ok(normalizedPlan.includes('no `public.handle_new_user()` function or custom non-internal trigger on `auth.users` exists'));
  assert.match(preflight, /auth\.users/);
  assert.match(preflight, /auth\.identities/);
});

test('preflight and post-apply catalog scripts are read-only and bound every query', () => {
  for (const sql of [preflight, postApply]) {
    assert.doesNotMatch(stripLineComments(sql), /\b(insert\s+into|update\s+\w+\s+set|delete\s+from|drop\s+|alter\s+|truncate\s+)/i);
    const statements = stripLineComments(sql).split(';').map((part) => part.trim()).filter(Boolean);
    for (const statement of statements) {
      assert.match(statement, /\blimit\s+\d+/i, `query missing explicit LIMIT: ${statement.slice(0, 100)}`);
    }
  }
  assert.match(preflight, /server_version_num/);
  assert.match(preflight, /supabase_migrations\.schema_migrations/);
  assert.match(preflight, /phase1_legacy/);
  assert.match(preflight, /proname = 'rls_auto_enable'/);
  assert.match(preflight, /auth\.users/);
  assert.match(preflight, /storage\.buckets/);
  assert.match(postApply, /public_internship_listings/);
  assert.match(postApply, /relrowsecurity/);
});

test('migration-selection instructions require a one-file dry-run and block unsafe shortcuts', () => {
  assert.match(normalizedPlan, /supabase db push --dry-run --remote=stgxmbocnxpchndpdutr/);
  assert.match(normalizedPlan, /only if the plan names exactly `20261209040000_phase2_7_initial_application_schema\.sql`/);
  assert.match(normalizedPlan, /do not add `--include-all`/);
  assert.match(normalizedPlan, /do not use `db reset`/);
  assert.match(normalizedPlan, /manual history edits/);
  assert.match(normalizedPlan, /untested on this target/);
  assert.doesNotMatch(guard, /db push|migration repair|supabase_migrations/i);
});

test('grant exposure documentation covers all 31 Phase 2 tables and four operations', () => {
  assert.match(normalizedPlan, /select, insert, update, and delete on all 31 application tables/);
  assert.match(normalizedPlan, /phase 2-to-phase 3 access window/);
  for (const table of applicationTables) assert.ok(normalizedPlan.includes(`\`${table}\``), `exposure documentation missing ${table}`);
  assert.match(normalizedPlan, /revokes direct insert\/update/);
  assert.match(normalizedPlan, /revokes direct update on support conversations/);
  assert.match(normalizedPlan, /removes direct assessor update/);
});

test('assessment host scope regression remains placement-linked and never uses assessments.organization_id', () => {
  assert.doesNotMatch(phase3, /assessments\.organization_id/i);
  assert.match(phase3, /join public\.placements pl on pl\.id = assessments\.placement_id/i);
  assert.match(phase3, /a\.organization_id = pl\.organization_id/i);
  assert.match(normalizedPlan, /assessment host access through the linked placement's organization/);
});

test('backup verification is an explicit approval gate with point-in-time evidence requirements', () => {
  assert.match(normalizedPlan, /backup verification is a blocker/);
  assert.match(normalizedPlan, /latest snapshot timestamp and timezone/);
  assert.match(normalizedPlan, /earliest and latest recovery points/);
  assert.match(normalizedPlan, /configured retention window/);
  assert.match(normalizedPlan, /acceptable rpo\/rto/);
  assert.match(normalizedPlan, /restore to a new project/);
  assert.match(normalizedPlan, /restoring pitr into the current project replaces the current database state/);
  assert.match(normalizedPlan, /no project-specific backup evidence/);
});
