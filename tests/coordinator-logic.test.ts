import { assertEquals } from 'jsr:@std/assert@1';
import {
  canAccessCoordinatorWorkspace,
  canOpenCoordinatorDashboard,
  canReadCoordinatorInstitutionRow,
  coordinatorReportCoverage,
  matchesCoordinatorPlacement,
  normalizeCoordinatorPageSize,
  selectCoordinatorPage,
  type CoordinatorFilters,
} from '../supabase/functions/_shared/coordinatorLogic.ts';

const all: CoordinatorFilters = { status: '', course: '', overdue: 'any', from: '', to: '' };
const fixture = [
  { id: 'p-1', status: 'active', course: 'Public Health', startDate: '2025-01-10', endDate: '2025-04-10', overdue: true, overdueState: 'overdue' },
  { id: 'p-2', status: 'completed', course: 'Information Systems', startDate: '2025-02-01', endDate: '2025-06-01', overdue: false, overdueState: 'current' },
  { id: 'p-3', status: 'active', course: 'Public Health', startDate: '2024-01-01', endDate: '2024-06-30', overdue: false, overdueState: 'current' },
  { id: 'p-4', status: 'active', course: 'Public Health', startDate: '2025-01-10', endDate: '2025-04-10', overdue: false, overdueState: 'unknown' },
];

Deno.test('coordinator filters combine status, course, overdue and overlapping placement date range', () => {
  assertEquals(fixture.filter((row) => matchesCoordinatorPlacement(row, { ...all, status: 'active', course: 'health', overdue: 'yes', from: '2025-03-01', to: '2025-03-31' })).map((row) => row.id), ['p-1']);
  assertEquals(fixture.filter((row) => matchesCoordinatorPlacement(row, { ...all, course: 'SYSTEMS', overdue: 'no' })).map((row) => row.id), ['p-2']);
  assertEquals(fixture.filter((row) => matchesCoordinatorPlacement(row, { ...all, from: '2025-01-01', to: '2025-01-31' })).map((row) => row.id), ['p-1', 'p-4']);
  assertEquals(fixture.filter((row) => matchesCoordinatorPlacement(row, { ...all, overdue: 'unknown' })).map((row) => row.id), ['p-4']);
});

Deno.test('server page sizes are bounded and cursors expose an exact next page boundary', () => {
  assertEquals(normalizeCoordinatorPageSize(500), 25);
  assertEquals(normalizeCoordinatorPageSize(0), 1);
  assertEquals(normalizeCoordinatorPageSize('bad'), 20);
  const rows = Array.from({ length: 6 }, (_, index) => ({ id: `p-${index + 1}` }));
  const page1 = selectCoordinatorPage(rows, 3);
  assertEquals(page1.rows.map((row) => row.id), ['p-1', 'p-2', 'p-3']);
  assertEquals(page1.nextCursor, 'p-3');
  const page2 = selectCoordinatorPage(rows.slice(3), 3);
  assertEquals(page2.rows.map((row) => row.id), ['p-4', 'p-5', 'p-6']);
  assertEquals(page2.nextCursor, null);
});

Deno.test('report coverage declares selected filters, loaded records, remaining pages, and nested-data bounds', () => {
  const text = coordinatorReportCoverage({
    institutionName: 'Synthetic University', filters: { ...all, status: 'active', course: 'health', overdue: 'yes', from: '2025-01-01' },
    loaded: 5, scanned: 50, hasMore: true, logbookLimit: 100, skillLimit: 20, endorsementLimit: 10, visitLoaded: 8, visitHasMore: false,
  });
  for (const phrase of ['Synthetic University', 'placement status=active', 'course contains', 'overdue=yes', '2025-01-01', '5 matching placements', 'more matching results', '100 entries per placement', '10 endorsements per skill', '8 loaded']) {
    if (!text.includes(phrase)) throw new Error(`Coverage disclosure omitted: ${phrase}`);
  }
});

Deno.test('coordinator direct URL is gated in the UI and API requires an active verified institution', () => {
  assertEquals(canOpenCoordinatorDashboard(false, { role: 'universityCoordinator', status: 'active' }), false);
  assertEquals(canOpenCoordinatorDashboard(true, { role: 'hostSupervisor', status: 'active' }), false);
  assertEquals(canOpenCoordinatorDashboard(true, { role: 'universityCoordinator', status: 'pending' }), false);
  assertEquals(canOpenCoordinatorDashboard(true, { role: 'universityCoordinator', status: 'active' }), true);
  const valid = { actorRole: 'universityCoordinator', profileRole: 'universityCoordinator', profileStatus: 'active', institutionId: 'inst-a', institutionStatus: 'verified' };
  assertEquals(canAccessCoordinatorWorkspace(valid), true);
  assertEquals(canAccessCoordinatorWorkspace({ ...valid, actorRole: 'student' }), false);
  assertEquals(canAccessCoordinatorWorkspace({ ...valid, profileRole: 'hostSupervisor' }), false);
  assertEquals(canAccessCoordinatorWorkspace({ ...valid, profileStatus: 'pending' }), false);
  assertEquals(canAccessCoordinatorWorkspace({ ...valid, institutionId: '' }), false);
  assertEquals(canAccessCoordinatorWorkspace({ ...valid, institutionStatus: 'pending' }), false);
});

Deno.test('institution-scoped report records reject foreign and unlinked institution data', () => {
  assertEquals(canReadCoordinatorInstitutionRow('inst-a', 'inst-a'), true);
  assertEquals(canReadCoordinatorInstitutionRow('inst-a', 'inst-b'), false);
  assertEquals(canReadCoordinatorInstitutionRow('', 'inst-a'), false);
  assertEquals(canReadCoordinatorInstitutionRow('inst-a', undefined), false);
});
