export type CoordinatorFilters = {
  status: string;
  course: string;
  overdue: 'any' | 'yes' | 'no' | 'unknown';
  from: string;
  to: string;
};

export type CoordinatorPlacementLike = {
  status?: unknown;
  course?: unknown;
  startDate?: unknown;
  endDate?: unknown;
  overdue?: unknown;
  overdueState?: unknown;
};

export function canOpenCoordinatorDashboard(signedIn: boolean, profile: { role?: unknown; status?: unknown } | null | undefined): boolean {
  return signedIn && profile?.role === 'universityCoordinator' && profile.status === 'active';
}

export function canAccessCoordinatorWorkspace(input: {
  actorRole?: unknown;
  profileRole?: unknown;
  profileStatus?: unknown;
  institutionId?: unknown;
  institutionStatus?: unknown;
}): boolean {
  return input.actorRole === 'universityCoordinator'
    && input.profileRole === 'universityCoordinator'
    && input.profileStatus === 'active'
    && typeof input.institutionId === 'string'
    && input.institutionId.length > 0
    && input.institutionStatus === 'verified';
}

export function canReadCoordinatorInstitutionRow(institutionId: unknown, recordInstitutionId: unknown): boolean {
  return typeof institutionId === 'string' && institutionId.length > 0
    && typeof recordInstitutionId === 'string' && recordInstitutionId === institutionId;
}

function dateValue(value: unknown): number | null {
  const parsed = value instanceof Date ? value.getTime() : typeof value === 'string' ? Date.parse(value) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

export function matchesCoordinatorPlacement(item: CoordinatorPlacementLike, filters: CoordinatorFilters): boolean {
  if (filters.status && item.status !== filters.status) return false;
  if (filters.course) {
    const course = typeof item.course === 'string' ? item.course.toLocaleLowerCase() : '';
    if (!course.includes(filters.course.trim().toLocaleLowerCase())) return false;
  }
  const overdueState = typeof item.overdueState === 'string' ? item.overdueState : item.overdue === true ? 'overdue' : 'current';
  if (filters.overdue === 'yes' && overdueState !== 'overdue') return false;
  if (filters.overdue === 'no' && overdueState !== 'current') return false;
  if (filters.overdue === 'unknown' && overdueState !== 'unknown') return false;
  const from = filters.from ? Date.parse(`${filters.from}T00:00:00.000Z`) : Number.NaN;
  const to = filters.to ? Date.parse(`${filters.to}T23:59:59.999Z`) : Number.NaN;
  const start = dateValue(item.startDate);
  const end = dateValue(item.endDate);
  if (filters.from && (!Number.isFinite(from) || end === null || end < from)) return false;
  if (filters.to && (!Number.isFinite(to) || start === null || start > to)) return false;
  return true;
}

export function normalizeCoordinatorPageSize(value: unknown, fallback = 20, maximum = 25): number {
  const parsed = typeof value === 'number' ? Math.floor(value) : typeof value === 'string' ? Math.floor(Number(value)) : Number.NaN;
  return Number.isFinite(parsed) ? Math.min(maximum, Math.max(1, parsed)) : fallback;
}

export function coordinatorReportCoverage(input: {
  institutionName: string;
  filters: CoordinatorFilters;
  loaded: number;
  scanned: number;
  hasMore: boolean;
  logbookLimit: number;
  skillLimit: number;
  endorsementLimit: number;
  visitLoaded: number;
  visitHasMore: boolean;
}): string {
  const filters: string[] = [];
  if (input.filters.status) filters.push(`status ${input.filters.status}`);
  if (input.filters.course) filters.push(`course matching “${input.filters.course}”`);
  if (input.filters.overdue !== 'any') filters.push(`overdue ${input.filters.overdue}`);
  if (input.filters.from || input.filters.to) filters.push(`placement dates ${input.filters.from || 'any'} to ${input.filters.to || 'any'}`);
  const filterText = filters.length ? filters.join(', ') : 'none';
  return `${input.institutionName}. Filters: ${filterText}. ${input.loaded} placement${input.loaded === 1 ? '' : 's'} shown${input.hasMore ? ' (more available)' : ''}. Logbook entries are summarised up to ${input.logbookLimit} per placement, skills up to ${input.skillLimit} per student and endorsements up to ${input.endorsementLimit} per skill. Visits: ${input.visitLoaded}${input.visitHasMore ? ' (more available)' : ''}.`;
}

export function coordinatorCoverageSummary(input: {
  loaded: number;
  hasMore: boolean;
  visitLoaded: number;
  visitHasMore: boolean;
}): string {
  if (input.loaded === 0) return 'No placements found for the current filters.';
  const placements = `${input.loaded} placement${input.loaded === 1 ? '' : 's'} shown${input.hasMore ? ' (more available)' : ''}`;
  const visits = input.visitLoaded === 0 ? 'no visit records' : `${input.visitLoaded} visit record${input.visitLoaded === 1 ? '' : 's'}${input.visitHasMore ? ' (more available)' : ''}`;
  return `${placements} · ${visits}.`;
}

export function selectCoordinatorPage<T extends { id: string }>(rows: T[], pageSize: number): { rows: T[]; nextCursor: string | null } {
  const size = normalizeCoordinatorPageSize(pageSize);
  const selected = rows.slice(0, size);
  return { rows: selected, nextCursor: rows.length > size ? selected.at(-1)?.id ?? null : null };
}
