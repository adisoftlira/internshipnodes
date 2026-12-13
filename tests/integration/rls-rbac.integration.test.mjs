import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.SUPABASE_TEST_URL;
const anonKey = process.env.SUPABASE_TEST_ANON_KEY;
const fixturePath = process.env.SUPABASE_RLS_FIXTURE;
const fixtureJson = process.env.SUPABASE_RLS_FIXTURE_JSON;
const enabled = Boolean(supabaseUrl && anonKey && (fixturePath || fixtureJson));
const fixture = enabled ? JSON.parse(fixtureJson || fs.readFileSync(fixturePath, 'utf8')) : null;
const clients = new Map();

const requireFixture = (name) => {
  assert.ok(fixture?.users?.[name], `fixture user ${name} is required`);
  return fixture.users[name];
};

const clientFor = async (name) => {
  if (clients.has(name)) return clients.get(name);
  const user = requireFixture(name);
  const client = createClient(supabaseUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await client.auth.signInWithPassword({ email: user.email, password: user.password });
  assert.ifError(error);
  clients.set(name, client);
  return client;
};

const rowsFor = async (client, table, column, value) => {
  const result = await client.from(table).select('*').eq(column, value);
  assert.ifError(result.error);
  return result.data ?? [];
};

const apiCall = async (client, action, body = {}) => {
  const { data } = await client.auth.getSession();
  assert.ok(data.session?.access_token, 'authenticated session is required');
  const response = await fetch(`${supabaseUrl.replace(/\/$/, '')}/functions/v1/app-api`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${data.session.access_token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ action, ...body }),
  });
  return { status: response.status, body: await response.json() };
};

const assertOnlyInstitution = (rows, institutionId, label) => {
  assert.ok(rows.every((row) => row.institution_id === institutionId), `${label} leaked a cross-institution row`);
};

const assertNoCrossTenantRows = async (client, table, idColumn, otherId, label) => {
  const rows = await rowsFor(client, table, idColumn, otherId);
  assert.equal(rows.length, 0, `${label} exposed the other institution's row`);
};

const denied = (result, label) => {
  assert.ok(result.error, `${label} unexpectedly succeeded`);
};

