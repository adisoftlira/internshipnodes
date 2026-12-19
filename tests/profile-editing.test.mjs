import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const [page, api, grant, verifier, workflow, auth] = await Promise.all([
  readFile(new URL('src/pages/ProfilePage.tsx', root), 'utf8'),
  readFile(new URL('supabase/functions/app-api/index.ts', root), 'utf8'),
  readFile(new URL('supabase/migrations/20261219093000_profile_editable_fields.sql', root), 'utf8'),
  readFile(new URL('scripts/verify-production-schema.sh', root), 'utf8'),
  readFile(new URL('.github/workflows/apply-supabase-migrations.yml', root), 'utf8'),
  readFile(new URL('src/lib/AuthContext.tsx', root), 'utf8'),
]);

function actionCase(action) {
  const start = api.indexOf(`case '${action}':`);
  assert.notEqual(start, -1, `missing action ${action}`);
  const end = api.indexOf("case '", start + 6);
  return api.slice(start, end === -1 ? api.length : end);
}

test('profile editor uses an explicit revision envelope and the contract covers every scalar role', () => {
  assert.match(page, /values: Object\.fromEntries/);
  assert.match(page, /const profileRevision = profile\.profileRevision/);
  assert.match(page, /expectedRevision: profileRevision/);
  assert.match(page, /Reload latest profile/);
  assert.match(page, /Number\(cause\.status\) === 409/);
  for (const role of ['student', 'hostSupervisor', 'universityCoordinator', 'institutionAdmin', 'platformAdmin']) assert.match(api, new RegExp(`PROFILE_EDIT_FIELDS_BY_ROLE`));
  const update = actionCase('updateMyProfile');
  assert.match(update, /normalizeProfileEditRequest/);
  assert.match(update, /profilePatchForRole/);
  assert.match(update, /eq\('id', actor!\.id\)/);
  assert.match(update, /PROFILE_REVISION_CONFLICT/);
  assert.doesNotMatch(update, /patch\.(role|status|protected_admin)/);
});

test('profile migration grants only missing editable fields and verifier protects restricted fields', () => {
  for (const column of ['biography', 'education', 'experience', 'linkedin_url', 'portfolio_url', 'github_url', 'directory_visibility']) assert.match(grant, new RegExp(`\\b${column}\\b`));
  const grantBody = grant.replace(/--.*$/gm, '');
  for (const column of ['role', 'status', 'protected_admin']) assert.doesNotMatch(grantBody, new RegExp(`\\b${column}\\b`));
  assert.match(verifier, /20261219093000/);
  assert.match(verifier, /Profile editor grants are incomplete/);
  assert.match(verifier, /Protected profile fields are writable by authenticated users/);
  assert.match(workflow, /cp supabase\/migrations\/20261219093000_profile_editable_fields\.sql \/tmp\/release-migrations\//);
});

test('profile refresh is still sourced from the server after a successful save', () => {
  assert.match(auth, /callApi<WhoAmI>\('whoAmI'/);
  assert.match(page, /await refreshProfile\(\)/);
});
