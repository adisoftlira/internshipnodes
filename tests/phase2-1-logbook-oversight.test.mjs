import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const api = fs.readFileSync('supabase/functions/app-api/index.ts', 'utf8');
const page = fs.readFileSync('src/pages/AdminLogbookOversight.tsx', 'utf8');
const adminPage = fs.readFileSync('src/pages/AdminPage.tsx', 'utf8');
const schema = fs.readFileSync('supabase/migrations/20261213080000_phase1_core_digital_logbook.sql', 'utf8');
const oversight = api.slice(api.indexOf('async function adminLogbookOversight'), api.indexOf('async function readLimitedBody'));

function contains(value, pattern, message) { assert.match(value, pattern, message); }

test('oversight reads the authoritative Phase 1 logbook sources and keeps legacy entries distinct', () => {
  for (const table of ['logbook_daily_records', 'logbook_attendance', 'logbook_weekly_reports']) contains(api, new RegExp(`from\\('${table}'\\)`));
  contains(api, /getAdminLogbookOversight/);
  contains(page, /authoritative daily records, attendance, and weekly reports/);
  contains(adminPage, /logbookOversight/);
  contains(adminPage, /logbookEntries/);
});

test('oversight requires an active platform administrator before service-role reads', () => {
  contains(oversight, /if \(!ctx\.actor\).*?admin\(ctx\.actor\)/);
  contains(api, /case 'getAdminLogbookOversight': return adminLogbookOversight\(payload, ctx\)/);
  contains(oversight, /const db = ctx\.service\(\)/);
  assert.doesNotMatch(oversight, /payload\.role/);
});

test('oversight uses bounded allowlisted filters and truthful pagination metadata', () => {
  contains(oversight, /Math\.min\(integer\(payload\.pageSize \?\? 20, 'Page size', 1, 50\), 50\)/);
  contains(oversight, /offsetFrom\(payload\.cursor\)/);
  contains(api, /Attention filter.*\['all', 'pending', 'overdue', 'missing'\]/);
  contains(api, /filteredTotal: filtered\.length/);
  contains(oversight, /filteredTotalComplete: !capReached/);
  contains(oversight, /nextScanOffset/);
  contains(api, /scanCapReached: capReached/);
  contains(page, /Previous window/);
  contains(page, /Next window/);
});

test('oversight identifies pending review, overdue submissions, attendance gaps, and missing records', () => {
  contains(oversight, /pending_review/);
  contains(oversight, /daily_submission_overdue/);
  contains(oversight, /weekly_report_overdue/);
  contains(oversight, /attendance_gap/);
  contains(oversight, /attention === 'missing'/);
  contains(page, /Pending review/);
  contains(page, /Missing activity or attendance/);
});

test('oversight is read-only and does not add an administrator mutation path', () => {
  contains(schema, /revoke insert, update, delete on public\.logbook_configurations, public\.logbook_daily_records, public\.logbook_attendance, public\.logbook_weekly_reports from authenticated/);
  contains(page, /Read-only monitoring/);
  assert.doesNotMatch(oversight, /\b(insert|update|delete)\s*\(/);
});

test('authoritative tables preserve ownership, statuses, uniqueness, and RLS', () => {
  for (const table of ['logbook_daily_records', 'logbook_attendance', 'logbook_weekly_reports']) contains(schema, new RegExp(`create table if not exists public\\.${table}`));
  contains(schema, /unique \(placement_id, activity_date, title\)/);
  contains(schema, /unique \(placement_id, attendance_date\)/);
  contains(schema, /unique \(placement_id, week_start\)/);
  contains(schema, /alter table public\.logbook_daily_records enable row level security/);
  contains(schema, /alter table public\.logbook_attendance enable row level security/);
  contains(schema, /alter table public\.logbook_weekly_reports enable row level security/);
  contains(schema, /student_id uuid not null references public\.profiles\(id\)/);
});
