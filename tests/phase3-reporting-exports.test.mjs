import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const api = fs.readFileSync('supabase/functions/app-api/index.ts', 'utf8');
const adminPage = fs.readFileSync('src/pages/AdminPage.tsx', 'utf8');
const institutionPage = fs.readFileSync('src/pages/InstitutionConfigurationPage.tsx', 'utf8');
const styles = fs.readFileSync('src/styles.css', 'utf8');

function block(source, start, end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  assert.notEqual(from, -1, `missing start marker: ${start}`);
  assert.notEqual(to, -1, `missing end marker: ${end}`);
  return source.slice(from, to);
}

test('platform CSV export traverses all authorized server pages and rejects incomplete exports', () => {
  const exportFunction = block(adminPage, 'async function exportReportCsv()', 'function renderReports()');
  assert.match(exportFunction, /adminQueryRecords/);
  assert.match(exportFunction, /pageSize: 100/);
  assert.match(exportFunction, /cursor = result\.nextCursor/);
  assert.match(exportFunction, /result\.filteredTotal !== expectedFilteredTotal/);
  assert.match(exportFunction, /exportRows\.length !== expectedFilteredTotal/);
  assert.match(exportFunction, /filtered\.csv/);
  assert.doesNotMatch(exportFunction, /-page\.csv/);
});

test('platform report queries retain server authorization and allow-listed collections', () => {
  const queryFunction = block(api, 'async function adminQuery(payload: Dict, ctx: Context)', 'async function adminOperationalQuery');
  assert.match(queryFunction, /admin\(ctx\.actor\)/);
  assert.match(queryFunction, /ADMIN_COLLECTIONS\[collection\]/);
  assert.match(queryFunction, /applyFilters/);
  assert.match(queryFunction, /order\(sortBy/);
  assert.match(queryFunction, /range\(offset, offset \+ pageSize - 1\)/);
  assert.match(queryFunction, /count: total/);
  assert.match(queryFunction, /count: filteredTotal/);
  assert.match(queryFunction, /total: total \?\? 0, filteredTotal: filteredTotal \?\? 0/);
});

test('CSV export sanitizes formulas and recursively removes private file and credential fields', () => {
  assert.match(adminPage, /function exportSafeValue\(value: unknown\)/);
  assert.match(adminPage, /cv\|document\|private\|storage\|token\|secret/i);
  assert.match(adminPage, /\^\[\\s\]\*\[=\+@\\-\]/);
  assert.match(api, /const safe = \^?\/\^\[\\s\]\*\[=\+@-\]/); // server CSV cells neutralize spreadsheet formulas
});

test('institution reports expose complete row counts and include every report section in CSV', () => {
  const reportFunction = block(api, "case 'generateInstitutionReport':", "case 'getInstitutionGovernance':");
  assert.match(reportFunction, /mustInstitutionManager\(\)/);
  assert.match(reportFunction, /institution_id', institutionId/);
  assert.match(reportFunction, /fetchAllPages/);
  assert.match(reportFunction, /rowCounts/);
  for (const recordType of ['placement', 'dailyRecord', 'assessment', 'visit']) assert.match(reportFunction, new RegExp(`recordType: '${recordType}'`));
  assert.match(reportFunction, /complete: true/);
  assert.match(reportFunction, /row_count: totalRows/);
});

test('print requests render the returned report and reveal only the printable report', () => {
  assert.match(institutionPage, /setPrintReport\(result\.report\)/);
  assert.match(institutionPage, /Generated institution report/);
  assert.match(institutionPage, /requestAnimationFrame\(\(\) => window\.print\(\)\)/);
  assert.match(institutionPage, /reportPrintSections\.map/);
  assert.match(institutionPage, /Daily logbook records/);
  assert.match(institutionPage, /records\.length \? <div className="table-wrap"/);
  assert.match(styles, /\.institution-report-print \{ display: none; \}/);
  assert.match(styles, /\.institution-report-print pre/);
});
