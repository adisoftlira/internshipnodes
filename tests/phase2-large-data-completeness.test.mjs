import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const api = fs.readFileSync('supabase/functions/app-api/index.ts', 'utf8');
const mediaUi = fs.readFileSync('src/pages/AdminMediaLibrary.tsx', 'utf8');
const auditUi = fs.readFileSync('src/pages/AdminAuditCenter.tsx', 'utf8');
const logbookUi = fs.readFileSync('src/pages/AdminLogbookOversight.tsx', 'utf8');
const dashboardUi = fs.readFileSync('src/pages/AdminPage.tsx', 'utf8');

function pageThrough(rows, pageSize, next) {
  const seen = [];
  let cursor = null;
  do {
    const page = rows.filter((row) => !cursor || next(row, cursor)).slice(0, pageSize);
    seen.push(...page);
    cursor = page.length === pageSize ? page.at(-1) : null;
  } while (cursor);
  return seen;
}

test('media regression model traverses every eligible asset beyond the former 200-row cap', () => {
  const rows = Array.from({ length: 237 }, (_, index) => ({ id: `asset-${index}`, createdAt: new Date(2026, 0, 1, 0, index).toISOString() })).reverse();
  const seen = pageThrough(rows, 24, (row, cursor) => row.createdAt < cursor.createdAt || row.createdAt === cursor.createdAt && row.id < cursor.id);
  assert.equal(new Set(seen.map((row) => row.id)).size, rows.length);
  assert.match(api, /listMediaAssets[\s\S]*?pageSize = Math\.min\(integer\(payload\.pageSize/);
  assert.match(api, /created_at\.lt\.|created_at\.eq\./);
  assert.match(mediaUi, /nextCursor/);
  assert.match(mediaUi, /mediaRequest/);
});

test('audit regression model exports every record beyond 5,000 through bounded continuation pages', () => {
  const rows = Array.from({ length: 5123 }, (_, index) => `audit-${index}`);
  const exported = [];
  for (let offset = 0; offset < rows.length; offset += 100) exported.push(...rows.slice(offset, offset + 100));
  assert.deepEqual(exported, rows);
  assert.match(api, /adminAuditQuery[\s\S]*?exportHighWaterMark/);
  assert.match(api, /exportPageLimit: 100/);
  assert.doesNotMatch(api, /exportLimit: 5000/);
  assert.match(auditUi, /do \{[\s\S]*?nextCursor = page\.nextCursor/);
  assert.match(auditUi, /Export all filtered results/);
});

test('logbook regression model traverses multiple bounded scan windows without duplicate placement IDs', () => {
  const rows = Array.from({ length: 10037 }, (_, index) => `placement-${index}`);
  const windows = [];
  for (let offset = 0; offset < rows.length; offset += 10000) windows.push(rows.slice(offset, offset + 10000));
  const seen = windows.flat();
  assert.equal(seen.length, rows.length);
  assert.equal(new Set(seen).size, rows.length);
  assert.match(api, /range\(scanStart, scanStart \+ 10000\)/);
  assert.match(api, /nextScanOffset/);
  assert.match(logbookUi, /filteredTotalComplete/);
  assert.match(logbookUi, /Next window/);
});

test('dashboard regression contract keeps bounded snapshots while overlaying authoritative aggregate metrics', () => {
  assert.match(api, /limit\(key === 'users' \? 200 : 500\)/);
  assert.match(api, /rpc\('admin_dashboard_metrics', \{ p_actor: ctx\.actor\.id \}\)/);
  assert.match(api, /for \(const \[key, value\] of Object\.entries\(asDict\(aggregateMetrics\)\)\) metrics\[key\] = \{ \.\.\.asDict\(metrics\[key\]\), \.\.\.asDict\(value\) \}/);
  assert.match(dashboardUi, /Overview totals and status breakdowns come from the administrator database aggregate/);
  assert.match(dashboardUi, /complete cursor-paginated collections/);
});
