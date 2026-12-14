import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const api = fs.readFileSync('supabase/functions/app-api/index.ts', 'utf8');
const page = fs.readFileSync('src/pages/AdminPage.tsx', 'utf8');
const migration = fs.readFileSync('supabase/migrations/20261214090000_phase3_institution_configuration_analytics.sql', 'utf8');
const accountStatusStart = api.indexOf("case 'setAccountStatus': {");
const accountStatusEnd = api.indexOf("case 'setAdminAccess': {", accountStatusStart);
const accountStatus = api.slice(accountStatusStart, accountStatusEnd);

test('bulk status changes reuse the authenticated account-status route and server-side checks', () => {
  assert.match(page, /callAdminApi\('setAccountStatus', \{ uid: row\.id, status \}\)/);
  assert.match(accountStatus, /mustAdmin\(\)/);
  assert.match(accountStatus, /targetId === actor!\.id/);
  assert.match(accountStatus, /target\.protected_admin/);
  assert.match(accountStatus, /isMainAdmin\(actor!\)/);
  assert.match(accountStatus, /await audit\(ctx, 'account_status_changed'/);
});

test('bulk selection is bounded, confirmed, limited to standard accounts, and reports partial success', () => {
  assert.match(page, /MAX_BULK_ACCOUNT_UPDATES = 20/);
  assert.match(page, /window\.confirm\([\s\S]*Each account will be checked and audited separately/);
  assert.match(page, /isProtectedAdminRow\(row, adminAccounts\)/);
  assert.match(page, /row\.role !== 'platformAdmin'/);
  assert.match(page, /row\.id !== verifiedAdmin\?\.uid/);
  assert.match(page, /Promise\.allSettled/);
  assert.match(page, /Partial result:/);
  assert.match(page, /setSelectedUserIds\(\[\]\)/);
});

test('account role and status UI remains tied to institution-scoped affiliation records', () => {
  assert.match(api, /case 'setUserAffiliation': \{\s*mustAdmin\(\)/);
  assert.match(api, /affiliation\.status !== 'verified'/);
  assert.match(api, /case 'getInstitutionAnalytics': \{\s*mustInstitutionManager\(\)/);
  assert.match(api, /eq\('institution_id', institutionId\)/);
  assert.match(migration, /institution_id uuid references public\.institutions/);
  assert.match(migration, /institution_configuration_active_scope_idx/);
});