if (!enabled) {
  test('live RLS/RBAC integration suite is skipped without Supabase test credentials', { skip: true }, () => {});
} else {
  test.after(async () => {
    await Promise.all([...clients.values()].map((client) => client.auth.signOut()));
  });

  test('students can read their own institution records but not another institution', async () => {
    const studentA = await clientFor('studentA');
    const ownPlacements = await rowsFor(studentA, 'placements', 'id', fixture.records.placementA);
    assert.equal(ownPlacements.length, 1);
    assert.equal(ownPlacements[0].student_id, requireFixture('studentA').id);
    await assertNoCrossTenantRows(studentA, 'placements', 'id', fixture.records.placementB, 'student placement RLS');
    await assertNoCrossTenantRows(studentA, 'logbook_entries', 'placement_id', fixture.records.placementB, 'student logbook RLS');
    await assertNoCrossTenantRows(studentA, 'assessments', 'placement_id', fixture.records.placementB, 'student assessment RLS');
    await assertNoCrossTenantRows(studentA, 'logbook_daily_records', 'placement_id', fixture.records.placementB, 'student daily-record RLS');
    await assertNoCrossTenantRows(studentA, 'report_exports', 'institution_id', fixture.institutions.institutionB, 'student report-export RLS');
  });

  test('institution coordinators and institution administrators are limited to their active institution', async () => {
    const coordinatorA = await clientFor('coordinatorA');
    const adminA = await clientFor('institutionAdminA');
    const coordinatorPlacements = await rowsFor(coordinatorA, 'placements', 'institution_id', fixture.institutions.institutionA);
    const adminConfigs = await rowsFor(adminA, 'institution_configuration_versions', 'institution_id', fixture.institutions.institutionA);
    assertOnlyInstitution(coordinatorPlacements, fixture.institutions.institutionA, 'coordinator placements');
    assertOnlyInstitution(adminConfigs, fixture.institutions.institutionA, 'institution-admin configuration');
    await assertNoCrossTenantRows(coordinatorA, 'placements', 'id', fixture.records.placementB, 'coordinator placement RLS');
    await assertNoCrossTenantRows(adminA, 'institution_configuration_versions', 'id', fixture.records.configurationB, 'institution-admin configuration RLS');
    await assertNoCrossTenantRows(adminA, 'logbook_template_versions', 'id', fixture.records.logbookTemplateB, 'institution-admin logbook-template RLS');
    await assertNoCrossTenantRows(adminA, 'report_template_versions', 'id', fixture.records.reportTemplateB, 'institution-admin report-template RLS');
  });

  test('verified affiliation is required for institution-scoped RLS', async () => {
    const unverified = await clientFor('unverifiedCoordinator');
    const result = await unverified.from('placements').select('id').eq('institution_id', fixture.institutions.institutionA);
    assert.ifError(result.error);
    assert.equal(result.data?.length ?? 0, 0, 'unverified coordinator received institution rows');
    const apiResult = await apiCall(unverified, 'getInstitutionAnalytics', { institutionId: fixture.institutions.institutionA });
    assert.equal(apiResult.status, 403);
  });

  test('platform administrators must select an institution for scoped API actions', async () => {
    const platformAdmin = await clientFor('platformAdmin');
    const missingScope = await apiCall(platformAdmin, 'getInstitutionConfiguration');
    assert.equal(missingScope.status, 400);
    assert.match(missingScope.body.error, /institution/i);
    const scoped = await apiCall(platformAdmin, 'getInstitutionConfiguration', { institutionId: fixture.institutions.institutionA });
    assert.equal(scoped.status, 200);
    assertOnlyInstitution(scoped.body.data?.versions ?? [], fixture.institutions.institutionA, 'platform-admin configuration API');
    const report = await apiCall(platformAdmin, 'generateInstitutionReport', {
      institutionId: fixture.institutions.institutionA,
      reportType: 'institutionSummary',
      format: 'json',
    });
    assert.equal(report.status, 200);
    assertOnlyInstitution(report.body.data?.placements ?? [], fixture.institutions.institutionA, 'platform-admin report API');
  });

  test('institution-scoped API actions reject another institution and never trust client role fields', async () => {
    const adminA = await clientFor('institutionAdminA');
    const analytics = await apiCall(adminA, 'getInstitutionAnalytics', { institutionId: fixture.institutions.institutionB });
    assert.equal(analytics.status, 403);
    const forgedRole = await apiCall(adminA, 'getInstitutionConfiguration', {
      institutionId: fixture.institutions.institutionB,
      role: 'platformAdmin',
      userId: requireFixture('platformAdmin').id,
    });
    assert.equal(forgedRole.status, 403);
    const report = await apiCall(adminA, 'generateInstitutionReport', {
      institutionId: fixture.institutions.institutionB,
      reportType: 'institutionSummary',
      format: 'csv',
    });
    assert.equal(report.status, 403);
  });

  test('authenticated clients cannot directly write Phase 3 configuration or export tables', async () => {
    const adminA = await clientFor('institutionAdminA');
    const programmeInsert = await adminA.from('institution_programmes').insert({
      institution_id: fixture.institutions.institutionA,
      programme_key: `rls-test-${Date.now()}`,
      name: 'Should be rejected',
      created_by: requireFixture('institutionAdminA').id,
    });
    denied(programmeInsert, 'direct institution programme insert');
    const exportInsert = await adminA.from('report_exports').insert({
      institution_id: fixture.institutions.institutionA,
      report_type: 'institutionSummary',
      format: 'json',
      created_by: requireFixture('institutionAdminA').id,
    });
    denied(exportInsert, 'direct report export insert');
  });

  test('published and retired versions cannot be rewritten or deleted by authenticated clients', async () => {
    const adminA = await clientFor('institutionAdminA');
    const activeUpdate = await adminA.from('institution_configuration_versions')
      .update({ configuration: { tampered: true } })
      .eq('id', fixture.records.activeConfigurationA);
    denied(activeUpdate, 'published configuration mutation');
    const retiredDelete = await adminA.from('institution_configuration_versions')
      .delete()
      .eq('id', fixture.records.retiredConfigurationA);
    denied(retiredDelete, 'retired configuration deletion');
  });

  test('anonymous clients cannot read private institution, placement, logbook, or audit data', async () => {
    const anonymous = createClient(supabaseUrl, anonKey, { auth: { persistSession: false } });
    for (const table of ['placements', 'logbook_entries', 'audit_logs', 'institution_configuration_versions', 'report_exports']) {
      const result = await anonymous.from(table).select('*').limit(1);
      assert.ifError(result.error);
      assert.equal(result.data?.length ?? 0, 0, `anonymous ${table} read was not empty`);
    }
  });
}
