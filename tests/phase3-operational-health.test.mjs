import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const api = fs.readFileSync('supabase/functions/app-api/index.ts', 'utf8');
const client = fs.readFileSync('src/lib/api.ts', 'utf8');
const page = fs.readFileSync('src/pages/AdminOperationalHealth.tsx', 'utf8');
const adminPage = fs.readFileSync('src/pages/AdminPage.tsx', 'utf8');
const migration = fs.readFileSync('supabase/migrations/20261214100000_phase4_production_readiness.sql', 'utf8');
const start = api.indexOf("case 'getAdminOperationalHealth': {");
const end = api.indexOf("case 'dashboard': return adminDashboard(ctx);", start);
assert.ok(start >= 0 && end > start, 'health action is registered in the admin dispatcher');
const handler = api.slice(start, end);

test('platform-wide health aggregation is server-authorized before service-role reads', () => {
  assert.ok(handler.indexOf('mustAdmin();') >= 0);
  assert.ok(handler.indexOf('mustAdmin();') < handler.indexOf('service().from('));
  assert.match(client, /'getAdminOperationalHealth'/);
  assert.match(adminPage, /health: \(\) => <AdminOperationalHealth \/>/);
  assert.match(api, /const mustAdmin = \(\) => \{ if \(!actor\) return fail\(401/);
});

test('health results expose aggregate counts only and use allowlisted existing tables and columns', () => {
  assert.match(handler, /select\('id', \{ count: 'exact', head: true \}\)/);
  for (const table of ['notification_deliveries', 'integration_deliveries', 'data_exchange_jobs']) assert.ok(handler.includes(`'${table}'`));
  for (const column of ['created_at', 'updated_at', 'next_attempt_at']) assert.ok(handler.includes(`'${column}'`));
  assert.doesNotMatch(handler, /select\('\*'|select\('[^']*(email|message|payload|secret|body)/i);
  assert.doesNotMatch(handler, /payload\.institutionId|payload\.institution_id/);
  assert.match(handler, /HEALTH_UNAVAILABLE/);
  assert.match(migration, /notification_deliveries/);
  assert.match(migration, /integration_deliveries/);
  assert.match(migration, /data_exchange_jobs/);
});

test('staleness and due-retry counters use explicit bounded time thresholds and states', () => {
  assert.match(handler, /Date\.now\(\) - 15 \* 60_000/);
  assert.match(handler, /'queued', 'created_at'/);
  assert.match(handler, /'running', 'updated_at'/);
  assert.match(handler, /lte\('next_attempt_at', now\)/);
  assert.match(handler, /staleThresholdMinutes: 15/);
});

test('admin UI refreshes on a bounded interval and discloses that queue counts do not prove workers run', () => {
  assert.match(page, /window\.setInterval\(run, 60_000\)/);
  assert.match(page, /does not offer retry, cancel, or delivery controls/);
  assert.match(page, /do not confirm that a background worker is running/);
  assert.match(page, /aria-labelledby="operations-health-title"/);
});
