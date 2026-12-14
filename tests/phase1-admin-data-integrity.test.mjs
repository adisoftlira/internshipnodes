import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const api = fs.readFileSync('supabase/functions/app-api/index.ts', 'utf8');
const adminPage = fs.readFileSync('src/pages/AdminPage.tsx', 'utf8');
const migration = fs.readFileSync('supabase/migrations/20261213140000_phase1_admin_access_data_integrity.sql', 'utf8');
const laterConfigurationMigration = fs.readFileSync('supabase/migrations/20261214090000_phase3_institution_configuration_analytics.sql', 'utf8');
const privilegeMigration = fs.readFileSync('supabase/migrations/20261214120000_phase2_admin_rpc_privilege_hardening.sql', 'utf8');
const productionVerifier = fs.readFileSync('scripts/verify-production-schema.sh', 'utf8');
const migrationWorkflow = fs.readFileSync('.github/workflows/apply-supabase-migrations.yml', 'utf8');

function normalized(value) { return value.toLowerCase(); }

test('institution-admin assignment stays server-authoritative and reachable from the UI', () => {
  assert.match(api, /enumValue\(payload\.role, 'Role',[\s\S]*institutionAdmin/);
  assert.match(api, /role === 'institutionAdmin'[\s\S]*institution_id/);
  assert.match(api, /institutions'[\s\S]*status !== 'verified'/);
  assert.match(api, /target\.role === 'platformAdmin' \|\| target\.protected_admin/);
  assert.match(adminPage, /'institutionAdmin'/);
  assert.match(adminPage, /setUserRole/);
  assert.match(adminPage, /setUserAffiliation/);
});

test('protected administrator controls are hidden defensively and server-protected', () => {
  assert.match(api, /function mainAdmin\(actor: Actor\)/);
  assert.match(api, /target\.protected_admin\) fail\(403/);
  assert.match(api, /targetId === actor\.id\) fail\(403/);
  assert.match(adminPage, /isProtectedAdminIdentity\(account\) \? <Tag tone="accent">Protected/);
  assert.match(adminPage, /setAdminAccess/);
});

test('placement lifecycle uses transactional RPCs and preserves allowed transitions', () => {
  assert.match(api, /admin_change_placement_supervisor/);
  assert.match(api, /admin_change_placement_status/);
  assert.match(api, /payload\.supervisorUid \? uuid[\s\S]*: null/);
  assert.match(api, /text\(payload\.reason, 'Reason'/);
  assert.match(adminPage, /Clear the supervisor assignment/);
  assert.match(adminPage, /submitStatus\('cancelled'\)/);
  assert.match(adminPage, /submitStatus\('archived'\)/);
  assert.match(migration, /status = 'active' and p_to_status in \('completed', 'cancelled'\)/);
  assert.match(migration, /status in \('completed', 'cancelled'\) and p_to_status = 'archived'/);
  assert.match(migration, /p_to_status not in \('completed', 'cancelled', 'archived'\)/);
  assert.match(migration, /Supervisors can only be changed on active placements/);
  assert.match(migration, /p_supervisor_id is not distinct from v_old\.supervisor_id/);
  assert.match(migration, /v_supervisor\.organization_id <> v_old\.organization_id/);
  assert.match(migration, /placement_history/);
  assert.match(migration, /Placement history is append-only/);
  assert.match(migration, /cancelled_at/);
  assert.match(migration, /cancellation_reason/);
});

test('admin reports use allowlisted server-side search, sorting, and exact filtered counts', () => {
  assert.match(api, /search\?: string\[\]/);
  assert.match(api, /sort\?: string\[\]/);
  assert.match(api, /count: 'exact', head: true/);
  assert.match(api, /sortDir/);
  assert.match(api, /filteredTotal: count/);
  assert.match(api, /order\('id', \{ ascending \}\)/);
  assert.match(adminPage, /exact filtered totals/);
  assert.match(adminPage, /filteredTotal/);
  assert.doesNotMatch(normalized(adminPage), /latest 100 records per collection/);
});

test('institution and placement indexes support bounded authorized queries', () => {
  assert.match(migration, /profiles_institution_role_status_created_idx/);
  assert.match(migration, /placements_created_id_idx/);
  assert.match(migration, /audit_logs_created_id_idx/);
  assert.match(migration, /placement_history_admin_select/);
  assert.match(migration, /public\.is_platform_admin\(\)/);
  assert.match(migration, /revoke all on public\.placement_history from anon, authenticated/);
  assert.match(migration, /admin_dashboard_metrics/);
  assert.match(migration, /placedStudents/);
  assert.match(migration, /seekingStudents/);
});

test('Phase 1 owns the audit scope prerequisite before later migrations reuse it', () => {
  assert.match(migration, /alter table public\.audit_logs[\s\S]*add column if not exists institution_id uuid references public\.institutions\(id\)/);
  assert.match(migration, /insert into public\.audit_logs \([^)]*institution_id/);
  assert.match(laterConfigurationMigration, /alter table public\.audit_logs add column if not exists institution_id/);
});

test('administrative RPCs are executable only by service_role and production verification enforces the grants', () => {
  const functions = [
    'admin_change_placement_status',
    'admin_change_placement_supervisor',
    'admin_dashboard_metrics',
  ];
  for (const fn of functions) {
    assert.match(privilegeMigration, new RegExp(`revoke all on function public\\.${fn}\\([^;]+?\\)\\s+from public, anon, authenticated`, 'i'));
    assert.match(privilegeMigration, new RegExp(`grant execute on function public\\.${fn}\\([^;]+?\\)\\s+to service_role`, 'i'));
  }
  assert.match(privilegeMigration, /has_function_privilege\('anon'[\s\S]*has_function_privilege\('authenticated'/i);
  assert.match(privilegeMigration, /acl\.grantee = 0[\s\S]*acl\.privilege_type = 'EXECUTE'/i);
  assert.match(privilegeMigration, /has_function_privilege\('service_role'/i);
  assert.match(productionVerifier, /20261214120000/);
  assert.match(productionVerifier, /Administrative RPC is executable by anon or authenticated/);
  assert.match(productionVerifier, /Administrative RPC still grants EXECUTE to PUBLIC/);
  assert.match(migrationWorkflow, /20261214120000_phase2_admin_rpc_privilege_hardening\.sql/);
});
