export class WorkflowValidationError extends Error {
  constructor(readonly field: string, message: string) {
    super(message);
    this.name = 'WorkflowValidationError';
  }
}

export type PlacementRequestFields = {
  titleOrField: string;
  internsRequired: number;
  requiredProgramsSkills: string;
  town: string;
  region: string;
  durationWeeks: number;
  expectedStartDate: string;
  applicationDeadline: string;
  compensation: string;
  supervisorName: string;
  supervisorEmail: string;
  supervisorPhone: string;
  additionalRequirements: string;
};

export type LogbookEntryFields = {
  week: number;
  dateStart: string;
  dateEnd: string;
  topic: string;
  theory: string;
  tasks: string;
  result: string;
  challenges: string;
  lessons: string;
  hours: number;
  notes: string;
};

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new WorkflowValidationError('data', 'A data object is required.');
  }
  return value as Record<string, unknown>;
}

function clean(value: unknown, field: string, max: number, required = false): string {
  if (typeof value !== 'string') throw new WorkflowValidationError(field, `${field} must be text.`);
  const result = value.trim();
  if (required && !result) throw new WorkflowValidationError(field, `${field} is required.`);
  if (result.length > max) throw new WorkflowValidationError(field, `${field} must be ${max} characters or fewer.`);
  return result;
}

