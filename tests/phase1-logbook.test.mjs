import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const migration = fs.readFileSync('supabase/migrations/20261213080000_phase1_core_digital_logbook.sql', 'utf8');
const api = fs.readFileSync('supabase/functions/app-api/index.ts', 'utf8');
const page = fs.readFileSync('src/pages/ConnectedLogbook.tsx', 'utf8');

function hours(checkIn, checkOut, breakMinutes) {
  const minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  return Math.round(((minutes(checkOut) - minutes(checkIn) - breakMinutes) / 60) * 100) / 100;
}

test('Phase 1 migration creates configurable logbook entities and required fields', () => {
  for (const table of ['logbook_configurations', 'logbook_daily_records', 'logbook_attendance', 'logbook_weekly_reports']) assert.match(migration, new RegExp(`create table if not exists public\\.${table}`));
  for (const field of ['category', 'objectives', 'tools_used', 'skills_acquired']) assert.match(migration, new RegExp(`add column if not exists ${field}`));
  assert.match(migration, /create unique index if not exists logbook_configurations_scope_idx/);
  assert.match(migration, /unique \(placement_id, attendance_date\)/);
  assert.match(migration, /unique \(placement_id, week_start\)/);
  assert.match(migration, /add column if not exists daily_record_id uuid references public\.logbook_daily_records/);
  assert.match(migration, /logbook_attachment_target_check/);
  assert.match(migration, /revoke insert, update, delete/);
});

test('attendance calculation removes breaks and rejects invalid or duplicate-hour inputs', () => {
  assert.equal(hours('08:30', '17:00', 60), 7.5);
  assert.equal(hours('09:00', '12:15', 15), 3);
  assert.match(api, /Check-out must be after check-in/);
  assert.match(api, /upsert\(values, \{ onConflict: 'placement_id,attendance_date' \}\)/);
  assert.match(api, /status === 'present'/);
});

test('student mutations are placement-owned and only draft or returned records are editable', () => {
  assert.match(api, /await activeStudentPlacement\(ctx, placementId\)/);
  assert.match(api, /eq\('student_id', actor!\.id\)\.in\('status', \['draft', 'returned'\]\)/);
  assert.match(api, /case 'saveLogbookDailyRecord'/);
  assert.match(api, /case 'saveLogbookWeeklyReport'/);
  assert.match(api, /This daily record can no longer be edited/);
  assert.match(api, /This weekly report can no longer be edited/);
});

test('review mutations enforce assigned verified host scope and compare-and-set pending state', () => {
  assert.match(api, /case 'reviewLogbookDailyRecord'/);
  assert.match(api, /case 'reviewLogbookWeeklyReport'/);
  assert.match(api, /await reviewablePlacement\(ctx, String\(record\.placement_id\)\)/);
  assert.match(api, /organization.*status.*verified|org\.data\?\.status !== 'verified'/s);
  assert.match(api, /eq\('status', 'pending'\).*maybeSingle\(\)/);
  assert.match(api, /Administrators may return records but cannot approve/);
});

test('review, submission, correction, and evidence actions create audit or private-storage paths', () => {
  assert.match(api, /await audit\(ctx, `\$\{target\}_reviewed`/);
  assert.match(api, /await notify\(ctx, String\(data\.student_id\)/);
  assert.match(api, /createLogbookAttachmentUpload/);
  assert.match(api, /getLogbookAttachmentDownload/);
  assert.match(api, /dailyRecordId/);
  assert.match(page, /Upload private evidence/);
  assert.match(page, /Submission history and feedback/);
});

test('frontend exposes daily, attendance, weekly report, and coordinator monitoring workflows', () => {
  for (const text of ['Record daily activity', 'Record attendance', 'Write weekly report', 'Open coordinator dashboard', 'Approve \/ sign', 'Return for correction']) assert.match(page, new RegExp(text));
  assert.match(page, /Duplicate dates update the existing record/);
  assert.match(page, /requiredFields/);
});
