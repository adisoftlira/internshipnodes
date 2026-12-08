export const registrationRoles = new Set(['student', 'hostSupervisor', 'universityCoordinator']);
export const ugandaRegions = new Set(['Central', 'Eastern', 'Northern', 'Western']);

export class RegistrationValidationError extends Error {
  constructor(readonly code: 'invalid-argument' | 'failed-precondition', message: string) { super(message); }
}

function text(value: unknown, field: string, max = 4000, required = false): string {
  if (typeof value !== 'string') throw new RegistrationValidationError('invalid-argument', `${field} must be text.`);
  const clean = value.trim();
  if (required && !clean) throw new RegistrationValidationError('invalid-argument', `${field} is required.`);
  if (clean.length > max) throw new RegistrationValidationError('invalid-argument', `${field} must be ${max} characters or fewer.`);
  return clean;
}

function emailText(value: unknown, field: string, required = false) {
  const clean = text(value ?? '', field, 254, required).toLowerCase();
  if (clean && !/^([^\s@]+)@([^\s@]+)\.[^\s@]+$/.test(clean)) throw new RegistrationValidationError('invalid-argument', `${field} must be a valid email address.`);
  return clean;
}

function urlText(value: unknown, field: string) {
  const clean = text(value ?? '', field, 500);
  if (!clean) return '';
  try {
    const url = new URL(clean);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error();
  } catch {
    throw new RegistrationValidationError('invalid-argument', `${field} must be a valid http or https URL.`);
  }
  return clean;
}

function choiceText(value: unknown, field: string, choices: readonly string[], required = false) {
  const clean = text(value ?? '', field, 80, required);
  if (clean && !choices.includes(clean)) throw new RegistrationValidationError('invalid-argument', `Choose a valid ${field}.`);
  return clean;
}

export function validateRegistrationMetadata(metadata: Record<string, unknown> | undefined) {
  const roleValue = typeof metadata?.registration_role === 'string' ? metadata.registration_role : 'student';
  if (!registrationRoles.has(roleValue)) throw new RegistrationValidationError('failed-precondition', 'Public registration supports student, host organisation, or university coordinator accounts only.');
  if (metadata?.terms_accepted !== true || metadata?.privacy_accepted !== true) throw new RegistrationValidationError('failed-precondition', 'Terms of Service and Privacy Policy acceptance is required.');
  const result: Record<string, unknown> = {
    role: roleValue,
    displayName: text(metadata?.display_name ?? '', 'displayName', 120, true),
    phone: text(metadata?.phone ?? '', 'phone', 40, true),
    town: text(metadata?.town ?? '', 'town', 100, true),
    region: text(metadata?.region ?? '', 'region', 30, true),
    termsAccepted: true,
    privacyAccepted: true,
  };
  if (!ugandaRegions.has(String(result.region))) throw new RegistrationValidationError('invalid-argument', 'Choose a valid Uganda region.');
  if (roleValue === 'student') {
    result.institutionName = text(metadata?.institution_name ?? '', 'institutionName', 180, true);
    result.course = text(metadata?.course ?? '', 'course', 180, true);
    result.studyYear = text(metadata?.study_year ?? '', 'studyYear', 40, true);
    result.graduationYear = text(metadata?.graduation_year ?? '', 'graduationYear', 4);
    result.skillsAndInterests = text(metadata?.skills_and_interests ?? '', 'skillsAndInterests', 500);
  } else {
    result.position = text(metadata?.position ?? '', 'position', 120, true);
    result.contactEmail = emailText(metadata?.contact_email, 'contactEmail', true);
    const affiliationField = roleValue === 'hostSupervisor' ? 'organizationName' : 'institutionName';
    result[affiliationField] = text(metadata?.[roleValue === 'hostSupervisor' ? 'organization_name' : 'institution_name'] ?? '', affiliationField, 180, true);
    if (roleValue === 'hostSupervisor') {
      result.organizationType = text(metadata?.organization_type ?? '', 'organizationType', 60, true);
      result.organizationAddress = text(metadata?.organization_address ?? '', 'organizationAddress', 300, true);
      result.organizationDescription = text(metadata?.organization_description ?? '', 'organizationDescription', 2000);
      result.organizationWebsite = urlText(metadata?.organization_website, 'organizationWebsite');
      result.organizationOfficialPhone = text(metadata?.organization_official_phone ?? '', 'organizationOfficialPhone', 40);
      result.organizationRegistrationNumber = text(metadata?.organization_registration_number ?? '', 'organizationRegistrationNumber', 120);
      result.internsPerCycle = choiceText(metadata?.interns_per_cycle, 'internsPerCycle', ['1-2', '3-5', '6-10', '10+']);
      result.namedSupervisorsAvailable = choiceText(metadata?.named_supervisors_available, 'namedSupervisorsAvailable', ['1', '2', '3 or more']);
      result.placementAreas = text(metadata?.placement_areas ?? '', 'placementAreas', 1000);
    } else {
      result.institutionType = text(metadata?.institution_type ?? '', 'institutionType', 60, true);
      result.institutionAddress = text(metadata?.institution_address ?? '', 'institutionAddress', 300, true);
      result.department = text(metadata?.department ?? '', 'department', 180, true);
      result.institutionWebsite = urlText(metadata?.institution_website, 'institutionWebsite');
      result.officialInstitutionalEmail = emailText(metadata?.official_institutional_email, 'officialInstitutionalEmail');
      result.accreditationDetails = text(metadata?.accreditation_details ?? '', 'accreditationDetails', 1000);
      result.facultiesParticipating = text(metadata?.faculties_participating ?? '', 'facultiesParticipating', 500);
      result.studentsExpectedOnPlacement = choiceText(metadata?.students_expected_on_placement, 'studentsExpectedOnPlacement', ['Under 50', '50-200', '200-500', '500+']);
    }
  }
  return result as Record<string, unknown> & { role: 'student' | 'hostSupervisor' | 'universityCoordinator'; displayName: string; phone: string; town: string; region: string; termsAccepted: true; privacyAccepted: true };
}
