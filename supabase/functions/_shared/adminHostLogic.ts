export type HostProfile = { uid: string; role: string; status: string; organizationId?: string };
export type PlacementScope = { studentUid?: unknown; supervisorUid?: unknown; organizationId?: unknown };
export function canSupervisorAccessPlacement(profile: HostProfile, placement: PlacementScope, actorUid: string, verifiedOrganizationId: string): boolean {
  return profile.uid === actorUid && profile.role === 'hostSupervisor' && profile.status === 'active'
    && Boolean(verifiedOrganizationId) && profile.organizationId === verifiedOrganizationId
    && placement.supervisorUid === actorUid && placement.organizationId === verifiedOrganizationId;
}
export function canSupervisorAccessStudentAttachment(profile: HostProfile, placement: PlacementScope | null, actorUid: string, studentUid: string, verifiedOrganizationId: string): boolean {
  return Boolean(placement && placement.studentUid === studentUid && canSupervisorAccessPlacement(profile, placement, actorUid, verifiedOrganizationId));
}
export type ChangeRequestStatus = 'pending' | 'approved' | 'rejected' | 'published';
export function canTransitionPlacementChangeRequest(from: unknown, to: unknown): boolean {
  if (from === 'pending') return to === 'approved' || to === 'rejected';
  if (from === 'approved') return to === 'published';
  return false;
}
export function canAccessSupportConversation(conversation: { hostUid?: unknown; organizationId?: unknown }, actor: { uid: string; role: string; organizationId?: string }, isAdmin: boolean): boolean {
  return isAdmin || (actor.role === 'hostSupervisor' && conversation.hostUid === actor.uid && conversation.organizationId === actor.organizationId);
}
export function canSendSupportReply(conversation: { status?: unknown }, actor: { role: string }, isAdmin: boolean): boolean {
  return isAdmin || (actor.role === 'hostSupervisor' && conversation.status !== 'closed');
}
export function canTransitionSupportConversation(from: unknown, to: unknown): boolean {
  return (from === 'open' && (to === 'waitingForHost' || to === 'closed'))
    || (from === 'waitingForHost' && (to === 'open' || to === 'closed'))
    || (from === 'closed' && to === 'open');
}
export function canReviewContentReport(role: unknown): boolean { return role === 'platformAdmin'; }
export function canTransitionContentReport(from: unknown, to: unknown): boolean {
  if (from === 'new') return ['underReview', 'dismissed', 'actionTaken'].includes(String(to));
  if (from === 'underReview') return ['underReview', 'dismissed', 'actionTaken'].includes(String(to));
  return false;
}
