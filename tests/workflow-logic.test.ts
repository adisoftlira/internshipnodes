import { assertEquals, assertThrows } from 'jsr:@std/assert@1';
import {
  canAccessCoordinatorInstitution,
  canEditLogbookEntry,
  canReadNotification,
  getRegistrationReviewTransition,
  canSaveRequestDerivedListingStatus,
  canTransitionPlacementRequest,
  canWithdrawApplication,
  isStudentLogbookEntryOwner,
  validateLogbookEntry,
  validatePlacementRequest,
  WorkflowValidationError,
} from '../supabase/functions/_shared/workflowLogic.ts';

const request = {
  titleOrField: 'Community health placement',
  internsRequired: 4,
  requiredProgramsSkills: 'Public health or community development',
  town: 'Gulu',
  region: 'Northern',
  durationWeeks: 12,
  expectedStartDate: '2027-02-01',
  applicationDeadline: '2027-01-15',
  compensation: 'Transport allowance',
  supervisorName: 'A. Supervisor',
  supervisorEmail: 'supervisor@example.org',
  supervisorPhone: '+256700000000',
  additionalRequirements: 'University introduction letter',
};

Deno.test('placement request validates all required host submission fields', () => {
  const result = validatePlacementRequest(request);
  assertEquals(result.internsRequired, 4);
  assertEquals(result.expectedStartDate, '2027-02-01');
  assertEquals(result.compensation, 'Transport allowance');
});

Deno.test('placement requests reject invalid region, invalid email, and deadline after start', () => {
  assertThrows(() => validatePlacementRequest({ ...request, region: 'Nairobi' }), WorkflowValidationError);
  assertThrows(() => validatePlacementRequest({ ...request, supervisorEmail: 'not-an-email' }), WorkflowValidationError);
  assertThrows(() => validatePlacementRequest({ ...request, applicationDeadline: '2027-02-02' }), WorkflowValidationError);
});

Deno.test('submitted logbook entries require date range, theory, activities, lessons and valid hours', () => {
  const entry = validateLogbookEntry({ week: 2, hours: 36, dateStart: '2027-01-04', dateEnd: '2027-01-10', topic: 'Inventory', theory: 'Stock control', tasks: 'Counted stock', lessons: 'Reconciled records' }, true);
  assertEquals(entry.hours, 36);
  assertThrows(() => validateLogbookEntry({ week: 2, hours: 36, topic: 'Inventory', tasks: 'Counted stock' }, true), WorkflowValidationError);
  assertThrows(() => validateLogbookEntry({ week: 2, hours: 169 }, false), WorkflowValidationError);
});

Deno.test('only still-applied applications can be withdrawn and only draft/returned logbooks can be edited', () => {
  assertEquals(canWithdrawApplication('applied'), true);
  assertEquals(canWithdrawApplication('underReview'), false);
  assertEquals(canWithdrawApplication('accepted'), false);
  assertEquals(canEditLogbookEntry('draft'), true);
  assertEquals(canEditLogbookEntry('returned'), true);
  assertEquals(canEditLogbookEntry('changesRequested'), true);
  assertEquals(canEditLogbookEntry('signed'), false);
});

Deno.test('student logbook reads require the entry owner UID to match the signed-in profile UID', () => {
  assertEquals(isStudentLogbookEntryOwner('student-1', 'student-1'), true);
  assertEquals(isStudentLogbookEntryOwner('student-2', 'student-1'), false);
  assertEquals(isStudentLogbookEntryOwner('', 'student-1'), false);
  assertEquals(isStudentLogbookEntryOwner(undefined, 'student-1'), false);
});

Deno.test('placement requests follow the pending-review-approval-publication sequence', () => {
  assertEquals(canTransitionPlacementRequest('pending', 'underReview'), true);
  assertEquals(canTransitionPlacementRequest('pending', 'rejected'), true);
  assertEquals(canTransitionPlacementRequest('underReview', 'approved'), true);
  assertEquals(canTransitionPlacementRequest('approved', 'published'), true);
  assertEquals(canTransitionPlacementRequest('pending', 'published'), false);
  assertEquals(canTransitionPlacementRequest('published', 'rejected'), false);
});

Deno.test('request-derived draft listings cannot be published or archived outside the publication workflow', () => {
  assertEquals(canSaveRequestDerivedListingStatus('draft', 'draft'), true);
  assertEquals(canSaveRequestDerivedListingStatus('draft', 'published'), false);
  assertEquals(canSaveRequestDerivedListingStatus('draft', 'archived'), false);
  assertEquals(canSaveRequestDerivedListingStatus('published', 'archived'), true);
  assertEquals(canSaveRequestDerivedListingStatus('archived', 'published'), false);
});

Deno.test('notifications are readable only by their owner or explicitly targeted role', () => {
  assertEquals(canReadNotification({ recipientUid: 'student-1' }, { uid: 'student-1', role: 'student' }), true);
  assertEquals(canReadNotification({ recipientRole: 'student' }, { uid: 'student-2', role: 'student' }), true);
  assertEquals(canReadNotification({ recipientUid: 'student-1' }, { uid: 'student-2', role: 'student' }), false);
  assertEquals(canReadNotification({ recipientRole: 'student' }, { uid: 'host-1', role: 'hostSupervisor' }), false);
});

Deno.test('coordinator institution scope does not include unrelated or missing affiliations', () => {
  assertEquals(canAccessCoordinatorInstitution('institution-1', 'institution-1'), true);
  assertEquals(canAccessCoordinatorInstitution('institution-1', 'institution-2'), false);
  assertEquals(canAccessCoordinatorInstitution('', 'institution-1'), false);
  assertEquals(canAccessCoordinatorInstitution('institution-1', undefined), false);
});
Deno.test('registration approval accepts a pending affiliation or an already verified one', () => {
  assertEquals(getRegistrationReviewTransition('pending', 'pending', 'approved'), 'apply');
  assertEquals(getRegistrationReviewTransition('pending', 'verified', 'approved'), 'apply');
});
Deno.test('registration approval is idempotent after both account and affiliation are active', () => {
  assertEquals(getRegistrationReviewTransition('active', 'verified', 'approved'), 'already-approved');
  assertEquals(getRegistrationReviewTransition('active', 'pending', 'approved'), 'profile-not-pending');
});
Deno.test('registration approval still blocks rejected or missing affiliations and non-pending profiles', () => {
  assertEquals(getRegistrationReviewTransition('pending', 'rejected', 'approved'), 'affiliation-not-pending');
  assertEquals(getRegistrationReviewTransition('pending', undefined, 'approved'), 'affiliation-not-pending');
  assertEquals(getRegistrationReviewTransition('rejected', 'pending', 'approved'), 'profile-not-pending');
  assertEquals(getRegistrationReviewTransition('pending', 'verified', 'rejected'), 'affiliation-not-pending');
});
