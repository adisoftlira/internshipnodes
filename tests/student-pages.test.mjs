import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const [migration, api, routes, pages, placement, navigation, workflow, verifier, dashboard] = await Promise.all([
  readFile(new URL('supabase/migrations/20261222100000_student_saved_placements.sql', root), 'utf8'),
  readFile(new URL('supabase/functions/app-api/index.ts', root), 'utf8'),
  readFile(new URL('src/App.tsx', root), 'utf8'),
  readFile(new URL('src/pages/StudentPages.tsx', root), 'utf8'),
  readFile(new URL('src/pages/PlacementExtensions.tsx', root), 'utf8'),
  readFile(new URL('src/components/AppShell.tsx', root), 'utf8'),
  readFile(new URL('.github/workflows/apply-supabase-migrations.yml', root), 'utf8'),
  readFile(new URL('scripts/verify-production-schema.sh', root), 'utf8'),
  readFile(new URL('src/pages/DashboardPage.tsx', root), 'utf8'),
]);

function actionCase(action) {
  const start = api.indexOf(`case '${action}':`);
  assert.notEqual(start, -1, `missing API action ${action}`);
  const end = api.indexOf("case '", start + 6);
  return api.slice(start, end === -1 ? api.length : end);
}

test('student routes reuse existing CV and notifications features and expose new workspace pages', () => {
  for (const path of ['/profile', '/profile/edit', '/applications', '/applications/:applicationId', '/saved-placements', '/academic-services', '/academic-services/requests/:requestId', '/account/settings', '/notifications', '/cv', '/cv/:cvId']) assert.ok(routes.includes(`path="${path}"`), `missing route ${path}`);
  assert.match(navigation, /\['\/applications', 'My applications'\]/);
  assert.match(navigation, /\['\/saved-placements', 'Saved placements'\]/);
  assert.match(navigation, /\['\/academic-services', 'Academic Services'\]/);
  assert.match(navigation, /\['\/account\/settings', 'Account settings'\]/);
  assert.match(pages, /Academic Services request tracking is not available yet/);
  assert.match(pages, /there is no Academic Services customer-request record system/i);
});

test('application detail is fetched as one authenticated owner-scoped record', () => {
  const detail = actionCase('getMyApplicationDetails');
  assert.match(detail, /active\('student'\)/);
  assert.match(detail, /\.eq\('id', applicationId\)\.eq\('student_id', actor!\.id\)/);
  assert.match(pages, /callApi<\{ application: Application \}>\('getMyApplicationDetails'/);
  assert.match(pages, /unavailable to your account/);
});

test('saved placements enforce active student ownership and only save published listings', () => {
  for (const action of ['getMySavedPlacements', 'saveMyPlacement', 'removeMySavedPlacement']) {
    const source = actionCase(action);
    assert.match(source, /active\('student'\)/, action);
    assert.match(source, /actor!\.id/, action);
    assert.doesNotMatch(source, /payload\.(?:studentId|userId|role|status)/i, action);
  }
  assert.match(migration, /alter table public\.student_saved_placements enable row level security/i);
  for (const operation of ['select', 'insert', 'delete']) {
    const policy = migration.match(new RegExp(`create policy student_saved_placements_${operation}_[\\s\\S]*?;`, 'i'))?.[0] ?? '';
    assert.ok(policy, `missing ${operation} policy`);
    assert.match(policy, /student_id = \(select auth\.uid\(\)\)/i);
    assert.match(policy, /p\.role = 'student'/i);
    assert.match(policy, /p\.status = 'active'/i);
  }
  assert.match(migration, /l\.status = 'published'/i);
  assert.match(placement, /Save placement|Remove from saved placements/);
  assert.match(workflow, /20261222100000_student_saved_placements\.sql/);
  assert.match(verifier, /\('20261222100000'\)/);
  assert.match(verifier, /student_saved_placements_select_own_active_student/);
});

test('student dashboard summarizes saved placements, CVs and unread notifications without inventing service records', () => {
  assert.match(dashboard, /callApi<\{ records: SavedPlacement\[\] \}>\('getMySavedPlacements'\)/);
  assert.match(dashboard, /callApi<\{ documents: CvDocument\[\] \}>\('getMyCvDocuments'\)/);
  assert.match(dashboard, /filter\(\(item\) => !item\.read\)\.length/);
  for (const route of ['/saved-placements', '/cv', '/notifications', '/academic-services']) assert.ok(dashboard.includes(`to="${route}"`), `missing dashboard link to ${route}`);
  assert.match(dashboard, /Request tracking is not connected yet/);
  assert.match(dashboard, /Academic Services request tracking is not available in this version/);
});

test('student dashboard placement and application progress stays grounded in live records', () => {
  assert.match(dashboard, /aria-label="Placement record summary"/);
  assert.match(dashboard, /currentPlacement\.startDate/);
  assert.match(dashboard, /currentPlacement\.endDate/);
  assert.match(dashboard, /currentEntries\.length/);
  assert.match(dashboard, /applicationStatusLabel\(item\.status\)/);
  assert.doesNotMatch(dashboard, /<li className=.*(?:Orientation|Assessment|Completed)/);
});
