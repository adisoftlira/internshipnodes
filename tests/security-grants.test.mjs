import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const migration = await readFile(new URL('../supabase/migrations/20261217100000_sec_002_least_privilege_grants.sql', import.meta.url), 'utf8');
const fixture = JSON.parse(await readFile(new URL('./fixtures/sec-002-permission-fixture.json', import.meta.url), 'utf8'));

function normalize(sql) {
  return sql.replace(/^\s*--.*$/gm, '').replace(/\s+/g, ' ').toLowerCase();
}

const normalized = normalize(migration);

test('SEC-002 inventory passes and emits every public relation/policy inventory', () => {
  const output = execFileSync('node', ['scripts/inventory-public-security.mjs'], { cwd: root.pathname, encoding: 'utf8' });
  const inventory = JSON.parse(output);
  assert.equal(inventory.errors.length, 0, inventory.errors.join('\n'));
  assert.ok(inventory.publicTables.length >= 62);
  assert.ok(inventory.publicViews.includes('public_student_profiles'));
  assert.ok(inventory.rlsPolicies.some((policy) => policy.table === 'profiles' && policy.operation === 'select'));
  assert.equal(inventory.broadAuthenticatedDml, 0);
  assert.equal(inventory.unsafeDefaultPrivileges, 0);
});

test('SEC-002 is forward-only and closes inherited and future API privileges', () => {
  assert.match(normalized, /^begin;/);
  assert.match(normalized, /commit;\s*$/);
  assert.match(normalized, /revoke all privileges on all tables in schema public from anon, authenticated/);
  assert.match(normalized, /revoke all privileges on all sequences in schema public from anon, authenticated/);
  assert.match(normalized, /alter default privileges in schema public revoke all on tables from anon, authenticated/);
  assert.match(normalized, /alter default privileges in schema public revoke all on sequences from anon, authenticated/);
  assert.doesNotMatch(normalized, /drop\s+(table|view|function|policy)|truncate\b|delete\s+from\b/);
});

test('SEC-002 never restores blanket authenticated DML or anonymous sensitive writes', () => {
  assert.doesNotMatch(normalized, /grant (all|select, insert, update, delete) on all tables/);
  assert.doesNotMatch(normalized, /grant (insert|update|delete) on public\.(audit_logs|profiles|applications|placements|assessments|media_assets) to anon/);
  assert.match(normalized, /revoke insert, update, delete on public\.audit_logs/);
  assert.match(normalized, /revoke insert, update, delete on public\.audit_logs[\s\S]*public\.media_assets/);
  assert.match(normalized, /revoke insert, update, delete on public\.applications from authenticated/);
});

test('SEC-002 grants every student-owned profile and directory-consent field', () => {
  for (const column of ['biography', 'education', 'experience', 'linkedin_url', 'portfolio_url', 'github_url', 'directory_visible', 'directory_visibility']) {
    assert.match(normalized, new RegExp(`grant update \\[?[^;]*${column}`));
  }
});

test('legacy logbook entries cannot be directly updated by authenticated PostgREST callers', () => {
  assert.match(normalized, /revoke update on public\.logbook_entries from authenticated/);
  assert.doesNotMatch(normalized, /grant update on public\.logbook_entries to authenticated/);
});

test('permission fixture covers allowed, denied, cross-role, and direct Data API cases', () => {
  assert.equal(fixture.fixture, 'isolated-sec-002-no-production-data');
  assert.ok(fixture.roles.includes('anon'));
  assert.ok(fixture.roles.includes('student'));
  assert.ok(fixture.roles.includes('hostSupervisor'));
  assert.ok(fixture.roles.includes('universityCoordinator'));
  assert.ok(fixture.roles.includes('platformAdmin'));
  const find = (role, method, target, expected) => fixture.operations.some((item) => item.role === role && item.method === method && (item.table === target || item.rpc === target) && item.expected === expected);
  assert.ok(find('anon', 'POST', 'enquiries', 'allow'));
  assert.ok(find('anon', 'POST', 'audit_logs', 'deny'));
  assert.ok(find('student', 'POST', 'applications', 'deny'));
  assert.ok(find('student', 'POST', 'apply_for_listing', 'allow'));
  assert.ok(find('student', 'GET', 'profiles', 'allow'));
  assert.ok(find('student', 'GET', 'profiles', 'deny') || fixture.operations.some((item) => item.operation === 'select_cross_role' && item.expected === 'deny'));
  assert.ok(find('hostSupervisor', 'POST', 'host_review_student_skill', 'allow'));
  assert.ok(find('universityCoordinator', 'PATCH', 'placements', 'deny'));
});

test('restricted RPCs remain the only authenticated application transaction entry points', () => {
  assert.match(normalized, /revoke all on function public\.apply_for_listing\(uuid\) from public, anon/);
  assert.match(normalized, /grant execute on function public\.apply_for_listing\(uuid\) to authenticated/);
  assert.match(normalized, /revoke all on function public\.withdraw_application\(uuid\) from public, anon/);
  assert.match(normalized, /grant execute on function public\.withdraw_application\(uuid\) to authenticated/);
});
