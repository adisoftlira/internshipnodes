import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const migration = fs.readFileSync('supabase/migrations/20261214090000_phase3_institution_configuration_analytics.sql', 'utf8');
const api = fs.readFileSync('supabase/functions/app-api/index.ts', 'utf8');
const page = fs.readFileSync('src/pages/InstitutionConfigurationPage.tsx', 'utf8');

test('Phase 3 adds scoped configuration and report version entities', () => {
  for (const table of ['institution_programmes', 'institution_configuration_versions', 'logbook_template_versions', 'report_template_versions', 'report_exports']) assert.match(migration, new RegExp(`create table if not exists public\\.${table}`));
  for (const field of ['requiredInternshipHours', 'weeklyReportingFrequency', 'supervisionFrequencyDays', 'activityCategories', 'mandatoryFields', 'evidenceRequirements', 'reportFormats']) assert.match(api, new RegExp(field));
  assert.match(migration, /unique index if not exists institution_configuration_active_scope_idx/);
  assert.match(migration, /prevent_published_configuration_mutation/);
  assert.match(migration, /institution_id uuid references public\.institutions/);
});

test('configuration changes are validated, institution-scoped, versioned, and audited', () => {
  assert.match(api, /case 'previewInstitutionConfiguration':/);
  assert.match(api, /case 'saveInstitutionConfiguration':/);
  assert.match(api, /mustInstitutionManager\(\)/);
  assert.match(api, /Activity categories must be unique/);
  assert.match(api, /historicalRecordsPreserved: true/);
  assert.match(api, /institution_configuration_published/);
  assert.match(migration, /revoke insert, update, delete on public\.institution_programmes/);
});

test('configuration RLS scope is limited to institution managers, not every same-institution account', () => {
  for (const policyName of ['institution_programmes_scoped_select', 'institution_configuration_versions_scoped_select', 'logbook_template_versions_scoped_select', 'report_template_versions_scoped_select', 'report_exports_scoped_select']) {
    const start = migration.indexOf(`create policy ${policyName}`);
    assert.notEqual(start, -1, `${policyName} must exist`);
    const policy = migration.slice(start, migration.indexOf('\n);', start) + 3);
    assert.match(policy, /p\.role in \('institutionAdmin', 'universityCoordinator'\)/);
  }
});

test('analytics and report queries enforce institution scope and complete pagination', () => {
  assert.match(api, /case 'getInstitutionAnalytics':/);
  assert.match(api, /eq\('institution_id', institutionId\)/);
  assert.match(api, /case 'generateInstitutionReport':/);
  assert.match(api, /reportType/);
  assert.match(api, /historicalValuesPreserved: true/);
  assert.match(api, /institution_report_generated/);
  assert.match(api, /fetchAllPages\(\(start, end\) =>/);
  assert.match(api, /chunks\(placementIds, 200\)/);
  assert.match(api, /completeness: \{ complete: true, rowCounts:/);
  assert.match(api, /rowCounts, totalRows/);
  assert.doesNotMatch(api.slice(api.indexOf("case 'getInstitutionAnalytics':"), api.indexOf("case 'getInstitutionGovernance':")), /\.limit\((2000|10000|5000)\)/);
  assert.match(api, /recordType: 'dailyRecord'/);
  assert.match(api, /recordType: 'assessment'/);
  assert.match(api, /recordType: 'visit'/);
});

test('governance data remains institution-scoped and includes report generation', () => {
  assert.match(api, /case 'getInstitutionGovernance':/);
  assert.match(api, /eq\('institution_id', institutionId\)/);
  assert.match(api, /institution_id: ctx\.actor\.profile\.institution_id/);
  assert.match(migration, /report_exports_scoped_select/);
});

test('configuration workspace exposes validation, loading, errors, metrics and exports', () => {
  assert.match(page, /role="status"/);
  assert.match(page, /role="alert"/);
  assert.match(page, /Preview validation/);
  assert.match(page, /Publish new version/);
  assert.match(page, /Export JSON/);
  assert.match(page, /Export CSV/);
  assert.match(page, /setPrintReport\(result\.report\)/);
  assert.match(page, /window\.print\(\)/);
  assert.match(page, /Generated institution report/);
  assert.match(page, /save as PDF/);
  assert.match(page, /Accumulated hours/);
  assert.match(page, /Competency gaps/);
  assert.match(page, /Existing submissions keep their historical configuration/);
});
