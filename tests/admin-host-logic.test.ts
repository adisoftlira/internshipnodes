import { assertEquals } from 'jsr:@std/assert@1';
import { canReadNotification } from '../supabase/functions/_shared/workflowLogic.ts';
import { canAccessSupportConversation, canSendSupportReply, canSupervisorAccessPlacement, canSupervisorAccessStudentAttachment, canTransitionPlacementChangeRequest, canTransitionSupportConversation, canReviewContentReport, canTransitionContentReport } from '../supabase/functions/_shared/adminHostLogic.ts';

const host = { uid: 'host-a', role: 'hostSupervisor', status: 'active', organizationId: 'org-a' };
const placement = { studentUid: 'student-a', supervisorUid: 'host-a', organizationId: 'org-a' };
Deno.test('verified assigned host scope rejects cross-host, unverified, inactive and unrelated placement access', () => {
  assertEquals(canSupervisorAccessPlacement(host, placement, 'host-a', 'org-a'), true);
  assertEquals(canSupervisorAccessPlacement(host, placement, 'host-b', 'org-a'), false);
  assertEquals(canSupervisorAccessPlacement(host, { ...placement, supervisorUid: 'host-b' }, 'host-a', 'org-a'), false);
  assertEquals(canSupervisorAccessPlacement(host, { ...placement, organizationId: 'org-b' }, 'host-a', 'org-a'), false);
  assertEquals(canSupervisorAccessPlacement(host, placement, 'host-a', ''), false);
  assertEquals(canSupervisorAccessPlacement({ ...host, status: 'disabled' }, placement, 'host-a', 'org-a'), false);
});
Deno.test('student CV access requires the assigned student and exact verified host placement', () => {
  assertEquals(canSupervisorAccessStudentAttachment(host, placement, 'host-a', 'student-a', 'org-a'), true);
  assertEquals(canSupervisorAccessStudentAttachment(host, placement, 'host-a', 'student-b', 'org-a'), false);
  assertEquals(canSupervisorAccessStudentAttachment(host, null, 'host-a', 'student-a', 'org-a'), false);
  assertEquals(canSupervisorAccessStudentAttachment(host, placement, 'host-b', 'student-a', 'org-a'), false);
});
Deno.test('placement change proposals must be approved before publish and cannot transition twice', () => {
  assertEquals(canTransitionPlacementChangeRequest('pending', 'approved'), true);
  assertEquals(canTransitionPlacementChangeRequest('pending', 'rejected'), true);
  assertEquals(canTransitionPlacementChangeRequest('approved', 'published'), true);
  assertEquals(canTransitionPlacementChangeRequest('pending', 'published'), false);
  assertEquals(canTransitionPlacementChangeRequest('rejected', 'published'), false);
  assertEquals(canTransitionPlacementChangeRequest('published', 'approved'), false);
});
Deno.test('support conversation privacy is host-owner-only unless the actor is an active admin', () => {
  const conversation = { hostUid: 'host-a', organizationId: 'org-a' };
  assertEquals(canAccessSupportConversation(conversation, host, false), true);
  assertEquals(canAccessSupportConversation(conversation, { ...host, uid: 'host-b' }, false), false);
  assertEquals(canAccessSupportConversation(conversation, { ...host, organizationId: 'org-b' }, false), false);
  assertEquals(canAccessSupportConversation(conversation, { uid: 'admin-a', role: 'platformAdmin' }, true), true);
  assertEquals(canAccessSupportConversation(conversation, { uid: 'student-a', role: 'student' }, false), false);
});
Deno.test('closed support threads block host messages while admins can reply and status transitions are explicit', () => {
  assertEquals(canSendSupportReply({ status: 'open' }, host, false), true);
  assertEquals(canSendSupportReply({ status: 'closed' }, host, false), false);
  assertEquals(canSendSupportReply({ status: 'closed' }, { role: 'platformAdmin' }, true), true);
  assertEquals(canTransitionSupportConversation('open', 'waitingForHost'), true);
  assertEquals(canTransitionSupportConversation('waitingForHost', 'closed'), true);
  assertEquals(canTransitionSupportConversation('open', 'published'), false);
});
Deno.test('only platform administrators may review reported content', () => {
  assertEquals(canReviewContentReport('platformAdmin'), true);
  assertEquals(canReviewContentReport('hostSupervisor'), false);
  assertEquals(canReviewContentReport('student'), false);
});

Deno.test('support, placement-change and logbook notifications remain owner-scoped', () => {
  for (const type of ['supportReply', 'placementChangeRequest', 'logbookReview', 'contentReportStatus']) {
    assertEquals(canReadNotification({ recipientUid: 'host-a' }, { uid: 'host-a', role: 'hostSupervisor' }), true);
    assertEquals(canReadNotification({ recipientUid: 'host-a' }, { uid: 'host-b', role: 'hostSupervisor' }), false);
  }
  assertEquals(canReadNotification({ recipientRole: 'platformAdmin' }, { uid: 'admin-a', role: 'platformAdmin' }), true);
  assertEquals(canReadNotification({ recipientRole: 'platformAdmin' }, { uid: 'host-a', role: 'hostSupervisor' }), false);
});

Deno.test('reported-content moderation closes terminal reports after one final decision', () => {
  assertEquals(canTransitionContentReport('new', 'underReview'), true);
  assertEquals(canTransitionContentReport('underReview', 'actionTaken'), true);
  assertEquals(canTransitionContentReport('underReview', 'dismissed'), true);
  assertEquals(canTransitionContentReport('actionTaken', 'dismissed'), false);
  assertEquals(canTransitionContentReport('dismissed', 'actionTaken'), false);
});
