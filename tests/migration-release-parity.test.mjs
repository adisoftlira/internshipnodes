import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const verifier = await readFile(new URL('scripts/verify-production-schema.sh', root), 'utf8');
const migrationWorkflow = await readFile(new URL('.github/workflows/apply-supabase-migrations.yml', root), 'utf8');
const migrationFiles = (await readdir(new URL('supabase/migrations/', root))).filter((name) => name.endsWith('.sql'));

// The three earliest migrations are recorded remotely as history placeholders and
// are intentionally not part of the release set copied by the workflow.
const HISTORY_PLACEHOLDERS = new Set(['20261208095341', '20261208100556', '20261209033010']);

// These two drafts were superseded by 20261209040000_phase2_7_initial_application_schema.sql
// and are never applied by the release workflow.
const SUPERSEDED_DRAFTS = new Set(['20261208230000', '20261208234000']);

function verifierVersions() {
  const block = verifier.match(/insert into expected_migrations\(version\) values([\s\S]*?);/);
  assert.ok(block, 'expected_migrations insert block must exist in the production schema verifier');
  return new Set([...block[1].matchAll(/'(\d{14})'/g)].map((match) => match[1]));
}

function workflowVersions() {
  return new Set([...migrationWorkflow.matchAll(/2026\d{10}/g)].map((match) => match[0]));
}

test('every migration the release workflow applies is also verified after deployment', () => {
  const verified = verifierVersions();
  const applied = workflowVersions();
  const missing = [...applied].filter((version) => !verified.has(version) && !HISTORY_PLACEHOLDERS.has(version));
  assert.deepEqual(missing, [], `migrations applied by the workflow but not verified: ${missing.join(', ')}`);
});

test('the production schema verifier covers every checked-in migration', () => {
  const verified = verifierVersions();
  const missing = migrationFiles
    .map((name) => name.slice(0, 14))
    .filter((version) => !verified.has(version) && !HISTORY_PLACEHOLDERS.has(version) && !SUPERSEDED_DRAFTS.has(version));
  assert.deepEqual(missing, [], `checked-in migrations missing from the verifier: ${missing.join(', ')}`);
});

test('security-hardening migrations are part of the verified release set', () => {
  const verified = verifierVersions();
  for (const version of ['20261217090000', '20261217100000', '20261217110000', '20261217120000', '20261225120000']) {
    assert.ok(verified.has(version), `security migration ${version} must be verified after deployment`);
  }
});
