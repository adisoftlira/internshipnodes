import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const adminPage = fs.readFileSync('src/pages/AdminPage.tsx', 'utf8');
const api = fs.readFileSync('src/lib/api.ts', 'utf8');
const edgeApi = fs.readFileSync('supabase/functions/app-api/index.ts', 'utf8');
const integrationMap = fs.readFileSync('docs/admin-dashboard-integration-map.md', 'utf8');

 test('production admin workspace uses the real API boundary and has no reference seed import', () => {
  assert.match(adminPage, /callAdminApi/);
  assert.doesNotMatch(adminPage, /api\/seed|In-memory adapter|preview identities/);
  assert.match(api, /supabasePublishableKey/);
  assert.match(api, /functions\/v1\/app-api/);
  assert.match(edgeApi, /function admin\(actor: Actor\)/);
});

test('admin section navigation is URL-backed for refresh and back/forward behavior', () => {
  assert.match(adminPage, /useSearchParams\(\)/);
  assert.match(adminPage, /setSearchParams\(\(current\) =>/);
  assert.match(adminPage, /next\.set\('section', nextSection\)/);
  assert.match(adminPage, /useEffect\(\(\) => \{[\s\S]*requestedSection[\s\S]*setSection/);
});

test('Main Administrator capability is derived from the trusted profile and ordinary admins cannot start access mutations', () => {
  assert.match(adminPage, /const isMainAdmin = verifiedAdmin\?\.protectedAdmin === true/);
  assert.match(adminPage, /!isMainAdmin \? <span className="muted small">Main Administrator only<\/span>/);
  assert.match(edgeApi, /function mainAdmin\(actor: Actor\)/);
  assert.match(edgeApi, /protected_admin/);
});

test('integration map explicitly rejects seed data and documents live-schema prerequisites', () => {
  assert.match(integrationMap, /not copied into the production bundle/i);
  assert.match(integrationMap, /no seed data/i);
  assert.match(integrationMap, /verify the complete production catalog/i);
  assert.match(integrationMap, /Service-role credentials.*never enter browser code/i);
});
