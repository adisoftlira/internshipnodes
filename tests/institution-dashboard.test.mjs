import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const app = fs.readFileSync('src/App.tsx', 'utf8');
const page = fs.readFileSync('src/pages/InstitutionDashboardPage.tsx', 'utf8');
const shell = fs.readFileSync('src/components/AppShell.tsx', 'utf8');
const api = fs.readFileSync('supabase/functions/app-api/index.ts', 'utf8');

test('institution dashboard route and role navigation are present', () => {
  assert.match(app, /path="\/institution" element={<InstitutionDashboardPage \/>}/);
  assert.match(shell, /\['\/institution', 'Institution dashboard'\]/);
  assert.match(shell, /\['\/account\/settings', 'Account settings'\]/);
});

test('institution dashboard reuses scoped profile, analytics, coordinator, and notification APIs', () => {
  for (const action of ['getMyInstitutionProfile', 'getInstitutionAnalytics', 'getMyNotifications', 'getMyCoordinatorWorkspace']) assert.match(page, new RegExp(`callApi(?:<[^>]+>)?\\('${action}'`));
  assert.match(page, /Only placements associated with your verified institution are shown/);
  assert.match(page, /Student information appears only through authorised placement and coordination workflows/);
});

test('verification state is read-only and comes from the institution record', () => {
  assert.match(api, /select\('id,name,type,industry,town,region,address,website,description,contact_email,official_email,official_phone,status,verification_note,accreditation_details'\)/);
  assert.match(page, /institution\.status === 'verified'/);
  assert.match(page, /Verification decisions remain administrator-controlled/);
  assert.match(page, /verificationNote/);
});
