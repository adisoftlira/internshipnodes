import { assert, assertEquals } from 'jsr:@std/assert@1';
import { canDownloadLogbookAttachment, canSignLogbookEntry, isStudentLogbookEntryOwner } from '../supabase/functions/_shared/workflowLogic.ts';
import { createLogbookPdf, selectPublishedOpenListings, studentPanelState, summarizeLogbook } from '../src/lib/studentJourney.ts';

Deno.test('student journey totals entries by review state, signed weeks, hours and latest submission', () => {
  const result = summarizeLogbook([
    { status: 'draft', week: 1, hours: 2, createdAt: '2027-01-01T00:00:00Z' },
    { status: 'pending', week: 2, hours: 10, submittedAt: '2027-01-08T00:00:00Z' },
    { status: 'returned', week: 3, hours: 8, submittedAt: '2027-01-15T00:00:00Z' },
    { status: 'changesRequested', week: 4, hours: 6 },
    { status: 'signed', week: 2, hours: 9, submittedAt: '2027-01-09T00:00:00Z' },
    { status: 'signed', week: 5, hours: 11, submittedAt: '2027-01-20T00:00:00Z' },
  ], { durationWeeks: 12, startDate: '2027-01-01', endDate: null });
  assertEquals(result.counts, { draft: 1, pending: 1, returned: 2, signed: 2, other: 0 });
  assertEquals(result.totalEntries, 6);
  assertEquals(result.totalHours, 46);
  assertEquals(result.signedWeeks, 2);
  assertEquals(result.expectedWeeks, 12);
  assertEquals(result.latestEntry?.week, 5);
});

Deno.test('journey summary safely represents empty and incomplete-date placement states', () => {
  const result = summarizeLogbook([], { status: 'active' });
  assertEquals(result.totalEntries, 0);
  assertEquals(result.totalHours, 0);
  assertEquals(result.signedWeeks, 0);
  assertEquals(result.expectedWeeks, null);
  assertEquals(result.latestEntry, null);
  assertEquals(result.placementDatesKnown, false);
});

Deno.test('student opportunity panel distinguishes loading, errors, empty and populated results', () => {
  assertEquals(studentPanelState(true, '', false), 'loading');
  assertEquals(studentPanelState(false, 'network unavailable', false), 'error');
  assertEquals(studentPanelState(false, '', false), 'empty');
  assertEquals(studentPanelState(false, '', true), 'ready');
});

Deno.test('student record visibility is owner-only and students cannot sign their own entries', () => {
  assertEquals(isStudentLogbookEntryOwner('student-1', 'student-1'), true);
  assertEquals(isStudentLogbookEntryOwner('student-2', 'student-1'), false);
  assertEquals(canSignLogbookEntry({ role: 'student', uid: 'student-1' }, 'student-1', true), false);
  assertEquals(canSignLogbookEntry({ role: 'hostSupervisor', uid: 'host-1' }, 'host-1', true), true);
  assertEquals(canSignLogbookEntry({ role: 'hostSupervisor', uid: 'host-1' }, 'host-1', false), false);
  assertEquals(canSignLogbookEntry({ role: 'hostSupervisor', uid: 'host-2' }, 'host-1', true), false);
});

Deno.test('private attachment access is limited to student owner, active admin, or assigned verified supervisor', () => {
  assertEquals(canDownloadLogbookAttachment({ role: 'student', uid: 'student-1', active: true }, 'student-1', false), true);
  assertEquals(canDownloadLogbookAttachment({ role: 'student', uid: 'student-2', active: true }, 'student-1', false), false);
  assertEquals(canDownloadLogbookAttachment({ role: 'platformAdmin', uid: 'admin-1', active: true }, 'student-1', false), true);
  assertEquals(canDownloadLogbookAttachment({ role: 'platformAdmin', uid: 'admin-1', active: false }, 'student-1', false), false);
  assertEquals(canDownloadLogbookAttachment({ role: 'hostSupervisor', uid: 'host-1', active: true }, 'student-1', true), true);
  assertEquals(canDownloadLogbookAttachment({ role: 'hostSupervisor', uid: 'host-2', active: true }, 'student-1', false), false);
});

Deno.test('suggested opportunities exclude unpublished, full, invalid-slot, and expired listings', () => {
  const result = selectPublishedOpenListings([
    { id: 'open', status: 'published', slots: 2, applicationDeadline: '2027-01-16' },
    { id: 'draft', status: 'draft', slots: 5 },
    { id: 'full', status: 'published', slots: 0 },
    { id: 'invalid', status: 'published', slots: -1 },
    { id: 'expired', status: 'published', slots: 1, applicationDeadline: '2027-01-14' },
    { id: 'unknown', status: 'published', slots: 1, applicationDeadline: 'not-a-date' },
  ], new Date('2027-01-15T12:00:00Z'));
  assertEquals(result.map((item) => item.id), ['open']);
});

Deno.test('download export is a real PDF and marks approved versus unsigned without signature claims', async () => {
  const pdf = createLogbookPdf('Student logbook', [
    { week: 1, topic: 'Approved sample', status: 'signed', reviewerName: 'Host Reviewer', reviewedAt: '2027-01-09' },
    { week: 2, topic: 'Pending sample', status: 'pending' },
  ]);
  assertEquals(pdf.type, 'application/pdf');
  const content = await pdf.text();
  assert(content.startsWith('%PDF-1.4'));
  assert(content.includes('APPROVED IN APP - supervisor review recorded'));
  assert(content.includes('UNSIGNED / NOT APPROVED - pending'));
  assert(content.includes('Typed names are not verified signatures'));
  assert(content.includes('Host Reviewer'));
});
