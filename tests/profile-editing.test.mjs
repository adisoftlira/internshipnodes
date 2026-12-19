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

test('profile editor maps each supported role to its permitted fields', () => {
  assert.match(page, /role === 'institutionAdmin' && <p className="form-hint">/);
  assert.match(page, /role === 'universityCoordinator' && <><div className="form-row"><label>Position/);
  assert.match(page, /: \['displayName', 'phone', 'town', 'region', 'contactEmail'\];/);
  assert.match(page, /clearApiCaches\(\); await refreshProfile\(\); setMessage\('Your profile has been saved\.'\)/);
  const update = actionCase('updateMyProfile');
  assert.match(update, /role === 'universityCoordinator' \? new Set\(\[\.\.\.common, \.\.\.coordinatorFields\]\) : common/);
  assert.match(update, /active\(\)/);
  assert.match(update, /Object\.hasOwn\(patch, 'directory_visibility'\)/);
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