function dateOnly(value: string, field: string, required: boolean): string {
  if (!value && !required) return '';
  const parsed = new Date(`${value}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new WorkflowValidationError(field, `${field} must be a valid date.`);
  }
  return value;
}

function integer(value: unknown, field: string, minimum: number, maximum: number, required = true): number {
  if (!required && (value === '' || value === null || value === undefined)) return 0;
  const result = Number(value);
  if (!Number.isInteger(result) || result < minimum || result > maximum) {
    throw new WorkflowValidationError(field, `${field} must be a whole number from ${minimum} to ${maximum}.`);
  }
  return result;
}

export function validatePlacementRequest(value: unknown): PlacementRequestFields {
  const input = object(value);
  const regions = new Set(['Central', 'Eastern', 'Northern', 'Western']);
  const titleOrField = clean(input.titleOrField, 'Placement title or field', 140, true);
  const internsRequired = integer(input.internsRequired, 'Number of interns required', 1, 500);
  const requiredProgramsSkills = clean(input.requiredProgramsSkills, 'Required course, programme, or skills', 2000, true);
  const town = clean(input.town, 'Location', 120, true);
  const region = clean(input.region, 'Region', 30, true);
  if (!regions.has(region)) throw new WorkflowValidationError('region', 'Choose a valid Uganda region.');
  const durationWeeks = integer(input.durationWeeks, 'Internship duration in weeks', 1, 104);
  const expectedStartDate = dateOnly(clean(input.expectedStartDate, 'Expected start date', 10, true), 'Expected start date', true);
  const applicationDeadline = dateOnly(clean(input.applicationDeadline, 'Application deadline', 10, true), 'Application deadline', true);
  if (applicationDeadline >= expectedStartDate) throw new WorkflowValidationError('applicationDeadline', 'The application deadline must be before the expected start date.');
  const compensation = clean(input.compensation ?? '', 'Compensation, stipend, or transport information', 500);
  const supervisorName = clean(input.supervisorName, 'Supervisor name', 120, true);
  const supervisorEmail = clean(input.supervisorEmail, 'Supervisor email', 254, true);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supervisorEmail)) throw new WorkflowValidationError('supervisorEmail', 'Enter a valid supervisor email address.');
  const supervisorPhone = clean(input.supervisorPhone ?? '', 'Supervisor phone', 40);
  const additionalRequirements = clean(input.additionalRequirements ?? '', 'Additional requirements or instructions', 2000);
  return { titleOrField, internsRequired, requiredProgramsSkills, town, region, durationWeeks, expectedStartDate, applicationDeadline, compensation, supervisorName, supervisorEmail, supervisorPhone, additionalRequirements };
}

export function validateLogbookEntry(value: unknown, submitted: boolean): LogbookEntryFields {
  const input = object(value);
  const week = integer(input.week, 'Week number', 1, 52);
  const hours = integer(input.hours, 'Hours worked', submitted ? 1 : 0, 168, submitted || input.hours !== '' && input.hours !== undefined && input.hours !== null);
  const dateStart = dateOnly(clean(input.dateStart ?? '', 'Start date', 10), 'Start date', false);
  const dateEnd = dateOnly(clean(input.dateEnd ?? '', 'End date', 10), 'End date', false);
  if (Boolean(dateStart) !== Boolean(dateEnd)) throw new WorkflowValidationError('dateRange', 'Provide both the start and end date for this week.');
  if (dateStart && dateEnd && dateEnd < dateStart) throw new WorkflowValidationError('dateRange', 'The end date must not be before the start date.');
  const topic = clean(input.topic ?? '', 'Learning focus', 120);
  const theory = clean(input.theory ?? '', 'Theory or knowledge applied', 1500);
  const tasks = clean(input.tasks ?? '', 'Activities and tasks', 2000);
  const result = clean(input.result ?? '', 'Results', 1500);
  const challenges = clean(input.challenges ?? '', 'Challenges', 1500);
  const lessons = clean(input.lessons ?? '', 'Lessons learned', 1500);
  const notes = clean(input.notes ?? '', 'Supporting notes', 1500);
  if (submitted && (!dateStart || !dateEnd || !topic || !theory || !tasks || !lessons)) {
    throw new WorkflowValidationError('entry', 'A submitted entry needs a date range, learning focus, theory applied, activities, and lessons learned.');
  }
  return { week, dateStart, dateEnd, topic, theory, tasks, result, challenges, lessons, hours, notes };
}

export function canWithdrawApplication(status: unknown): boolean {
  return status === 'applied';
}

export function canEditLogbookEntry(status: unknown): boolean {
  return status === 'draft' || status === 'returned' || status === 'changesRequested';
}

export function isStudentLogbookEntryOwner(entryStudentUid: unknown, actorUid: string): boolean {
  return typeof entryStudentUid === 'string' && entryStudentUid.length > 0 && entryStudentUid === actorUid;
}

export function canSignLogbookEntry(actor: { role: unknown; uid: string }, assignedSupervisorUid: unknown, verifiedHost: boolean): boolean {
  return actor.role === 'hostSupervisor' && verifiedHost && typeof assignedSupervisorUid === 'string' && assignedSupervisorUid.length > 0 && assignedSupervisorUid === actor.uid;
}

export function canDownloadLogbookAttachment(actor: { role: unknown; uid: string; active: boolean }, studentUid: string, assignedVerifiedSupervisor: boolean): boolean {
  if (!actor.active) return false;
  if (actor.role === 'student') return actor.uid === studentUid && Boolean(studentUid);
  if (actor.role === 'platformAdmin') return true;
  return actor.role === 'hostSupervisor' && assignedVerifiedSupervisor;
}

export function canTransitionPlacementRequest(from: unknown, to: unknown): boolean {
  if (from === 'pending') return to === 'underReview' || to === 'changesRequested' || to === 'approved' || to === 'rejected';
  if (from === 'underReview') return to === 'changesRequested' || to === 'approved' || to === 'rejected';
  if (from === 'changesRequested') return to === 'underReview';
  if (from === 'approved') return to === 'published';
  return false;
}

export function canSaveRequestDerivedListingStatus(from: unknown, to: unknown): boolean {
  if (from === 'draft') return to === 'draft';
  if (from === 'published') return to === 'published' || to === 'archived';
  if (from === 'archived') return to === 'archived';
  return false;
}

export function canReadNotification(notification: { recipientUid?: unknown; recipientRole?: unknown }, actor: { uid: string; role: string }): boolean {
  return notification.recipientUid === actor.uid || notification.recipientRole === actor.role;
}

export function canAccessCoordinatorInstitution(coordinatorInstitutionId: unknown, recordInstitutionId: unknown): boolean {
  return typeof coordinatorInstitutionId === 'string' && coordinatorInstitutionId.length > 0 && coordinatorInstitutionId === recordInstitutionId;
}
export type RegistrationReviewDecision = 'approved' | 'rejected';
export type RegistrationReviewTransition = 'apply' | 'already-approved' | 'profile-not-pending' | 'affiliation-not-pending';
export function getRegistrationReviewTransition(
  profileStatus: unknown,
  affiliationStatus: unknown,
  decision: RegistrationReviewDecision,
): RegistrationReviewTransition {
  if (decision === 'approved' && profileStatus === 'active' && affiliationStatus === 'verified') return 'already-approved';
  if (profileStatus !== 'pending') return 'profile-not-pending';
  if (decision === 'approved' && (affiliationStatus === 'pending' || affiliationStatus === 'verified')) return 'apply';
  if (decision === 'rejected' && affiliationStatus === 'pending') return 'apply';
  return 'affiliation-not-pending';
}
