import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const api = await readFile(new URL('supabase/functions/app-api/index.ts', root), 'utf8');
const adminPage = await readFile(new URL('src/pages/AdminPage.tsx', root), 'utf8');
const institutionMigration = await readFile(new URL('supabase/migrations/20261216150000_institution_profiles.sql', root), 'utf8');
const hardeningMigration = await readFile(new URL('supabase/migrations/20261218100000_admin_registration_approval_hardening.sql', root), 'utf8');
const workflow = await readFile(new URL('.github/workflows/apply-supabase-migrations.yml', root), 'utf8');

test('both registration roles use the same admin-only decision path and affiliation mapping', () => {
  assert.match(api, /case 'reviewRegistration':/);
  assert.match(api, /mustAdmin\(\)/);
  assert.match(api, /\['hostSupervisor', 'universityCoordinator'\]/);
  assert.match(api, /affiliationTable = 'organizations'/);
  assert.match(api, /affiliationTable = 'institutions'/);
  assert.match(api, /status: 'verified', verified_by: actor!\.id, verified_at/);
  assert.match(api, /\.eq\('status', 'pending'\)\.select\('id'\)/);
  assert.match(api, /registration_reviewed/);
  assert.match(api, /verification_approved/);
  assert.match(api, /verification_rejected/);
});

test('institution protection permits trusted approval execution but still blocks authenticated self-verification', () => {
  assert.match(institutionMigration, /prevent_institution_profile_protected_mutation/);
  assert.match(hardeningMigration, /auth\.role\(\) <> 'service_role' and not public\.is_platform_admin\(\)/);
  assert.match(hardeningMigration, /new\.status is distinct from old\.status/);
  assert.match(hardeningMigration, /new\.verified_by is distinct from old\.verified_by/);
  assert.match(hardeningMigration, /new\.created_by is distinct from old\.created_by/);
});

test('document review remains admin-scoped and distinguishes missing database files from missing storage objects', () => {
  assert.match(api, /case 'createProfileDownload':/);
  assert.match(api, /profileFileTarget\(ctx, uid, kind\)/);
  assert.match(api, /if \(actor\.profile\.role === 'platformAdmin'\)/);
  assert.match(api, /await headObject\(r2Config\(\), String\(data\.object_key\)\)/);
  assert.match(api, /FILE_UNAVAILABLE/);
  assert.match(api, /FILE_STORAGE_UNAVAILABLE/);
  assert.match(adminPage, /writeVerificationPreview/);
  assert.match(adminPage, /Review document/);
  assert.match(adminPage, /Open the original file/);
});

test('the additive approval migration is included in the production migration release set', () => {
  assert.match(workflow, /20261218100000_admin_registration_approval_hardening\.sql/);
});
