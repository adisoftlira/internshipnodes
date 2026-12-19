export type ProfileEditableRole =
  | 'student'
  | 'hostSupervisor'
  | 'universityCoordinator'
  | 'institutionAdmin'
  | 'platformAdmin';

export const PROFILE_FIELD_COLUMNS = {
  displayName: 'display_name',
  phone: 'phone',
  town: 'town',
  region: 'region',
  position: 'position',
  contactEmail: 'contact_email',
  course: 'course',
  studyYear: 'study_year',
  graduationYear: 'graduation_year',
  skillsAndInterests: 'skills_and_interests',
  preferredInternshipField: 'preferred_internship_field',
  preferredInternshipLocation: 'preferred_internship_location',
  directoryVisible: 'directory_visible',
  biography: 'biography',
  education: 'education',
  experience: 'experience',
  linkedinUrl: 'linkedin_url',
  portfolioUrl: 'portfolio_url',
  githubUrl: 'github_url',
  directoryVisibility: 'directory_visibility',
  organizationType: 'organization_type',
  organizationAddress: 'organization_address',
  organizationDescription: 'organization_description',
  organizationWebsite: 'organization_website',
  organizationOfficialPhone: 'organization_official_phone',
  organizationRegistrationNumber: 'organization_registration_number',
  institutionType: 'institution_type',
  institutionAddress: 'institution_address',
  department: 'department',
  institutionWebsite: 'institution_website',
  officialInstitutionalEmail: 'official_institutional_email',
  accreditationDetails: 'accreditation_details',
} as const;

export type ProfileEditableField = keyof typeof PROFILE_FIELD_COLUMNS;

const commonFields = ['displayName', 'phone', 'town', 'region', 'contactEmail'] as const satisfies readonly ProfileEditableField[];

export const PROFILE_EDIT_FIELDS_BY_ROLE = {
  student: [
    ...commonFields,
    'course', 'studyYear', 'graduationYear', 'skillsAndInterests', 'preferredInternshipField',
    'preferredInternshipLocation', 'directoryVisible', 'biography', 'education', 'experience',
    'linkedinUrl', 'portfolioUrl', 'githubUrl', 'directoryVisibility',
  ],
  hostSupervisor: [
    ...commonFields,
    'position', 'organizationType', 'organizationAddress', 'organizationDescription',
    'organizationWebsite', 'organizationOfficialPhone', 'organizationRegistrationNumber',
  ],
  universityCoordinator: [
    ...commonFields,
    'position', 'institutionType', 'institutionAddress', 'department', 'institutionWebsite',
    'officialInstitutionalEmail', 'accreditationDetails',
  ],
  institutionAdmin: [...commonFields],
  platformAdmin: [...commonFields],
} as const satisfies Record<ProfileEditableRole, readonly ProfileEditableField[]>;

export const PROFILE_FIELD_MAX_LENGTHS: Partial<Record<ProfileEditableField, number>> = {
  displayName: 120,
  phone: 40,
  town: 100,
  contactEmail: 320,
  course: 180,
  studyYear: 40,
  graduationYear: 10,
  skillsAndInterests: 2000,
  preferredInternshipField: 180,
  preferredInternshipLocation: 180,
  biography: 3000,
  education: 3000,
  experience: 5000,
  linkedinUrl: 400,
  portfolioUrl: 400,
  githubUrl: 400,
  position: 120,
  organizationType: 80,
  organizationAddress: 300,
  organizationDescription: 2000,
  organizationWebsite: 400,
  organizationOfficialPhone: 40,
  organizationRegistrationNumber: 120,
  institutionType: 80,
  institutionAddress: 300,
  department: 180,
  institutionWebsite: 400,
  officialInstitutionalEmail: 320,
  accreditationDetails: 2000,
};

export const PROFILE_PICTURE_ROLES = [
  'student',
  'hostSupervisor',
  'universityCoordinator',
  'institutionAdmin',
  'platformAdmin',
] as const satisfies readonly ProfileEditableRole[];

export class ProfileEditContractError extends Error {}

export function profileEditableFieldsForRole(role: string): readonly ProfileEditableField[] {
  if (!Object.hasOwn(PROFILE_EDIT_FIELDS_BY_ROLE, role)) return [];
  return PROFILE_EDIT_FIELDS_BY_ROLE[role as ProfileEditableRole];
}

export function profilePatchForRole(role: string, values: Record<string, unknown>): Record<string, unknown> {
  const allowed = new Set<string>(profileEditableFieldsForRole(role));
  const patch: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(values)) {
    if (!allowed.has(field)) throw new ProfileEditContractError(`Profile field ${field} is not editable for this account.`);
    patch[PROFILE_FIELD_COLUMNS[field as ProfileEditableField]] = value;
  }
  return patch;
}

export function normalizeProfileEditRequest(payload: unknown): {
  values: Record<string, unknown>;
  expectedRevision: unknown;
} {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new ProfileEditContractError('Profile request must be a JSON object.');
  }
  const request = payload as Record<string, unknown>;
  const hasValues = Object.hasOwn(request, 'values');
  const hasData = Object.hasOwn(request, 'data');
  if (hasValues && hasData) {
    throw new ProfileEditContractError('Provide profile values in one request envelope only.');
  }

  let rawValues: unknown;
  if (hasValues || hasData) {
    const envelopeFields = new Set(['action', 'values', 'data', 'expectedRevision']);
    const unsupported = Object.keys(request).find((key) => !envelopeFields.has(key));
    if (unsupported) throw new ProfileEditContractError(`Profile request envelope field ${unsupported} is not supported.`);
    rawValues = hasValues ? request.values : request.data;
  } else {
    const { action: _action, expectedRevision: _revision, ...legacyValues } = request;
    rawValues = legacyValues;
  }

  if (!rawValues || typeof rawValues !== 'object' || Array.isArray(rawValues)) {
    throw new ProfileEditContractError('Profile values must be a JSON object.');
  }
  return { values: rawValues as Record<string, unknown>, expectedRevision: request.expectedRevision };
}
