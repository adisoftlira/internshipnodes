import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '..');
const migration = fs.readFileSync(
  path.join(root, 'supabase/migrations/20261209040000_phase2_7_initial_application_schema.sql'),
  'utf8',
);
const report = fs.readFileSync(path.join(root, 'supabase/SCHEMA_RECONCILIATION.md'), 'utf8');

const workflowTables = [
  'organizations',
  'institutions',
  'profiles',
  'internship_listings',
  'placement_requests',
  'placement_change_requests',
  'applications',
  'placements',
  'logbook_entries',
  'logbook_reviews',
  'student_skills',
  'skill_endorsements',
  'coordinator_visits',
  'notifications',
  'support_conversations',
  'support_messages',
  'assessments',
  'profile_files',
  'logbook_attachments',
];

function tableBody(name) {
  const match = migration.match(new RegExp(`create table public\\.${name} \\(([\\s\\S]*?)\\n\\);`));
  assert.ok(match, `missing canonical table ${name}`);
  return match[1];
}

test('workflow entity IDs remain UUIDs and Auth profiles use auth.users UUIDs', () => {
  for (const table of workflowTables) {
    assert.match(tableBody(table), /\bid uuid\s+primary key/i, `${table}.id must be UUID`);
  }
  assert.match(tableBody('profiles'), /id uuid primary key references auth\.users\(id\)/i);
  assert.match(tableBody('placements'), /organization_id uuid not null references public\.organizations\(id\)/i);
  assert.match(tableBody('placements'), /institution_id uuid references public\.institutions\(id\)/i);
});

test('only intentional natural keys use text', () => {
  assert.match(tableBody('site_pages'), /key text primary key/i);
  assert.match(tableBody('weekly_email_subscriptions'), /email text primary key/i);
  for (const table of workflowTables) {
    assert.doesNotMatch(tableBody(table), /\bid text\s+primary key/i, `${table} has an accidental text ID`);
  }
});

test('assessment scope is derived through placement organization and institution', () => {
  const body = tableBody('assessments');
  assert.match(body, /placement_id uuid not null references public\.placements\(id\)/i);
  assert.doesNotMatch(body, /organization_id\s+uuid/i);
  assert.match(report, /assessments\.placement_id[\s\S]*placements\.organization_id/i);
  assert.match(report, /must not gain a redundant `organization_id` column/i);
});

test('canonical security decisions preserve host publication and transactional application boundaries', () => {
  assert.match(report, /host placement and change requests limited to the host's verified organization/);
  assert.match(report, /keep hosts from inserting or publishing public listings directly/);
  assert.match(report, /apply_for_listing/);
  assert.match(report, /withdraw_application/);
  assert.match(report, /service_role/);
});

test('migration sequence is separate and review-only', () => {
  assert.match(report, /Phase 2 application foundation/);
  assert.match(report, /Phase 3 API security/);
  assert.match(report, /Future R2 track/);
  assert.match(report, /(?:No database migration|Status: applied and verified)/);
  assert.match(report, /Do not squash or rewrite the original migration history/);
});

test('Phase 2.7 source keeps the protected-admin invariant available for Phase 3 correction', () => {
  assert.match(tableBody('profiles'), /role <> 'platformAdmin' or protected_admin = true/i);
  assert.match(report, /The canonical invariant is:/);
  assert.match(report, /not protected_admin or role = 'platformAdmin'/);
});
