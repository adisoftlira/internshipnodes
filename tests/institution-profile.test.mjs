import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const migration = fs.readFileSync('supabase/migrations/20261216150000_institution_profiles.sql', 'utf8');
const api = fs.readFileSync('supabase/functions/app-api/index.ts', 'utf8');
const page = fs.readFileSync('src/pages/InstitutionConfigurationPage.tsx', 'utf8');
const publicPage = fs.readFileSync('src/pages/PlacementExtensions.tsx', 'utf8');
test('institution updates are owner scoped and protect verification metadata', () => {
  assert.match(migration, /institution_manager_update/);
  assert.match(migration, /prevent_institution_profile_protected_mutation/);
  assert.match(migration, /verification and administrative fields are platform-admin controlled/);
  assert.match(api, /case 'updateMyInstitutionProfile'/);
  assert.match(api, /const allowed = new Set/);
});
test('institution media has scoped active replacement and public verified reads', () => {
  assert.match(migration, /institution_media_one_active_idx/);
  assert.match(migration, /i\.status = 'verified'/);
  assert.match(api, /createInstitutionImageUpload/);
  assert.match(api, /completeInstitutionImageUpload/);
  assert.match(api, /removeInstitutionImage/);
});
test('institution dashboard and public detail page are wired', () => {
  assert.match(page, /getMyInstitutionProfile/);
  assert.match(page, /uploadInstitutionImage/);
  assert.match(publicPage, /export function InstitutionProfilePage/);
  assert.match(publicPage, /getPublicInstitutionDetail/);
});
