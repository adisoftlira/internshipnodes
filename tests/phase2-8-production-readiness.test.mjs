import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const report = await readFile(new URL('supabase/PHASE2_8_PRODUCTION_READINESS.md', root), 'utf8');
const preflight = await readFile(new URL('scripts/phase2-8-preflight.sql', root), 'utf8');
const postApply = await readFile(new URL('scripts/phase2-8-post-apply.sql', root), 'utf8');
const workflow = await readFile(new URL('.github/workflows/firebase-hosting-merge.yml', root), 'utf8');

function withoutComments(sql) {
  return sql.replace(/^\s*--.*$/gm, '');
}

function statements(sql) {
  return withoutComments(sql).split(';').map((part) => part.trim()).filter(Boolean);
}

test('Phase 2.8 SQL is read-only and every query is explicitly bounded', () => {
  for (const sql of [preflight, postApply]) {
    const normalized = withoutComments(sql);
    assert.doesNotMatch(normalized, /\b(insert\s+into|update\s+\w+\s+set|delete\s+from|drop\s+|alter\s+|truncate\s+)/i);
    for (const statement of statements(sql)) {
      assert.match(statement, /\blimit\s+\d+/i, `query missing LIMIT: ${statement.slice(0, 120)}`);
    }
  }
});

test('Phase 2.8 preflight covers exact history, collisions, legacy, Auth, storage, and provider state', () => {
  for (const value of [
    '20261208095341', '20261208100556', '20261209033010',
    'phase1_legacy', 'auth.users', 'auth.identities', 'storage.buckets',
    'migration_control', 'rls_auto_enable', 'pg_event_trigger', 'stgxmbocnxpchndpdutr',
  ]) assert.match(preflight, new RegExp(value.replace('.', '\\.'), 'i'));
  assert.match(preflight, /expected_missing_or_mismatched/);
  assert.match(preflight, /unexpected_history_row/);
  assert.match(preflight, /public'::regnamespace/);
});

test('Phase 2.8 post-apply returns absent objects and verifies all catalog classes', () => {
  for (const value of [
    'present', 'unexpected public relations', 'relrowsecurity', 'pg_policies',
    'role_table_grants', 'pg_indexes', 'table_constraints', 'auth.users',
    'storage.buckets', 'phase1_legacy', 'migration_control', 'rls_auto_enable',
  ]) assert.match(postApply, new RegExp(value.replace('.', '\\.'), 'i'));
  assert.match(postApply, /Expected public tables and views are returned even when absent/i);
  assert.match(postApply, /Do not generate public types, run live RLS tests, or release traffic/i);
});

test('production workflow remains fail-closed until Phase 3 is explicitly enabled', () => {
  assert.match(workflow, /if:\s*github\.ref\s*==\s*'refs\/heads\/main'\s*&&\s*vars\.SUPABASE_PHASE3_MIGRATION_APPLIED\s*==\s*'true'/);
  assert.match(workflow, /supabase functions deploy app-api/);
  assert.match(workflow, /FirebaseExtended\/action-hosting-deploy/);
});

test('approval report records blockers, isolation, RLS remediation, and prohibited operations', () => {
  const normalized = report.toLowerCase();
  for (const phrase of [
    'not approved for production execution or traffic',
    'backup/pitr',
    'http 403',
    'supabase db push --dry-run --remote=stgxmbocnxpchndpdutr',
    'traffic-isolation procedure',
    'rls_auto_enable()',
    'least-privilege proposal',
    'assessment host access through the linked placement organization',
    'assessments.organization_id',
    'phase1_legacy',
    'do not use `db reset`',
    'no production ddl or dml',
    'fresh owner-evidence follow-up',
    'inherited rather than fresh verification',
    'supabase cli, `psql`, docker, and deno are unavailable',
    'no dry-run claim',
    'fresh supabase mcp evidence',
    '20261208095341',
    'migration_control.firestore_import_runs',
    'five auth users, five auth identities',
    'no storage buckets',
    'supabase --version` exits 127',
    'no exact one-file dry-run was claimed',
  ]) assert.ok(normalized.includes(phrase), `report missing ${phrase}`);
  assert.match(report, /2026-12-09T10:33:17\+03:00/);
  assert.match(report, /2026-12-09T10:19:29\+03:00/);
});

test('report names every required disposable RLS role and cross-scope boundary', () => {
  const normalized = report.toLowerCase();
  for (const role of ['student', 'host supervisor', 'university coordinator', 'ordinary administrator', 'protected main administrator']) {
    assert.ok(normalized.includes(role), `RLS plan missing ${role}`);
  }
  for (const phrase of ['cross-user', 'cross-organization', 'public/private visibility', 'host self-approval', 'verified-organization publication', 'profile ownership']) {
    assert.ok(normalized.includes(phrase), `RLS plan missing ${phrase}`);
  }
});
