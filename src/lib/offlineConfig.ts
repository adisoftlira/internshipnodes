export const OFFLINE_CACHE_ACTIONS = new Set([
  'getPublicInternshipListings', 'getPublicInternshipDetail', 'getPublicContent', 'getPublicSitePage',
  'getPublicSiteSettings', 'getPublicInstitutions', 'getPublicInstitutionDetail', 'getPublicOrganizations',
  'getPublicOrganizationDetail', 'getPublicInsights', 'getPublicStudentDirectory', 'getPublicStudentProfile',
  'getPublicSiteImages', 'getPublishedLegalDocuments', 'getPublishedLegalDocument',
  'whoAmI',
  'getMyDashboard', 'getMyApplicationDetails', 'getMySavedPlacements', 'getMyCvDocuments',
  'getMyCvDocument', 'getMyLogbookWorkspace', 'getMyStudentServiceRequests', 'getStudentServiceRequest',
  'getMySkills', 'getMyNotifications',
]);

export const OFFLINE_QUEUE_ACTIONS = new Set(['saveMyPlacement', 'removeMySavedPlacement', 'updateMyCvDocumentContent']);

export class OfflineDataUnavailableError extends Error {
  readonly code = 'OFFLINE_DATA_UNAVAILABLE';
  constructor(message = 'This information has not been saved on this device yet. Connect to the internet to load it.') {
    super(message);
    this.name = 'OfflineDataUnavailableError';
  }
}

export class OfflineActionError extends Error {
  readonly code = 'OFFLINE_ACTION_REQUIRES_INTERNET';
  constructor(message = "You're offline. This action needs an internet connection, so it has not been submitted.") {
    super(message);
    this.name = 'OfflineActionError';
  }
}

export function accountIdFromToken(token?: string): string {
  if (!token) return 'public';
  try {
    const payload = token.split('.')[1];
    if (!payload) return 'public';
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
    const decoded = JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '='))) as { sub?: string };
    return typeof decoded.sub === 'string' && decoded.sub ? decoded.sub : 'public';
  } catch {
    return 'public';
  }
}

export function isOffline() {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export function isNetworkFailure(cause: unknown): boolean {
  if (isOffline()) return true;
  if (cause instanceof TypeError) return true;
  if (cause && typeof cause === 'object' && 'status' in cause) {
    const status = Number((cause as { status?: number }).status);
    return status === 0 || status >= 500 || status === 408 || status === 425 || status === 429;
  }
  return false;
}

/**
 * Only a lost connection belongs in the offline queue. An HTTP 5xx means the
 * server was reached but rejected the write; queueing that as an "offline"
 * change would hide a real save failure and could replay a stale snapshot.
 */
export function isQueueableFailure(cause: unknown): boolean {
  if (isOffline()) return true;
  if (cause instanceof TypeError) return true;
  if (cause && typeof cause === 'object' && 'status' in cause) {
    const status = Number((cause as { status?: number }).status);
    return status === 0 || status === 408 || status === 425 || status === 429;
  }
  return false;
}
