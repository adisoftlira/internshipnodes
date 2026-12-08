import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { assertProfileCanLink, chooseFirestoreProfile, isProtectedAdminEmail, isProtectedAdminProfile, ProfileLinkError, requireConfirmedIdentity, type ConfirmedIdentity, type ProfileCandidate } from '../_shared/authLogic.ts';
import { createAppApiHandler, describeUnexpectedError, serializeForHttp } from '../_shared/http.ts';
import { LegacyProfileScanLimitError, scanLegacyProfilesForEmail as scanLegacyProfilePages } from '../_shared/legacy-profile-scan.ts';
import { RegistrationValidationError, registrationRoles, ugandaRegions, validateRegistrationMetadata as validateRegistrationMetadataPure } from '../_shared/registrationValidation.ts';
import { canDownloadLogbookAttachment, canEditLogbookEntry, canReadNotification, canSaveRequestDerivedListingStatus, canSignLogbookEntry, canTransitionPlacementRequest, canWithdrawApplication, getRegistrationReviewTransition, isStudentLogbookEntryOwner, validateLogbookEntry, validatePlacementRequest, WorkflowValidationError } from '../_shared/workflowLogic.ts';
import { FieldPath, FieldValue, FirestoreRest, type DocumentReference, type DocumentSnapshot, type Transaction } from '../_shared/firestore.ts';
import { canAccessSupportConversation, canSendSupportReply, canTransitionContentReport, canTransitionPlacementChangeRequest, canSupervisorAccessStudentAttachment } from '../_shared/adminHostLogic.ts';
import { canAccessCoordinatorWorkspace, canReadCoordinatorInstitutionRow, matchesCoordinatorPlacement, normalizeCoordinatorPageSize, selectCoordinatorPage } from '../_shared/coordinatorLogic.ts';
import { isSitePageKey, SitePageValidationError, sitePageKeys, validateSitePagePayload } from '../_shared/siteContentLogic.ts';
import { SiteSettingsValidationError, toPublicSiteSettings, validateSiteSettings, type SiteSettingsData } from '../_shared/siteSettings.ts';
import { DEFAULT_APP_ALLOWED_ORIGINS, loadAppApiRuntimeConfig, RuntimeConfigurationError } from '../_shared/runtimeConfig.ts';
import { publicActions } from '../_shared/publicActions.ts';

let projectId = 'aditermship';
let serviceAccountJson = '';
let supabaseUrl = '';
let supabaseServiceRoleKey = '';
let allowedOrigins = new Set<string>(DEFAULT_APP_ALLOWED_ORIGINS);
let db!: FirestoreRest;
let initializationError: RuntimeConfigurationError | undefined;
try {
  const config = loadAppApiRuntimeConfig(Deno.env);
  projectId = config.projectId;
  serviceAccountJson = config.serviceAccountJson;
  supabaseUrl = config.supabaseUrl;
  supabaseServiceRoleKey = config.supabaseServiceRoleKey;
  allowedOrigins = config.allowedOrigins;
  db = new FirestoreRest(serviceAccountJson, projectId);
} catch (cause) {
  initializationError = cause instanceof RuntimeConfigurationError ? cause : new RuntimeConfigurationError();
}
class HttpsError extends Error {
  constructor(readonly code: string, message: string) { super(message); this.name = 'HttpsError'; }
}
function onCall<T>(handler: (request: InternalRequest) => Promise<T>): CallableHandler<T> { return { run: handler }; }
const knownRoles = ['student', 'hostSupervisor', 'universityCoordinator', 'platformAdmin'] as const;
type Role = (typeof knownRoles)[number];
const internalActorContext = Symbol('verifiedSupabaseActor');
type VerifiedActor = { supabaseUid: string; profileUid: string; email: string; role: Role; status: string };
type InternalRequest = {
  data: unknown;
  auth?: { uid: string; token: { email: string; email_verified: boolean } };
  [internalActorContext]?: VerifiedActor;
};
type CallableHandler<T = unknown> = { run: (request: InternalRequest) => Promise<T> };
type QueryDocumentSnapshot = DocumentSnapshot;
let cachedSupabaseAdmin: SupabaseClient | null = null;
const contentCollections = new Set(['events', 'resources', 'faqs', 'templates', 'news', 'testimonials']);
const allowedStatuses = new Set(['draft', 'published', 'archived']);

function getSupabaseAdminClient(): SupabaseClient {
  if (cachedSupabaseAdmin) return cachedSupabaseAdmin;
  const url = supabaseUrl;
  const key = supabaseServiceRoleKey;
  if (!url || !key) throw new Error('Server-side Supabase configuration is missing.');
  cachedSupabaseAdmin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return cachedSupabaseAdmin;
}

function createInternalRequest(actor: VerifiedActor | null, data: unknown): InternalRequest {
  return {
    data,
    auth: actor ? { uid: actor.profileUid, token: { email: actor.email, email_verified: true } } : undefined,
    ...(actor ? { [internalActorContext]: actor } : {}),
  };
}

function requireAuth(request: InternalRequest) {
  const actor = (request as InternalRequest)[internalActorContext];
  if (!actor || actor.status !== 'active') throw new HttpsError('unauthenticated', 'An active Supabase session is required.');
  return { uid: actor.profileUid, token: { email: actor.email, email_verified: true } };
}

async function requireAdmin(request: InternalRequest): Promise<{ uid: string }> {
  const actor = (request as InternalRequest)[internalActorContext];
  if (!actor || actor.status !== 'active' || actor.role !== 'platformAdmin') throw new HttpsError('permission-denied', 'An active platform-administrator Firestore profile is required.');
  return { uid: actor.profileUid };
}

function bearerToken(header: string | undefined): string | null {
  const match = header ? /^Bearer\s+([^\s]+)$/i.exec(header.trim()) : null;
  return match?.[1] ?? null;
}

async function scanLegacyProfilesForEmail(emailNormalized: string): Promise<ProfileCandidate[]> {
  try {
    return await scanLegacyProfilePages(db, emailNormalized);
  } catch (cause) {
    if (cause instanceof LegacyProfileScanLimitError) throw new HttpsError('unavailable', cause.message);
    throw cause;
  }
}

async function resolveFirestoreProfile(identity: ConfirmedIdentity, userMetadata?: Record<string, unknown>): Promise<VerifiedActor> {
  const linked = await db.collection('users').where('supabaseUid', '==', identity.id).limit(2).get();
  let emailCandidates: ProfileCandidate[] = [];
  let selected: ProfileCandidate | null;
  try {
    const linkedCandidates = linked.docs.map((item) => ({ id: item.id, supabaseUid: item.get('supabaseUid'), email: item.get('email'), emailNormalized: item.get('emailNormalized') }));
    if (linkedCandidates.length) {
      selected = chooseFirestoreProfile(identity, linkedCandidates, []);
    } else {
      const [emailMatches, normalizedMatches] = await Promise.all([
        db.collection('users').where('email', 'in', Array.from(new Set([identity.email, identity.emailNormalized]))).limit(3).get(),
        db.collection('users').where('emailNormalized', '==', identity.emailNormalized).limit(3).get(),
      ]);
      const found = new Map([...emailMatches.docs, ...normalizedMatches.docs].map((item) => [item.id, item]));
      emailCandidates = Array.from(found.values()).map((item) => ({ id: item.id, supabaseUid: item.get('supabaseUid'), email: item.get('email'), emailNormalized: item.get('emailNormalized') }));
      selected = chooseFirestoreProfile(identity, [], emailCandidates);
      if (!selected) {
        const fallbackCandidates = await scanLegacyProfilesForEmail(identity.emailNormalized);
        selected = chooseFirestoreProfile(identity, [], emailCandidates, fallbackCandidates);
      }
    }
  } catch (cause) {
    if (cause instanceof ProfileLinkError) throw new HttpsError('permission-denied', cause.message);
    throw cause;
  }
  let profile = selected ? await db.collection('users').doc(selected.id).get() : undefined;
  if (selected && !profile?.exists) throw new HttpsError('permission-denied', 'The linked application profile could not be resolved. Contact the platform team.');

  if (profile?.exists) {
    const linkedProfileRef = profile.ref;
    const existingSupabaseUid = profile.get('supabaseUid');
    try {
      assertProfileCanLink({ id: profile.id, supabaseUid: existingSupabaseUid, email: profile.get('email'), emailNormalized: profile.get('emailNormalized') }, identity);
    } catch (cause) {
      if (cause instanceof ProfileLinkError) throw new HttpsError('permission-denied', cause.message);
      throw cause;
    }
    const protectedAdmin = isProtectedAdminEmail(identity.emailNormalized);
    if (!existingSupabaseUid || profile.get('emailNormalized') !== identity.emailNormalized || (protectedAdmin && (profile.get('protectedAdmin') !== true || profile.get('role') !== 'platformAdmin' || profile.get('status') !== 'active'))) {
      await db.runTransaction(async (transaction) => {
        const current = await transaction.get(linkedProfileRef);
        if (!current.exists) throw new HttpsError('permission-denied', 'The linked application profile could not be resolved.');
        try {
          assertProfileCanLink({ id: current.id, supabaseUid: current.get('supabaseUid'), email: current.get('email'), emailNormalized: current.get('emailNormalized') }, identity);
        } catch (cause) {
          if (cause instanceof ProfileLinkError) throw new HttpsError('permission-denied', cause.message);
          throw cause;
        }
        transaction.update(linkedProfileRef, { supabaseUid: identity.id, emailNormalized: identity.emailNormalized, ...(protectedAdmin ? { protectedAdmin: true, role: 'platformAdmin', status: 'active' } : {}), updatedAt: FieldValue.serverTimestamp() });
      });
      profile = await linkedProfileRef.get();
    }
    const data = profile.data() ?? {};
    return { supabaseUid: identity.id, profileUid: profile.id, email: identity.email, role: (data.role ?? 'student') as Role, status: String(data.status ?? 'pending') };
  }

  const profileRef = db.collection('users').doc(identity.id);
  const isProtectedAdmin = isProtectedAdminEmail(identity.emailNormalized);
  const registration = isProtectedAdmin
    ? { role: 'student' as const, displayName: asText(userMetadata?.display_name, identity.email), phone: '', town: '', region: 'Central', termsAccepted: true as const, privacyAccepted: true as const }
    : validateRegistrationMetadata(userMetadata);
  const profileRole = isProtectedAdmin ? 'platformAdmin' : registration.role;
  const profileStatus = isProtectedAdmin || registration.role === 'student' ? 'active' : 'pending';
  const created = {
    uid: identity.id,
    supabaseUid: identity.id,
    email: identity.email,
    emailNormalized: identity.emailNormalized,
    displayName: registration.displayName,
    role: profileRole,
    status: profileStatus,
    phone: registration.phone,
    town: registration.town,
    region: registration.region,
    termsAccepted: true,
    privacyAccepted: true,
    termsAcceptedAt: FieldValue.serverTimestamp(),
    privacyAcceptedAt: FieldValue.serverTimestamp(),
    requestedRole: registration.role,
    ...(registration.institutionName ? { institutionName: registration.institutionName } : {}),
    ...(registration.course ? { course: registration.course } : {}),
    ...(registration.studyYear ? { studyYear: registration.studyYear } : {}),
    ...(registration.graduationYear ? { graduationYear: registration.graduationYear } : {}),
    ...(registration.skillsAndInterests ? { skillsAndInterests: registration.skillsAndInterests } : {}),
    ...(registration.position ? { position: registration.position } : {}),
    ...(registration.contactEmail ? { contactEmail: registration.contactEmail } : {}),
    ...(registration.organizationType ? { organizationType: registration.organizationType } : {}),
    ...(registration.organizationAddress ? { organizationAddress: registration.organizationAddress } : {}),
    ...(registration.organizationDescription ? { organizationDescription: registration.organizationDescription } : {}),
    ...(registration.organizationWebsite ? { organizationWebsite: registration.organizationWebsite } : {}),
    ...(registration.organizationOfficialPhone ? { organizationOfficialPhone: registration.organizationOfficialPhone } : {}),
    ...(registration.organizationRegistrationNumber ? { organizationRegistrationNumber: registration.organizationRegistrationNumber } : {}),
    ...(registration.internsPerCycle ? { internsPerCycle: registration.internsPerCycle } : {}),
    ...(registration.namedSupervisorsAvailable ? { namedSupervisorsAvailable: registration.namedSupervisorsAvailable } : {}),
    ...(registration.placementAreas ? { placementAreas: registration.placementAreas } : {}),
    ...(registration.institutionType ? { institutionType: registration.institutionType } : {}),
    ...(registration.institutionAddress ? { institutionAddress: registration.institutionAddress } : {}),
    ...(registration.department ? { department: registration.department } : {}),
    ...(registration.institutionWebsite ? { institutionWebsite: registration.institutionWebsite } : {}),
    ...(registration.officialInstitutionalEmail ? { officialInstitutionalEmail: registration.officialInstitutionalEmail } : {}),
    ...(registration.accreditationDetails ? { accreditationDetails: registration.accreditationDetails } : {}),
    ...(registration.facultiesParticipating ? { facultiesParticipating: registration.facultiesParticipating } : {}),
    ...(registration.studentsExpectedOnPlacement ? { studentsExpectedOnPlacement: registration.studentsExpectedOnPlacement } : {}),
    ...(isProtectedAdmin ? { protectedAdmin: true } : {}),
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  };
  const affiliationRef = registration.role === 'hostSupervisor'
    ? db.collection('organizations').doc(identity.id)
    : registration.role === 'universityCoordinator' ? db.collection('institutions').doc(identity.id) : null;
  if (registration.role === 'hostSupervisor' && registration.organizationName) {
    Object.assign(created, { organizationId: identity.id, organizationName: registration.organizationName });
  }
  if (registration.role === 'universityCoordinator' && registration.institutionName) {
    Object.assign(created, { institutionId: identity.id, institutionName: registration.institutionName });
  }
  await db.runTransaction(async (transaction) => {
    const current = await transaction.get(profileRef);
    if (current.exists) {
      try {
        assertProfileCanLink({ id: current.id, supabaseUid: current.get('supabaseUid'), email: current.get('email'), emailNormalized: current.get('emailNormalized') }, identity);
      } catch (cause) {
        if (cause instanceof ProfileLinkError) throw new HttpsError('permission-denied', cause.message);
        throw cause;
      }
      const protectedAdmin = isProtectedAdminEmail(identity.emailNormalized);
      transaction.update(profileRef, { supabaseUid: identity.id, emailNormalized: identity.emailNormalized, ...(protectedAdmin ? { protectedAdmin: true, role: 'platformAdmin', status: 'active' } : {}), updatedAt: FieldValue.serverTimestamp() });
      } else {
        if (affiliationRef) {
          const affiliation = await transaction.get(affiliationRef);
          if (affiliation.exists) throw new HttpsError('already-exists', 'A registration affiliation already exists for this account.');
          const affiliationName = registration.role === 'hostSupervisor' ? registration.organizationName : registration.institutionName;
          transaction.create(affiliationRef, {
            name: affiliationName,
            town: registration.town,
            region: registration.region,
            contactEmail: registration.contactEmail,
            status: 'pending',
            createdBy: identity.id,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
            ...(registration.organizationType ? { type: registration.organizationType } : {}),
            ...(registration.organizationAddress ? { address: registration.organizationAddress } : {}),
            ...(registration.organizationDescription ? { description: registration.organizationDescription } : {}),
            ...(registration.organizationWebsite ? { website: registration.organizationWebsite } : {}),
            ...(registration.organizationOfficialPhone ? { officialPhone: registration.organizationOfficialPhone } : {}),
            ...(registration.organizationRegistrationNumber ? { registrationNumber: registration.organizationRegistrationNumber } : {}),
            ...(registration.internsPerCycle ? { internsPerCycle: registration.internsPerCycle } : {}),
            ...(registration.namedSupervisorsAvailable ? { namedSupervisorsAvailable: registration.namedSupervisorsAvailable } : {}),
            ...(registration.placementAreas ? { placementAreas: registration.placementAreas } : {}),
            ...(registration.institutionType ? { type: registration.institutionType } : {}),
            ...(registration.institutionAddress ? { address: registration.institutionAddress } : {}),
            ...(registration.department ? { department: registration.department } : {}),
            ...(registration.institutionWebsite ? { website: registration.institutionWebsite } : {}),
            ...(registration.officialInstitutionalEmail ? { officialEmail: registration.officialInstitutionalEmail } : {}),
            ...(registration.accreditationDetails ? { accreditationDetails: registration.accreditationDetails } : {}),
            ...(registration.facultiesParticipating ? { facultiesParticipating: registration.facultiesParticipating } : {}),
            ...(registration.studentsExpectedOnPlacement ? { studentsExpectedOnPlacement: registration.studentsExpectedOnPlacement } : {}),
          });
        }
        transaction.create(profileRef, created);
      }
  });
  const snapshot = await profileRef.get();
  const data = snapshot.data() ?? created;
  return { supabaseUid: identity.id, profileUid: profileRef.id, email: identity.email, role: (data.role ?? 'student') as Role, status: String(data.status ?? 'pending') };
}

async function verifySupabaseRequest(authorizationHeader: string | undefined): Promise<VerifiedActor> {
  const token = bearerToken(authorizationHeader);
  if (!token) throw new HttpsError('unauthenticated', 'Sign in with your Supabase account to continue.');
  const { data, error } = await getSupabaseAdminClient().auth.getUser(token);
  const user = data.user;
  if (error || !user) throw new HttpsError('unauthenticated', 'A valid, email-confirmed Supabase session is required.');
  let identity: ConfirmedIdentity;
  try {
    identity = requireConfirmedIdentity(user);
  } catch {
    throw new HttpsError('unauthenticated', 'A valid, email-confirmed Supabase session is required.');
  }
  return resolveFirestoreProfile(identity, user.user_metadata);
}

function text(value: unknown, field: string, max = 4000, required = false): string {
  if (typeof value !== 'string') throw new HttpsError('invalid-argument', `${field} must be text.`);
  const clean = value.trim();
  if (required && !clean) throw new HttpsError('invalid-argument', `${field} is required.`);
  if (clean.length > max) throw new HttpsError('invalid-argument', `${field} must be ${max} characters or fewer.`);
  return clean;
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpsError('invalid-argument', 'A data object is required.');
  return value as Record<string, unknown>;
}

async function audit(actorUid: string, action: string, targetType: string, targetId: string, changedFields: string[] = []) {
  await db.collection('auditLogs').add({
    actorUid,
    actorType: 'user',
    action,
    targetType,
    targetId,
    changedFields,
    createdAt: FieldValue.serverTimestamp(),
  });
}

type NotificationPayload = { type: string; title: string; message: string; href: string };
function notifyUser(transaction: Transaction, uid: string, payload: NotificationPayload) {
  transaction.create(db.collection('notifications').doc(), {
    recipientUid: uid, ...payload, readAt: null, createdAt: FieldValue.serverTimestamp(),
  });
}
function notifyRole(transaction: Transaction, role: Role, payload: NotificationPayload) {
  transaction.create(db.collection('notifications').doc(), {
    recipientRole: role, ...payload, readBy: [], createdAt: FieldValue.serverTimestamp(),
  });
}
function validationError(cause: unknown): never {
  if (cause instanceof WorkflowValidationError) throw new HttpsError('invalid-argument', cause.message);
  throw cause;
}

function requireId(value: unknown, field = 'id') {
  const id = text(value, field, 128, true);
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new HttpsError('invalid-argument', `${field} has an invalid format.`);
  return id;
}

function asText(value: unknown, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

function validateRegistrationMetadata(metadata: Record<string, unknown> | undefined) {
  try {
    return validateRegistrationMetadataPure(metadata);
  } catch (cause) {
    if (cause instanceof RegistrationValidationError) throw new HttpsError(cause.code, cause.message);
    throw cause;
  }
}

function validateProfileUpdate(role: Role, input: Record<string, unknown>) {
  const profile: Record<string, unknown> = {
    displayName: text(input.displayName, 'displayName', 120, true),
    phone: text(input.phone, 'phone', 40, true),
    town: text(input.town, 'town', 100, true),
    region: text(input.region, 'region', 30, true),
  };
  if (!ugandaRegions.has(String(profile.region))) throw new HttpsError('invalid-argument', 'Choose a valid Uganda region.');
  const optional = (key: string, max: number) => typeof input[key] === 'string' ? text(input[key], key, max) : '';
  if (role === 'student') Object.assign(profile, { institutionName: text(input.institutionName, 'institutionName', 180, true), course: text(input.course, 'course', 180, true), studyYear: text(input.studyYear, 'studyYear', 40, true), graduationYear: optional('graduationYear', 4), skillsAndInterests: optional('skillsAndInterests', 1000), preferredInternshipField: optional('preferredInternshipField', 180), preferredInternshipLocation: optional('preferredInternshipLocation', 180) });
  if (role === 'hostSupervisor') Object.assign(profile, { position: text(input.position, 'position', 120, true), organizationType: text(input.organizationType, 'organizationType', 60, true), organizationAddress: text(input.organizationAddress, 'organizationAddress', 300, true), organizationDescription: optional('organizationDescription', 2000), organizationWebsite: optional('organizationWebsite', 500), organizationOfficialPhone: optional('organizationOfficialPhone', 40), organizationRegistrationNumber: optional('organizationRegistrationNumber', 120) });
  if (role === 'universityCoordinator') Object.assign(profile, { position: text(input.position, 'position', 120, true), institutionType: text(input.institutionType, 'institutionType', 60, true), institutionAddress: text(input.institutionAddress, 'institutionAddress', 300, true), department: text(input.department, 'department', 180, true), institutionWebsite: optional('institutionWebsite', 500), officialInstitutionalEmail: optional('officialInstitutionalEmail', 254), accreditationDetails: optional('accreditationDetails', 1000) });
  for (const key of ['organizationWebsite', 'institutionWebsite']) {
    if (profile[key]) { try { const url = new URL(String(profile[key])); if (!['http:', 'https:'].includes(url.protocol)) throw new Error(); } catch { throw new HttpsError('invalid-argument', `${key} must be a valid http or https URL.`); } }
  }
  if (profile.officialInstitutionalEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(profile.officialInstitutionalEmail))) throw new HttpsError('invalid-argument', 'officialInstitutionalEmail must be a valid email address.');
  return profile;
}

const updateMyProfile = onCall(async (request) => {
  const auth = requireAuth(request);
  const input = record(request.data);
  const currentRef = db.collection('users').doc(auth.uid);
  const current = await currentRef.get();
  if (!current.exists) throw new HttpsError('not-found', 'Your application profile does not exist.');
  const role = current.get('role') as Role;
  const profile = validateProfileUpdate(role, input);
  const affiliationCollection = role === 'hostSupervisor' ? 'organizations' : 'institutions';
  const auditRef = db.collection('auditLogs').doc();
  const affiliationAuditRef = db.collection('auditLogs').doc();
  await db.runTransaction(async (transaction) => {
    const fresh = await transaction.get(currentRef);
    if (!fresh.exists || fresh.get('role') !== role || fresh.get('status') !== 'active') throw new HttpsError('failed-precondition', 'Your profile changed or is no longer active. Reload and try again.');
    let affiliationRef: DocumentReference | undefined;
    let affiliationFields: Record<string, unknown> | undefined;
    if (role !== 'student') {
      const affiliationId = role === 'hostSupervisor' ? fresh.get('organizationId') : fresh.get('institutionId');
      if (typeof affiliationId !== 'string' || !affiliationId) throw new HttpsError('failed-precondition', 'A verified affiliation is required before updating organisation or institution details.');
      affiliationRef = db.collection(affiliationCollection).doc(affiliationId);
      const affiliation = await transaction.get(affiliationRef);
      if (!affiliation.exists || affiliation.get('status') !== 'verified') throw new HttpsError('failed-precondition', 'Only a verified affiliation can be updated here.');
      affiliationFields = role === 'hostSupervisor'
        ? { type: profile.organizationType, address: profile.organizationAddress, description: profile.organizationDescription, website: profile.organizationWebsite, officialPhone: profile.organizationOfficialPhone, registrationNumber: profile.organizationRegistrationNumber }
        : { type: profile.institutionType, address: profile.institutionAddress, department: profile.department, website: profile.institutionWebsite, officialEmail: profile.officialInstitutionalEmail, accreditationDetails: profile.accreditationDetails };
    }
    transaction.update(currentRef, { ...profile, updatedAt: FieldValue.serverTimestamp(), updatedBy: auth.uid });
    if (affiliationRef && affiliationFields) transaction.update(affiliationRef, { ...affiliationFields, updatedAt: FieldValue.serverTimestamp(), updatedBy: auth.uid });
    transaction.create(auditRef, { actorUid: auth.uid, actorType: 'user', action: 'profile.updated', targetType: 'user', targetId: auth.uid, changedFields: Object.keys(profile), createdAt: FieldValue.serverTimestamp() });
    if (affiliationRef && affiliationFields) transaction.create(affiliationAuditRef, { actorUid: auth.uid, actorType: 'user', action: `${role === 'hostSupervisor' ? 'organization' : 'institution'}.profile_updated`, targetType: role === 'hostSupervisor' ? 'organization' : 'institution', targetId: affiliationRef.id, changedFields: Object.keys(affiliationFields), createdAt: FieldValue.serverTimestamp() });
  });
  return { ok: true };
});

const createProfileUpload = onCall(async (request) => {
  const auth = requireAuth(request);
  const input = record(request.data);
  const kind = text(input.kind, 'kind', 30, true);
  if (!['cv', 'verificationDocument'].includes(kind)) throw new HttpsError('invalid-argument', 'Unsupported profile document.');
  const profile = await db.collection('users').doc(auth.uid).get();
  if (!profile.exists) throw new HttpsError('not-found', 'Your application profile does not exist.');
  const role = profile.get('role') as Role;
  if (kind === 'cv' && role !== 'student') throw new HttpsError('permission-denied', 'Only students can upload a CV.');
  if (kind === 'verificationDocument' && role !== 'hostSupervisor') throw new HttpsError('permission-denied', 'Only host organisations can upload verification documents.');
  const contentType = text(input.contentType, 'contentType', 100, true).toLowerCase();
  const fileName = text(input.fileName, 'fileName', 120, true).replace(/[^A-Za-z0-9._-]/g, '_');
  const size = Number(input.size);
  const allowed = kind === 'cv' ? new Set(['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']) : new Set(['application/pdf', 'image/jpeg', 'image/png']);
  const maxBytes = kind === 'cv' ? 8 * 1024 * 1024 : 10 * 1024 * 1024;
  if (!allowed.has(contentType) || !Number.isFinite(size) || size <= 0 || size > maxBytes) throw new HttpsError('invalid-argument', kind === 'cv' ? 'CVs must be PDF or Word files up to 8 MB.' : 'Verification documents must be PDF, JPG, or PNG files up to 10 MB.');
  const bucket = Deno.env.get('PRIVATE_PROFILE_BUCKET') || 'private-profile-documents';
  const path = `${auth.uid}/${kind}/${crypto.randomUUID()}-${fileName}`;
  const result = await getSupabaseAdminClient().storage.from(bucket).createSignedUploadUrl(path);
  if (result.error || !result.data) throw new HttpsError('unavailable', 'Private document storage is unavailable.');
  return { bucket, path, token: result.data.token };
});

const completeProfileUpload = onCall(async (request) => {
  const auth = requireAuth(request);
  const input = record(request.data);
  const kind = text(input.kind, 'kind', 30, true);
  const path = text(input.path, 'path', 300, true);
  if (!['cv', 'verificationDocument'].includes(kind) || !path.startsWith(`${auth.uid}/${kind}/`)) throw new HttpsError('permission-denied', 'This document does not belong to your account.');
  const profile = await db.collection('users').doc(auth.uid).get();
  const role = profile.get('role') as Role;
  if ((kind === 'cv' && role !== 'student') || (kind === 'verificationDocument' && role !== 'hostSupervisor')) throw new HttpsError('permission-denied', 'This document is not available for your account type.');
  const field = kind === 'cv' ? 'cvStoragePath' : 'verificationDocumentStoragePath';
  await db.collection('users').doc(auth.uid).update({ [field]: path, updatedAt: FieldValue.serverTimestamp(), updatedBy: auth.uid });
  await audit(auth.uid, `profile.${kind}.uploaded`, 'user', auth.uid, [field]);
  return { ok: true };
});

const createProfileDownload = onCall(async (request) => {
  const auth = requireAuth(request);
  const input = record(request.data);
  const targetUid = typeof input.uid === 'string' && input.uid ? input.uid : auth.uid;
  let hostAuthorized = false;
  if (targetUid !== auth.uid) {
    const actor = (request as InternalRequest)[internalActorContext];
    if (actor?.role === 'platformAdmin' && actor.status === 'active') await requireAdmin(request);
    else if (actor?.role === 'hostSupervisor' && input.kind === 'cv') {
      const supervisor = await db.collection('users').doc(auth.uid).get();
      const orgId = supervisor.get('organizationId');
      const org = typeof orgId === 'string' ? await db.collection('organizations').doc(orgId).get() : null;
      if (!supervisor.exists || supervisor.get('status') !== 'active' || !org?.exists || org.get('status') !== 'verified') throw new HttpsError('permission-denied', 'A verified host supervisor is required.');
      const placements = await db.collection('placements').where('supervisorUid', '==', auth.uid).limit(100).get();
      hostAuthorized = placements.docs.some((item) => item.get('studentUid') === targetUid && canSupervisorAccessStudentAttachment({ uid: auth.uid, role: String(supervisor.get('role')), status: String(supervisor.get('status')), organizationId: String(orgId) }, item.data() ?? {}, auth.uid, targetUid, String(orgId)));
      if (!hostAuthorized) throw new HttpsError('permission-denied', 'This student is not assigned to your verified organisation and supervisor account.');
    } else throw new HttpsError('permission-denied', 'This document is not available to your account.');
  }
  const profile = await db.collection('users').doc(targetUid).get();
  if (!profile.exists) throw new HttpsError('not-found', 'The profile does not exist.');
  const kind = text(input.kind, 'kind', 30, true);
  const field = kind === 'cv' ? 'cvStoragePath' : kind === 'verificationDocument' ? 'verificationDocumentStoragePath' : '';
  if (!field) throw new HttpsError('invalid-argument', 'Unsupported profile document.');
  const path = profile.get(field);
  if (typeof path !== 'string' || !path.startsWith(`${targetUid}/${kind}/`)) throw new HttpsError('not-found', 'No document has been uploaded.');
  const bucket = Deno.env.get('PRIVATE_PROFILE_BUCKET') || 'private-profile-documents';
  const result = await getSupabaseAdminClient().storage.from(bucket).createSignedUrl(path, 300);
  if (result.error || !result.data) throw new HttpsError('unavailable', 'Private document storage is unavailable.');
  return { url: result.data.signedUrl, expiresIn: 300 };
});

const getAdminAccounts = onCall(async (request) => {
  await requireAdmin(request);
  const snapshot = await db.collection('users').orderBy('createdAt', 'desc').limit(100).get();
  const authUsers = new Map<string, { email?: string; email_confirmed_at?: string | null }>();
  for (let page = 1; page <= 50; page += 1) {
    const result = await getSupabaseAdminClient().auth.admin.listUsers({ page, perPage: 1000 });
    if (result.error) throw new HttpsError('unavailable', 'Supabase accounts could not be loaded.');
    for (const user of result.data.users) authUsers.set(user.id, { email: user.email, email_confirmed_at: user.email_confirmed_at });
    if (result.data.users.length < 1000) break;
  }
  return {
    accounts: snapshot.docs.map((profile) => {
      const data = profile.data() ?? {};
      const authUser = typeof data.supabaseUid === 'string' ? authUsers.get(data.supabaseUid) : undefined;
      return {
        uid: profile.id,
        supabaseUid: typeof data.supabaseUid === 'string' ? data.supabaseUid : '',
        email: String(data.email ?? authUser?.email ?? ''),
        displayName: String(data.displayName ?? ''),
        emailVerified: Boolean(authUser?.email_confirmed_at),
        isAdmin: data.role === 'platformAdmin',
        protectedAdmin: isProtectedAdminProfile({ id: profile.id, email: data.email, emailNormalized: data.emailNormalized, protectedAdmin: data.protectedAdmin }),
        profileRole: typeof data.role === 'string' ? data.role : null,
        status: String(data.status ?? 'pending'),
        createdAt: data.createdAt instanceof Date ? data.createdAt.toISOString() : null,
      };
    }),
  };
});

const submitApplication = onCall(async (request) => {
  const auth = requireAuth(request);
  const profileRef = db.collection('users').doc(auth.uid);
  const input = record(request.data);
  const internshipId = requireId(input.internshipId, 'internshipId');
  const listingRef = db.collection('internships').doc(internshipId);
  const applicationId = `${auth.uid}_${internshipId}`;
  const applicationRef = db.collection('applications').doc(applicationId);
  const auditRef = db.collection('auditLogs').doc();
  await db.runTransaction(async (transaction) => {
    const [profile, listing, existing] = await Promise.all([
      transaction.get(profileRef), transaction.get(listingRef), transaction.get(applicationRef),
    ]);
    if (!profile.exists || profile.get('status') !== 'active' || profile.get('role') !== 'student') {
      throw new HttpsError('permission-denied', 'An active student account is required to apply.');
    }
    if (!listing.exists || listing.get('status') !== 'published') throw new HttpsError('not-found', 'This internship is not currently open.');
    if (Number(listing.get('slots') ?? 0) < 1) throw new HttpsError('failed-precondition', 'This internship has no available slots.');
    const organizationId = listing.get('organizationId');
    if (typeof organizationId !== 'string' || !organizationId) throw new HttpsError('failed-precondition', 'This listing needs an administrator to confirm its host organisation before applications can be submitted.');
    const organization = await transaction.get(db.collection('organizations').doc(organizationId));
    if (!organization.exists || organization.get('status') !== 'verified') throw new HttpsError('failed-precondition', 'This host organisation is no longer verified, so applications are paused.');
    if (existing.exists) throw new HttpsError('already-exists', 'You have already applied for this internship.');
    transaction.create(applicationRef, {
      studentUid: auth.uid,
      studentName: asText(profile.get('displayName')),
      institutionId: asText(profile.get('institutionId')),
      internshipId,
      internshipTitle: asText(listing.get('title'), asText(listing.get('role'))),
      host: asText(listing.get('host')),
      status: 'applied',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    transaction.create(auditRef, {
      actorUid: auth.uid,
      actorType: 'user',
      action: 'application.submitted',
      targetType: 'application',
      targetId: applicationId,
      changedFields: ['status', 'internshipId'],
      createdAt: FieldValue.serverTimestamp(),
    });
  });
  return { id: applicationId };
});

// Public listings are returned through a trusted read so the host organization can be
// checked per record without exposing internship collection reads to anonymous clients.
type PublicInternshipListing = {
  id: string;
  status: 'published';
  title: string;
  host: string;
  role: string;
  town: string;
  region: string;
  district: string;
  discipline: string;
  institution: string;
  slots: number;
  applicationDeadline: string | null;
  durationWeeks: number | null;
  stipend: string;
  featured: boolean;
  publishedAt: string | null;
  support: string;
  description: string;
  requirements: string;
  applicationInstructions: string;
};

const getPublicInternshipListings = onCall(async (_request) => {
  const records: PublicInternshipListing[] = [];
  let cursor: QueryDocumentSnapshot | undefined;
  for (let page = 0; page < 10 && records.length < 100; page += 1) {
    let listingQuery = db.collection('internships').where('status', '==', 'published').limit(100);
    if (cursor) listingQuery = listingQuery.startAfter(cursor);
    const snapshot = await listingQuery.get();
    if (snapshot.empty) break;
    cursor = snapshot.docs[snapshot.docs.length - 1];
    const pageRecords = await Promise.all(snapshot.docs.map(async (listing) => {
      const organizationId = listing.get('organizationId');
      if (typeof organizationId !== 'string' || !organizationId) return null;
      const organization = await db.collection('organizations').doc(organizationId).get();
      if (!organization.exists || organization.get('status') !== 'verified') return null;
      const slots = Number(listing.get('slots') ?? 0);
      return {
        id: listing.id,
        status: 'published' as const,
        title: asText(listing.get('title')),
        host: asText(organization.get('name')),
        role: asText(listing.get('role')),
        town: asText(listing.get('town')),
        region: asText(listing.get('region')),
        district: asText(listing.get('district'), asText(listing.get('town'))),
        discipline: asText(listing.get('discipline'), asText(listing.get('role'))),
        institution: asText(listing.get('institutionName'), asText(listing.get('institution'))),
        slots: Number.isInteger(slots) && slots > 0 ? slots : 0,
        applicationDeadline: listing.get('applicationDeadline') instanceof Date ? (listing.get('applicationDeadline') as Date).toISOString() : asText(listing.get('applicationDeadline')) || null,
        durationWeeks: Number.isInteger(Number(listing.get('durationWeeks'))) ? Number(listing.get('durationWeeks')) : null,
        stipend: asText(listing.get('stipend'), asText(listing.get('support'))),
        featured: listing.get('featured') === true,
        publishedAt: listing.get('publishedAt') instanceof Date ? (listing.get('publishedAt') as Date).toISOString() : asText(listing.get('publishedAt')) || null,
        support: asText(listing.get('support')),
        description: asText(listing.get('description')),
        requirements: asText(listing.get('requirements')),
        applicationInstructions: asText(listing.get('applicationInstructions'), 'Apply through your InternshipNodes student account after reviewing the requirements.'),
      };
    }));
    records.push(...pageRecords.filter((item): item is PublicInternshipListing => item !== null));
    if (snapshot.size < 100) break;
  }
  return { records: records.slice(0, 100) };
});

const getPublicInternshipDetail = onCall(async (request) => {
  const id = requireId(record(request.data).id, 'id');
  const listing = await db.collection('internships').doc(id).get();
  if (!listing.exists || listing.get('status') !== 'published') throw new HttpsError('not-found', 'This placement is not currently available.');
  const organizationId = listing.get('organizationId');
  if (typeof organizationId !== 'string' || !organizationId) throw new HttpsError('not-found', 'This placement is not currently available.');
  const organization = await db.collection('organizations').doc(organizationId).get();
  if (!organization.exists || organization.get('status') !== 'verified') throw new HttpsError('not-found', 'This placement is not currently available.');
  const slots = Number(listing.get('slots') ?? 0);
  return { record: {
    id: listing.id,
    status: 'published',
    title: asText(listing.get('title')),
    host: asText(organization.get('name')),
    role: asText(listing.get('role')),
    town: asText(listing.get('town')),
    region: asText(listing.get('region')),
    district: asText(listing.get('district'), asText(listing.get('town'))),
    discipline: asText(listing.get('discipline'), asText(listing.get('role'))),
    institution: asText(listing.get('institutionName'), asText(listing.get('institution'))),
    slots: Number.isInteger(slots) && slots > 0 ? slots : 0,
    applicationDeadline: listing.get('applicationDeadline') instanceof Date ? (listing.get('applicationDeadline') as Date).toISOString() : asText(listing.get('applicationDeadline')) || null,
    durationWeeks: Number.isInteger(Number(listing.get('durationWeeks'))) ? Number(listing.get('durationWeeks')) : null,
    stipend: asText(listing.get('stipend'), asText(listing.get('support'))),
    support: asText(listing.get('support')),
    description: asText(listing.get('description')),
    requirements: asText(listing.get('requirements')),
    applicationInstructions: asText(listing.get('applicationInstructions'), 'Apply through your InternshipNodes student account after reviewing the requirements.'),
    supervisorName: asText(listing.get('supervisorName')),
    coordinatorVisitWeek: asText(listing.get('coordinatorVisitWeek')),
    coordinatorVisitPurpose: asText(listing.get('coordinatorVisitPurpose')),
  } };
});

const getPublicContent = onCall(async (request) => {
  const input = record(request.data);
  const collectionName = text(input.collection, 'collection', 32, true);
  if (!contentCollections.has(collectionName)) throw new HttpsError('invalid-argument', 'This content type is not publicly available.');
  // Keep this public query index-free so content still loads when a deployment
  // has not provisioned a composite status/createdAt index.
  const snapshot = await db.collection(collectionName).where('status', '==', 'published').limit(100).get();
  const publicFields = collectionName === 'events'
    ? ['title', 'startAt', 'venue', 'category', 'description']
    : collectionName === 'faqs'
      ? ['question', 'answer']
      : ['title', 'body', 'category'];
  const records: Record<string, unknown>[] = snapshot.docs.map((item) => {
      const data = item.data() ?? {};
      const safeData = Object.fromEntries(publicFields.filter((field) => field in data).map((field) => [field, data[field]]));
      return { id: item.id, ...(serializeForHttp({ ...safeData, createdAt: data.createdAt }) as Record<string, unknown>) };
    }).sort((left: Record<string, unknown>, right: Record<string, unknown>) => String(left.createdAt ?? '').localeCompare(String(right.createdAt ?? ''))).map((item: Record<string, unknown>) => { const { createdAt: _createdAt, ...publicRecord } = item; return publicRecord; });
  return { records };
});

function sitePagePublicFields(key: string) {
  if (key === 'home') return ['eyebrow', 'title', 'description', 'announcement'];
  if (key === 'cv') return ['eyebrow', 'title', 'description', 'body', 'checklist'];
  if (key === 'report') return ['eyebrow', 'title', 'description', 'body', 'chapters', 'chapterGuidance'];
  return ['eyebrow', 'title', 'description', 'body'];
}

const getPublicSitePage = onCall(async (request) => {
  const key = record(request.data).key;
  if (!isSitePageKey(key)) throw new HttpsError('invalid-argument', 'Choose a supported public page.');
  const snapshot = await db.collection('sitePages').doc(key).get();
  if (!snapshot.exists || snapshot.get('status') !== 'published') return { page: null };
  const data = snapshot.data() ?? {};
  const fields = sitePagePublicFields(key);
  const page = Object.fromEntries(fields.filter((field) => typeof data[field] === 'string').map((field) => [field, data[field]]));
  return { page: serializeForHttp(page) };
});

const getAdminSitePages = onCall(async (request) => {
  await requireAdmin(request);
  const pages = await Promise.all(sitePageKeys.map(async (key) => {
    const snapshot = await db.collection('sitePages').doc(key).get();
    if (!snapshot.exists) return { key, page: null };
    const data = snapshot.data() ?? {};
    const fields = sitePagePublicFields(key);
    const page = Object.fromEntries([...fields, 'status', 'updatedAt'].filter((field) => field in data).map((field) => [field, data[field]]));
    return { key, page: serializeForHttp(page) };
  }));
  return { pages };
});

const saveSitePage = onCall(async (request) => {
  const admin = await requireAdmin(request);
  const input = record(request.data);
  if (!isSitePageKey(input.key)) throw new HttpsError('invalid-argument', 'Choose a supported public page.');
  let page: ReturnType<typeof validateSitePagePayload>;
  try { page = validateSitePagePayload(input.key, record(input.data)); }
  catch (cause) {
    if (cause instanceof SitePageValidationError) throw new HttpsError(cause.code, cause.message);
    throw cause;
  }
  const key = input.key;
  const ref = db.collection('sitePages').doc(key);
  const auditRef = db.collection('auditLogs').doc();
  await db.runTransaction(async (transaction) => {
    const prior = await transaction.get(ref);
    const now = FieldValue.serverTimestamp();
    transaction.set(ref, {
      ...page,
      updatedAt: now,
      updatedBy: admin.uid,
      ...(prior.exists ? {} : { createdAt: now, createdBy: admin.uid }),
      ...(page.status === 'published' ? { publishedAt: now } : {}),
    });
    transaction.create(auditRef, {
      actorUid: admin.uid,
      actorType: 'user',
      action: prior.exists ? 'sitePage.updated' : 'sitePage.created',
      targetType: 'sitePage',
      targetId: key,
      changedFields: Object.keys(page),
      createdAt: now,
    });
  });
  return { key, page };
});

function safeExternalUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  try { const url = new URL(value.trim()); return ['http:', 'https:'].includes(url.protocol) ? url.toString() : undefined; } catch { return undefined; }
}

const getPublicSiteSettings = onCall(async (_request) => {
  const snapshot = await db.collection('siteSettings').doc('public').get();
  if (!snapshot.exists || snapshot.get('status') !== 'published') return { settings: null };
  try { return { settings: serializeForHttp(toPublicSiteSettings(validateSiteSettings(snapshot.data()))) }; }
  catch (cause) { if (cause instanceof SiteSettingsValidationError) return { settings: null }; throw cause; }
});

const getPublicInstitutions = onCall(async (_request) => {
  const snapshot = await db.collection('institutions').where('status', '==', 'verified').limit(100).get();
  const listings = await db.collection('internships').where('status', '==', 'published').limit(500).get();
  const counts = new Map<string, number>();
  for (const listing of listings.docs) { const id = asText(listing.get('institutionId')); if (id) counts.set(id, (counts.get(id) ?? 0) + 1); }
  const records = snapshot.docs.map((item) => ({ id: item.id, name: asText(item.get('name')), town: asText(item.get('town')), region: asText(item.get('region')), placementCount: counts.get(item.id) ?? 0, description: asText(item.get('description')), ...(safeExternalUrl(item.get('website')) ? { website: safeExternalUrl(item.get('website')) } : {}) })).filter((item) => item.name && item.town && ['Central', 'Eastern', 'Northern', 'Western'].includes(item.region));
  records.sort((left, right) => left.name.localeCompare(right.name));
  return { records };
});

const getPublicInstitutionDetail = onCall(async (request) => {
  const id = requireId(record(request.data).id, 'id');
  const institution = await db.collection('institutions').doc(id).get();
  if (!institution.exists || institution.get('status') !== 'verified') throw new HttpsError('not-found', 'This institution is not currently available.');
  const listings = await db.collection('internships').where('status', '==', 'published').limit(500).get();
  const placements = listings.docs.filter((item) => item.get('institutionId') === id).map((item) => ({
    id: item.id,
    title: asText(item.get('title'), asText(item.get('role'))),
    town: asText(item.get('town')),
    region: asText(item.get('region')),
    district: asText(item.get('district'), asText(item.get('town'))),
    applicationDeadline: item.get('applicationDeadline') instanceof Date ? (item.get('applicationDeadline') as Date).toISOString() : asText(item.get('applicationDeadline')) || null,
    slots: Math.max(0, Number(item.get('slots') ?? 0)),
  }));
  return { record: { id: institution.id, name: asText(institution.get('name')), town: asText(institution.get('town')), region: asText(institution.get('region')), description: asText(institution.get('description')), website: safeExternalUrl(institution.get('website')), placements } };
});

const getPublicStudentDirectory = onCall(async (request) => {
  const input = record(request.data);
  const query = text(input.q ?? '', 'q', 80).toLocaleLowerCase();
  const region = text(input.region ?? '', 'region', 30);
  const snapshot = await db.collection('users').where('role', '==', 'student').where('status', '==', 'active').limit(200).get();
  const records = snapshot.docs.map((item) => {
    const visible = item.get('directoryVisible') === true || item.get('publicProfile') === true;
    if (!visible) return null;
    const name = asText(item.get('directoryName'), asText(item.get('displayName'), 'Student'));
    const course = asText(item.get('directoryCourse'), asText(item.get('course')));
    const town = asText(item.get('directoryTown'), asText(item.get('town')));
    const itemRegion = asText(item.get('directoryRegion'), asText(item.get('region')));
    const skills = Array.isArray(item.get('directorySkills')) ? (item.get('directorySkills') as unknown[]).filter((skill): skill is string => typeof skill === 'string').slice(0, 12) : [];
    return { name, course, town, region: itemRegion, skills };
  }).filter((item): item is { name: string; course: string; town: string; region: string; skills: string[] } => Boolean(item && (!region || item.region === region) && (!query || `${item.name} ${item.course} ${item.town} ${item.region} ${item.skills.join(' ')}`.toLocaleLowerCase().includes(query))));
  return { records: records.slice(0, 100) };
});

type PublicInsights = Awaited<ReturnType<typeof buildPublicInsights>>;
let publicInsightsCache: { expiresAt: number; data: PublicInsights } | null = null;
let publicInsightsInFlight: Promise<PublicInsights> | null = null;

async function buildPublicInsights() {
  const [listingResult, userMetrics, placementMetrics, organizationMetrics, institutionMetrics] = await Promise.all([
    getPublicInternshipListings.run(createInternalRequest(null, {})),
    scanAdminCollectionCounts('users'),
    scanAdminCollectionCounts('placements'),
    scanAdminCollectionCounts('organizations'),
    scanAdminCollectionCounts('institutions'),
  ]);
  const records = listingResult.records;
  const placedStudents = await countPlacedStudents();
  const by = (key: 'region' | 'district' | 'discipline' | 'institution') => Object.entries(records.reduce<Record<string, number>>((result, item) => { const label = item[key] || 'Not specified'; result[label] = (result[label] ?? 0) + 1; return result; }, {})).map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);
  const deadlines = records.filter((item) => item.applicationDeadline).sort((a, b) => String(a.applicationDeadline).localeCompare(String(b.applicationDeadline))).slice(0, 12);
  const trendCounts = records.reduce<Record<string, number>>((result, item) => {
    const publishedAt = item.publishedAt ? new Date(item.publishedAt) : null;
    if (publishedAt && !Number.isNaN(publishedAt.getTime())) {
      const month = publishedAt.toISOString().slice(0, 7);
      result[month] = (result[month] ?? 0) + 1;
    }
    return result;
  }, {});
  const trends = Object.entries(trendCounts).sort(([left], [right]) => left.localeCompare(right)).slice(-12).map(([label, count]) => ({ label, count }));
  return {
    totals: {
      placements: records.length,
      slots: records.reduce((sum, item) => sum + item.slots, 0),
      regions: new Set(records.map((item) => item.region)).size,
      activeUsers: userMetrics.byStatus.active ?? 0,
      activeStudents: userMetrics.byRoleStatus['student:active'] ?? 0,
      placedStudents,
      completedPlacements: placementMetrics.byStatus.completed ?? 0,
      verifiedOrganizations: organizationMetrics.byStatus.verified ?? 0,
      verifiedInstitutions: institutionMetrics.byStatus.verified ?? 0,
    },
    byRegion: by('region'),
    byDistrict: by('district'),
    byDiscipline: by('discipline'),
    byInstitution: by('institution'),
    deadlines,
    trends,
  };
}

const getMyAssessments = onCall(async (request) => {
  const auth = requireAuth(request);
  const profile = await db.collection('users').doc(auth.uid).get();
  if (!profile.exists || profile.get('status') !== 'active') throw new HttpsError('permission-denied', 'An active profile is required.');
  const role = String(profile.get('role') ?? '');
  let snapshots: DocumentSnapshot[] = [];
  if (role === 'platformAdmin') snapshots = (await db.collection('assessments').limit(200).get()).docs;
  else if (role === 'student') snapshots = (await db.collection('assessments').where('studentUid', '==', auth.uid).limit(100).get()).docs;
  else if (role === 'hostSupervisor') snapshots = (await db.collection('assessments').where('supervisorUid', '==', auth.uid).limit(100).get()).docs;
  else if (role === 'universityCoordinator') snapshots = (await db.collection('assessments').where('institutionId', '==', profile.get('institutionId')).limit(100).get()).docs;
  const now = Date.now();
  return { records: snapshots.map((item) => { const data = item.data() ?? {}; const dueDate = asText(data.dueDate); const completed = ['completed', 'submitted', 'signed'].includes(String(data.status)); return { id: item.id, ...serializeForHttp(data) as Record<string, unknown>, status: String(data.status ?? 'pending'), overdue: !completed && Boolean(dueDate) && new Date(dueDate).getTime() < now }; }) };
});

const getPublicInsights = onCall(async (_request) => {
  const now = Date.now();
  if (publicInsightsCache && publicInsightsCache.expiresAt > now) return publicInsightsCache.data;
  if (!publicInsightsInFlight) {
    publicInsightsInFlight = buildPublicInsights().then((data) => {
      publicInsightsCache = { data, expiresAt: Date.now() + 5 * 60 * 1000 };
      return data;
    }).finally(() => { publicInsightsInFlight = null; });
  }
  return publicInsightsInFlight;
});

const subscribeWeeklyPlacementEmail = onCall(async (request) => {
  const input = record(request.data);
  const email = text(input.email, 'email', 254, true).toLocaleLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpsError('invalid-argument', 'Enter a valid email address.');
  await db.collection('newsletterSubscriptions').doc(email.replace(/[^a-z0-9]/g, '_')).set({ email, frequency: 'weekly', status: 'active', updatedAt: FieldValue.serverTimestamp(), createdAt: FieldValue.serverTimestamp() }, { merge: true });
  return { ok: true };
});

const saveEvent = onCall(async (request) => {
  const auth = requireAuth(request);
  const eventId = requireId(record(request.data).eventId, 'eventId');
  const event = await db.collection('events').doc(eventId).get();
  if (!event.exists || event.get('status') !== 'published') throw new HttpsError('not-found', 'This event is not currently available.');
  await db.collection('eventSaves').doc(`${auth.uid}_${eventId}`).set({ userUid: auth.uid, eventId, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  return { ok: true };
});

const removeEventSave = onCall(async (request) => {
  const auth = requireAuth(request);
  const eventId = requireId(record(request.data).eventId, 'eventId');
  await db.collection('eventSaves').doc(`${auth.uid}_${eventId}`).delete();
  return { ok: true };
});

const getMyDashboard = onCall(async (request) => {
  const auth = requireAuth(request);
  const profile = await db.collection('users').doc(auth.uid).get();
  if (!profile.exists || profile.get('status') !== 'active') throw new HttpsError('permission-denied', 'An active application profile is required.');
  const role = profile.get('role');
  let applications: DocumentSnapshot[] = [];
  let placements: DocumentSnapshot[] = [];
  if (role === 'student') {
    const [applicationSnapshot, placementSnapshot] = await Promise.all([
      db.collection('applications').where('studentUid', '==', auth.uid).limit(100).get(),
      db.collection('placements').where('studentUid', '==', auth.uid).limit(100).get(),
    ]);
    applications = applicationSnapshot.docs;
    placements = placementSnapshot.docs;
  } else if (role === 'hostSupervisor') {
    const organizationId = profile.get('organizationId');
    const organization = typeof organizationId === 'string' ? await db.collection('organizations').doc(organizationId).get() : null;
    if (!organization?.exists || organization.get('status') !== 'verified') throw new HttpsError('permission-denied', 'A verified host organisation is required.');
    placements = (await db.collection('placements').where('supervisorUid', '==', auth.uid).limit(100).get()).docs.filter((item) => item.get('organizationId') === organizationId);
  } else if (role === 'universityCoordinator' && profile.get('institutionId')) {
    const institutionId = String(profile.get('institutionId'));
    const institution = await db.collection('institutions').doc(institutionId).get();
    if (!institution.exists || institution.get('status') !== 'verified') throw new HttpsError('permission-denied', 'A verified institution is required.');
    placements = (await db.collection('placements').where('institutionId', '==', institutionId).limit(100).get()).docs;
  }
  return {
    applications: applications.map((item) => ({ id: item.id, ...(serializeForHttp(item.data()) as Record<string, unknown>) })),
    placements: placements.map((item) => ({ id: item.id, ...(serializeForHttp(item.data()) as Record<string, unknown>) })),
  };
});

const getMySkills = onCall(async (request) => {
  const auth = requireAuth(request);
  const profile = await db.collection('users').doc(auth.uid).get();
  if (!profile.exists || profile.get('status') !== 'active' || profile.get('role') !== 'student') throw new HttpsError('permission-denied', 'An active student account is required.');
  const skills = await db.collection('users').doc(auth.uid).collection('skills').limit(100).get();
  const records = await Promise.all(skills.docs.map(async (skill) => {
    const endorsements = await skill.ref.collection('endorsements').limit(20).get();
    return {
      id: skill.id,
      name: skill.get('name') ?? skill.id,
      level: Number(skill.get('practicePercent') ?? 0),
      endorsements: endorsements.docs.map((endorsement) => ({ id: endorsement.id, note: endorsement.get('note') ?? '', createdAt: serializeForHttp(endorsement.get('createdAt')) ?? null })),
    };
  }));
  return { records };
});

const saveMySkill = onCall(async (request) => {
  const auth = requireAuth(request);
  const profile = await db.collection('users').doc(auth.uid).get();
  if (!profile.exists || profile.get('status') !== 'active' || profile.get('role') !== 'student') throw new HttpsError('permission-denied', 'An active student account is required.');
  const input = record(request.data);
  const skillId = requireId(input.skillId, 'skillId');
  const name = text(input.name, 'name', 100, true);
  const practicePercent = Number(input.practicePercent);
  if (!Number.isFinite(practicePercent) || practicePercent < 0 || practicePercent > 100) throw new HttpsError('invalid-argument', 'Practice progress must be from 0 to 100.');
  await db.collection('users').doc(auth.uid).collection('skills').doc(skillId).set({ name, practicePercent, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  return { ok: true };
});

const addStarterSkills = onCall(async (request) => {
  const auth = requireAuth(request);
  const profile = await db.collection('users').doc(auth.uid).get();
  if (!profile.exists || profile.get('status') !== 'active' || profile.get('role') !== 'student') throw new HttpsError('permission-denied', 'An active student account is required.');
  const input = record(request.data);
  if (!Array.isArray(input.skills) || input.skills.length > 50) throw new HttpsError('invalid-argument', 'A valid starter skill list is required.');
  const batch = db.batch();
  for (const value of input.skills) {
    const skill = record(value);
    const id = requireId(skill.id, 'skill id');
    const name = text(skill.name, 'skill name', 100, true);
    batch.set(db.collection('users').doc(auth.uid).collection('skills').doc(id), { name, practicePercent: 0, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  }
  await batch.commit();
  return { ok: true };
});

const saveInternship = onCall(async (request) => {
  const auth = await requireAdmin(request);
  const input = record(request.data);
  const data = record(input.data);
  const id = input.id ? requireId(input.id) : db.collection('internships').doc().id;
  const ref = db.collection('internships').doc(id);
  const status = text(data.status, 'status', 20, true);
  if (!allowedStatuses.has(status)) throw new HttpsError('invalid-argument', 'Choose draft, published, or archived.');
  const slots = Number(data.slots);
  if (!Number.isInteger(slots) || slots < 0 || slots > 10000) throw new HttpsError('invalid-argument', 'Slots must be a whole number from 0 to 10,000.');
  const organizationId = text(data.organizationId ?? '', 'organizationId', 128);
  if (organizationId) requireId(organizationId, 'organizationId');
  if (status === 'published' && !organizationId) throw new HttpsError('failed-precondition', 'Link this listing to a verified host organisation before publishing.');
  const title = text(data.title, 'title', 140, true);
  const suppliedHost = text(data.host ?? '', 'host', 160);
  const role = text(data.role, 'role', 140, true);
  const town = text(data.town, 'town', 100, true);
  const region = text(data.region, 'region', 30, true);
  if (!['Central', 'Eastern', 'Northern', 'Western'].includes(region)) throw new HttpsError('invalid-argument', 'Choose a valid Uganda region.');
  const support = text(data.support, 'support', 40, true);
  if (!['Paid', 'Transport', 'Unpaid'].includes(support)) throw new HttpsError('invalid-argument', 'Choose a supported internship benefit.');
  const description = text(data.description ?? '', 'description', 3000);
  const requirements = text(data.requirements ?? '', 'requirements', 2000);
  const discipline = text(data.discipline ?? '', 'discipline', 120);
  const district = text(data.district ?? town, 'district', 100);
  const institutionName = text(data.institutionName ?? '', 'institutionName', 180);
  const stipend = text(data.stipend ?? support, 'stipend', 180);
  const applicationInstructions = text(data.applicationInstructions ?? '', 'applicationInstructions', 2000);
  const supervisorName = text(data.supervisorName ?? '', 'supervisorName', 120);
  const coordinatorVisitWeek = text(data.coordinatorVisitWeek ?? '', 'coordinatorVisitWeek', 40);
  const coordinatorVisitPurpose = text(data.coordinatorVisitPurpose ?? '', 'coordinatorVisitPurpose', 240);
  const durationWeeks = data.durationWeeks === undefined || data.durationWeeks === '' ? null : Number(data.durationWeeks);
  if (durationWeeks !== null && (!Number.isInteger(durationWeeks) || durationWeeks < 1 || durationWeeks > 104)) throw new HttpsError('invalid-argument', 'Duration must be a whole number from 1 to 104 weeks.');
  if (!organizationId && !suppliedHost) throw new HttpsError('invalid-argument', 'Host organisation is required for an unlinked draft listing.');
  const auditRef = db.collection('auditLogs').doc();
  await db.runTransaction(async (transaction) => {
    const prior = input.id ? await transaction.get(ref) : null;
    if (input.id && !prior?.exists) throw new HttpsError('not-found', 'The internship listing no longer exists.');
    if (prior?.exists && typeof prior.get('sourcePlacementRequestId') === 'string' && !canSaveRequestDerivedListingStatus(prior.get('status'), status)) {
      throw new HttpsError('failed-precondition', 'Request-derived listing status changes must use the approved request publication workflow.');
    }
    const organization = organizationId ? await transaction.get(db.collection('organizations').doc(organizationId)) : null;
    if (organizationId && !organization?.exists) throw new HttpsError('failed-precondition', 'The linked host organisation does not exist.');
    if (status === 'published' && organization?.get('status') !== 'verified') throw new HttpsError('failed-precondition', 'Only a verified host organisation can be published.');
    const payload = {
      title,
      host: organization?.get('name') ?? suppliedHost,
      organizationId,
      role,
      town,
      region,
      ...(discipline ? { discipline } : {}),
      district,
      ...(institutionName ? { institutionName } : {}),
      support,
      stipend,
      ...(durationWeeks !== null ? { durationWeeks } : {}),
      description,
      requirements,
      ...(applicationInstructions ? { applicationInstructions } : {}),
      ...(supervisorName ? { supervisorName } : {}),
      ...(coordinatorVisitWeek ? { coordinatorVisitWeek } : {}),
      ...(coordinatorVisitPurpose ? { coordinatorVisitPurpose } : {}),
      slots,
      status,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: auth.uid,
      ...(prior?.exists ? {} : { createdAt: FieldValue.serverTimestamp(), createdBy: auth.uid }),
      ...(status === 'published' ? { publishedAt: FieldValue.serverTimestamp() } : {}),
    };
    transaction.set(ref, payload, { merge: true });
    transaction.create(auditRef, { actorUid: auth.uid, actorType: 'user', action: prior?.exists ? 'internship.updated' : 'internship.created', targetType: 'internship', targetId: id, changedFields: Object.keys(payload), createdAt: FieldValue.serverTimestamp() });
    if (status === 'published' && prior?.get('status') !== 'published') notifyRole(transaction, 'student', { type: 'listingPublished', title: 'New placement opportunity', message: `A new placement in ${town} is open for applications.`, href: `/internships/${id}` });
  });
  return { id };
});

const deleteInternship = onCall(async (request) => {
  const auth = await requireAdmin(request);
  const input = record(request.data);
  const id = requireId(input.id);
  const ref = db.collection('internships').doc(id);
  const existing = await ref.get();
  if (!existing.exists) throw new HttpsError('not-found', 'The internship listing no longer exists.');
  if (typeof existing.get('sourcePlacementRequestId') === 'string') throw new HttpsError('failed-precondition', 'Request-derived listings cannot be deleted through this action; preserve the request and audit trail.');
  const applications = await db.collection('applications').where('internshipId', '==', id).limit(1).get();
  if (!applications.empty) throw new HttpsError('failed-precondition', 'This listing has applications. Archive it instead of deleting it.');
  await ref.delete();
  await audit(auth.uid, 'internship.deleted', 'internship', id, ['deleted']);
  return { ok: true };
});

function validateManagedContent(collectionName: string, input: Record<string, unknown>) {
  const status = text(input.status, 'status', 20, true);
  if (!allowedStatuses.has(status)) throw new HttpsError('invalid-argument', 'Choose draft, published, or archived.');
  const common = { status };
  if (collectionName === 'events') {
    const startAt = text(input.startAt, 'startAt', 40, true);
    if (Number.isNaN(Date.parse(startAt))) throw new HttpsError('invalid-argument', 'Enter a valid event date and time.');
    return { ...common, title: text(input.title, 'title', 140, true), startAt, venue: text(input.venue, 'venue', 180, true), category: text(input.category, 'category', 80, true), description: text(input.description ?? '', 'description', 3000) };
  }
  if (collectionName === 'faqs') return { ...common, question: text(input.question, 'question', 240, true), answer: text(input.answer, 'answer', 3000, true) };
  return { ...common, title: text(input.title, 'title', 160, true), body: text(input.body, 'body', 10000, true), category: text(input.category ?? '', 'category', 80) };
}

const savePublicContent = onCall(async (request) => {
  const auth = await requireAdmin(request);
  const input = record(request.data);
  const collectionName = text(input.collection, 'collection', 32, true);
  if (!contentCollections.has(collectionName)) throw new HttpsError('invalid-argument', 'This content type cannot be managed here.');
  const data = validateManagedContent(collectionName, record(input.data));
  const id = input.id ? requireId(input.id) : db.collection(collectionName).doc().id;
  const ref = db.collection(collectionName).doc(id);
  const prior = input.id ? await ref.get() : null;
  if (input.id && !prior?.exists) throw new HttpsError('not-found', 'The content item no longer exists.');
  const payload = { ...data, updatedAt: FieldValue.serverTimestamp(), updatedBy: auth.uid, ...(prior?.exists ? {} : { createdAt: FieldValue.serverTimestamp(), createdBy: auth.uid }), ...(data.status === 'published' ? { publishedAt: FieldValue.serverTimestamp() } : {}) };
  await ref.set(payload, { merge: true });
  await audit(auth.uid, prior?.exists ? `${collectionName}.updated` : `${collectionName}.created`, collectionName, id, Object.keys(payload));
  return { id };
});

const deletePublicContent = onCall(async (request) => {
  const auth = await requireAdmin(request);
  const input = record(request.data);
  const collectionName = text(input.collection, 'collection', 32, true);
  if (!contentCollections.has(collectionName)) throw new HttpsError('invalid-argument', 'This content type cannot be managed here.');
  const id = requireId(input.id);
  const ref = db.collection(collectionName).doc(id);
  if (!(await ref.get()).exists) throw new HttpsError('not-found', 'The content item no longer exists.');
  await ref.delete();
  await audit(auth.uid, `${collectionName}.deleted`, collectionName, id, ['deleted']);
  return { ok: true };
});

const saveSiteSettings = onCall(async (request) => {
  const auth = await requireAdmin(request);
  const input = record(request.data);
  let validated: SiteSettingsData;
  try {
    validated = validateSiteSettings(record(input.data));
  } catch (cause) {
    if (cause instanceof SiteSettingsValidationError) throw new HttpsError('invalid-argument', cause.message);
    throw cause;
  }
  const ref = db.collection('siteSettings').doc('public');
  const prior = await ref.get();
  const payload = {
    ...validated,
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: auth.uid,
    ...(prior.exists ? {} : { createdAt: FieldValue.serverTimestamp(), createdBy: auth.uid }),
    ...(validated.status === 'published' ? { publishedAt: FieldValue.serverTimestamp(), publishedBy: auth.uid } : {}),
  };
  await ref.set(payload, { merge: true });
  await audit(auth.uid, prior.exists ? 'siteSettings.updated' : 'siteSettings.created', 'siteSettings', ref.id, Object.keys(validated));
  return { id: ref.id, settings: serializeForHttp(validated) };
});

const setUserRole = onCall(async (request) => {
  const auth = await requireAdmin(request);
  const input = record(request.data);
  const uid = requireId(input.uid, 'uid');
  const role = text(input.role, 'role', 40, true) as Role;
  if (!knownRoles.includes(role) || role === 'platformAdmin') {
    throw new HttpsError('failed-precondition', 'Platform-admin access is granted only by the one-time operator bootstrap.');
  }
  const ref = db.collection('users').doc(uid);
  const auditRef = db.collection('auditLogs').doc();
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) throw new HttpsError('not-found', 'The user profile does not exist.');
    if (isProtectedAdminProfile({ id: snapshot.id, email: snapshot.get('email'), emailNormalized: snapshot.get('emailNormalized'), protectedAdmin: snapshot.get('protectedAdmin') })) throw new HttpsError('failed-precondition', 'This protected administrator account cannot be changed through the app.');
    if (snapshot.get('role') === 'platformAdmin') throw new HttpsError('failed-precondition', 'Platform-admin accounts cannot be changed through this screen.');
    let affiliationRef;
    if (role === 'hostSupervisor') {
      const organizationId = snapshot.get('organizationId');
      if (typeof organizationId !== 'string' || !organizationId) throw new HttpsError('failed-precondition', 'Link this user to a verified host organisation before granting supervisor access.');
      affiliationRef = db.collection('organizations').doc(organizationId);
    } else if (role === 'universityCoordinator') {
      const institutionId = snapshot.get('institutionId');
      if (typeof institutionId !== 'string' || !institutionId) throw new HttpsError('failed-precondition', 'Link this user to a verified institution before granting coordinator access.');
      affiliationRef = db.collection('institutions').doc(institutionId);
    }
    if (affiliationRef) {
      const affiliation = await transaction.get(affiliationRef);
      if (!affiliation.exists || affiliation.get('status') !== 'verified') throw new HttpsError('failed-precondition', `The linked ${role === 'hostSupervisor' ? 'host organisation' : 'institution'} is not verified.`);
    }
    transaction.update(ref, { role, updatedAt: FieldValue.serverTimestamp(), updatedBy: auth.uid });
    transaction.create(auditRef, { actorUid: auth.uid, actorType: 'user', action: 'user.role_changed', targetType: 'user', targetId: uid, changedFields: ['role'], createdAt: FieldValue.serverTimestamp() });
  });
  return { ok: true };
});

const setAdminAccess = onCall(async (request) => {
  const auth = await requireAdmin(request);
  const input = record(request.data);
  const uid = requireId(input.uid, 'uid');
  if (typeof input.admin !== 'boolean') throw new HttpsError('invalid-argument', 'admin must be a boolean.');
  if (auth.uid === uid) throw new HttpsError('failed-precondition', 'You cannot grant or revoke your own administrator access.');
  const ref = db.collection('users').doc(uid);
  const profile = await ref.get();
  if (!profile.exists) throw new HttpsError('not-found', 'The Firestore user profile does not exist.');
  if (profile.get('status') !== 'active') throw new HttpsError('failed-precondition', 'Only an active profile can receive administrator access.');
  if (input.admin === true) {
    const previousRole = profile.get('role');
    if (previousRole === 'platformAdmin') throw new HttpsError('already-exists', 'This account already has administrator access.');
    if (!knownRoles.includes(previousRole as Role) || previousRole === 'platformAdmin') throw new HttpsError('failed-precondition', 'The profile role cannot be safely preserved for an administrator grant.');
    const client = getSupabaseAdminClient();
    let supabaseUid = String(profile.get('supabaseUid') ?? '');
    let matchedUser: { id: string; email?: string; email_confirmed_at?: string | null } | null = null;
    if (supabaseUid) {
      const result = await client.auth.admin.getUserById(supabaseUid);
      if (result.error) throw new HttpsError('failed-precondition', 'The target Supabase Auth account could not be verified.');
      matchedUser = result.data.user;
    } else {
      const email = String(profile.get('email') ?? '').trim().toLowerCase();
      if (!email) throw new HttpsError('failed-precondition', 'The profile needs a verified Supabase Auth account before administrator access can be granted.');
      for (let page = 1; page <= 50 && !matchedUser; page += 1) {
        const result = await client.auth.admin.listUsers({ page, perPage: 1000 });
        if (result.error) throw new HttpsError('unavailable', 'Supabase accounts could not be checked.');
        matchedUser = result.data.users.find((user) => user.email?.trim().toLowerCase() === email) ?? null;
        if (result.data.users.length < 1000) break;
      }
    }
    if (!matchedUser || !matchedUser.email || !matchedUser.email_confirmed_at) throw new HttpsError('failed-precondition', 'Only a verified Supabase Auth account can receive administrator access.');
    if (matchedUser.email.trim().toLowerCase() !== String(profile.get('email') ?? '').trim().toLowerCase()) throw new HttpsError('failed-precondition', 'The Supabase account email does not match the Firestore profile.');
    supabaseUid = matchedUser.id;
    const auditRef = db.collection('auditLogs').doc();
    await db.runTransaction(async (transaction) => {
      const [current, linkedProfiles] = await Promise.all([
        transaction.get(ref),
        transaction.get(db.collection('users').where('supabaseUid', '==', supabaseUid).limit(2)),
      ]);
      if (!current.exists || current.get('status') !== 'active') throw new HttpsError('failed-precondition', 'Only an active Firestore profile can receive administrator access.');
      if (current.get('role') !== previousRole || !knownRoles.includes(current.get('role') as Role) || current.get('role') === 'platformAdmin') throw new HttpsError('failed-precondition', 'The Firestore profile changed during administrator verification. Reload and try again.');
      if (current.get('supabaseUid') && current.get('supabaseUid') !== matchedUser.id) throw new HttpsError('failed-precondition', 'This Firestore profile is now linked to another Supabase account.');
      if (String(current.get('email') ?? '').trim().toLowerCase() !== matchedUser.email?.trim().toLowerCase()) throw new HttpsError('failed-precondition', 'The Firestore profile email changed during administrator verification. Reload and try again.');
      const currentEmailNormalized = current.get('emailNormalized');
      if (typeof currentEmailNormalized === 'string' && currentEmailNormalized.trim().toLowerCase() !== matchedUser.email?.trim().toLowerCase()) throw new HttpsError('failed-precondition', 'The normalized profile email conflicts with the verified Supabase account.');
      if (linkedProfiles.docs.some((item) => item.id !== uid)) throw new HttpsError('failed-precondition', 'This Supabase account is already linked to a different Firestore profile.');
      if (current.get('roleBeforeAdmin')) throw new HttpsError('failed-precondition', 'This profile has an unresolved previous administrator role state. Contact the platform team.');
      const protectedAdmin = isProtectedAdminProfile({ id: current.id, email: current.get('email'), emailNormalized: current.get('emailNormalized'), protectedAdmin: current.get('protectedAdmin') });
      transaction.update(ref, { supabaseUid, emailNormalized: matchedUser.email.trim().toLowerCase(), roleBeforeAdmin: previousRole, role: 'platformAdmin', ...(protectedAdmin ? { protectedAdmin: true } : {}), updatedAt: FieldValue.serverTimestamp(), updatedBy: auth.uid });
      transaction.create(auditRef, { actorUid: auth.uid, actorType: 'user', action: 'admin.granted', targetType: 'user', targetId: uid, changedFields: ['supabaseUid', 'role', 'roleBeforeAdmin', ...(protectedAdmin ? ['protectedAdmin'] : [])], createdAt: FieldValue.serverTimestamp() });
    });
  } else {
    const auditRef = db.collection('auditLogs').doc();
    await db.runTransaction(async (transaction) => {
      const current = await transaction.get(ref);
      if (!current.exists) throw new HttpsError('not-found', 'The Firestore user profile does not exist.');
      if (isProtectedAdminProfile({ id: current.id, email: current.get('email'), emailNormalized: current.get('emailNormalized'), protectedAdmin: current.get('protectedAdmin') })) throw new HttpsError('failed-precondition', 'This protected administrator account cannot be revoked through the app.');
      if (current.get('role') !== 'platformAdmin') throw new HttpsError('failed-precondition', 'This account does not have administrator access.');
      const previousRole = current.get('roleBeforeAdmin');
      if (!knownRoles.includes(previousRole as Role) || previousRole === 'platformAdmin') throw new HttpsError('failed-precondition', 'The original profile role is unavailable; a trusted operator must restore it safely.');
      transaction.update(ref, { role: previousRole, roleBeforeAdmin: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp(), updatedBy: auth.uid });
      transaction.create(auditRef, { actorUid: auth.uid, actorType: 'user', action: 'admin.revoked', targetType: 'user', targetId: uid, changedFields: ['role', 'roleBeforeAdmin'], createdAt: FieldValue.serverTimestamp() });
    });
  }
  return { ok: true, admin: input.admin };
});

const setUserAffiliation = onCall(async (request) => {
  const auth = await requireAdmin(request);
  const input = record(request.data);
  const uid = requireId(input.uid, 'uid');
  const kind = text(input.kind, 'kind', 20, true);
  const affiliationId = requireId(input.affiliationId, 'affiliationId');
  if (!['organization', 'institution'].includes(kind)) throw new HttpsError('invalid-argument', 'Choose an organization or institution affiliation.');
  const userRef = db.collection('users').doc(uid);
  const field = kind === 'organization' ? 'organizationId' : 'institutionId';
  const recordRef = db.collection(kind === 'organization' ? 'organizations' : 'institutions').doc(affiliationId);
  const auditRef = db.collection('auditLogs').doc();
  await db.runTransaction(async (transaction) => {
    const [user, networkRecord] = await Promise.all([transaction.get(userRef), transaction.get(recordRef)]);
    if (!user.exists) throw new HttpsError('not-found', 'The user profile does not exist.');
    if (isProtectedAdminProfile({ id: user.id, email: user.get('email'), emailNormalized: user.get('emailNormalized'), protectedAdmin: user.get('protectedAdmin') })) throw new HttpsError('failed-precondition', 'This protected administrator account cannot be changed through the app.');
    if (user.get('role') === 'platformAdmin') throw new HttpsError('failed-precondition', 'Platform-admin affiliations are managed by the project operator.');
    if (user.get('role') === 'hostSupervisor' && kind !== 'organization') throw new HttpsError('failed-precondition', 'Host supervisors must be linked to a verified host organisation.');
    if (user.get('role') === 'universityCoordinator' && kind !== 'institution') throw new HttpsError('failed-precondition', 'University coordinators must be linked to a verified institution.');
    if (!networkRecord.exists || networkRecord.get('status') !== 'verified') throw new HttpsError('failed-precondition', 'Only verified organizations or institutions can be linked to user accounts.');
    if (user.get('role') === 'hostSupervisor' && user.get('organizationId') !== affiliationId) {
      const activePlacements = await transaction.get(db.collection('placements').where('supervisorUid', '==', uid));
      if (activePlacements.docs.some((placement) => placement.get('status') === 'active')) throw new HttpsError('failed-precondition', 'Complete or reassign this supervisor’s active placements before changing their host organisation.');
    }
    transaction.update(userRef, { [field]: affiliationId, updatedAt: FieldValue.serverTimestamp(), updatedBy: auth.uid });
    transaction.create(auditRef, { actorUid: auth.uid, actorType: 'user', action: `user.${kind}_linked`, targetType: 'user', targetId: uid, changedFields: [field], createdAt: FieldValue.serverTimestamp() });
  });
  return { ok: true };
});

const saveNetworkRecord = onCall(async (request) => {
  const auth = await requireAdmin(request);
  const input = record(request.data);
  const kind = text(input.kind, 'kind', 20, true);
  if (!['organization', 'institution'].includes(kind)) throw new HttpsError('invalid-argument', 'Choose organization or institution.');
  const data = record(input.data);
  const status = text(data.status, 'status', 20, true);
  if (!['pending', 'verified', 'rejected'].includes(status)) throw new HttpsError('invalid-argument', 'Choose pending, verified, or rejected.');
  const id = input.id ? requireId(input.id) : db.collection(kind === 'organization' ? 'organizations' : 'institutions').doc().id;
  const ref = db.collection(kind === 'organization' ? 'organizations' : 'institutions').doc(id);
  const name = text(data.name, 'name', 180, true);
  const town = text(data.town, 'town', 100, true);
  const region = text(data.region, 'region', 30, true);
  if (!['Central', 'Eastern', 'Northern', 'Western'].includes(region)) throw new HttpsError('invalid-argument', 'Choose a valid Uganda region.');
  const contactEmail = text(data.contactEmail ?? '', 'contactEmail', 254);
  if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) throw new HttpsError('invalid-argument', 'Enter a valid contact email address.');
  const website = kind === 'institution' ? text(data.website ?? '', 'website', 500) : '';
  if (website && !safeExternalUrl(website)) throw new HttpsError('invalid-argument', 'Website must be a valid http or https URL.');
  const auditRef = db.collection('auditLogs').doc();
  await db.runTransaction(async (transaction) => {
    const prior = input.id ? await transaction.get(ref) : null;
    if (input.id && !prior?.exists) throw new HttpsError('not-found', 'The organization or institution no longer exists.');
    const affiliationField = kind === 'organization' ? 'organizationId' : 'institutionId';
    const linkedUsers = prior?.exists && prior.get('status') !== status
      ? await transaction.get(db.collection('users').where(affiliationField, '==', id).limit(100))
      : null;
    const payload = {
      name, town, region, contactEmail, status, ...(kind === 'institution' ? { website } : {}),
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: auth.uid,
      ...(prior?.exists ? {} : { createdAt: FieldValue.serverTimestamp(), createdBy: auth.uid }),
      ...(status === 'verified' ? { verifiedAt: FieldValue.serverTimestamp(), verifiedBy: auth.uid } : { verifiedAt: FieldValue.delete(), verifiedBy: FieldValue.delete() }),
    };
    transaction.set(ref, payload, { merge: true });
    transaction.create(auditRef, { actorUid: auth.uid, actorType: 'user', action: `${kind}.${status}`, targetType: kind, targetId: id, changedFields: Object.keys(payload), createdAt: FieldValue.serverTimestamp() });
    if (linkedUsers) for (const linkedUser of linkedUsers.docs) {
      if (linkedUser.get('status') !== 'active') continue;
      notifyUser(transaction, linkedUser.id, { type: 'verification', title: status === 'verified' ? 'Affiliation verified' : status === 'rejected' ? 'Affiliation status updated' : 'Affiliation review reopened', message: `${name} is now marked ${status}.`, href: kind === 'organization' ? '/organization' : '/coordinator' });
    }
  });
  return { id };
});

const reviewRegistration = onCall(async (request) => {
  const auth = await requireAdmin(request);
  const input = record(request.data);
  const uid = requireId(input.uid, 'uid');
  const decision = text(input.decision, 'decision', 20, true);
  if (!['approved', 'rejected'].includes(decision)) throw new HttpsError('invalid-argument', 'Choose approved or rejected.');
  const profileRef = db.collection('users').doc(uid);
  const auditRef = db.collection('auditLogs').doc();
  await db.runTransaction(async (transaction) => {
    const profile = await transaction.get(profileRef);
    if (!profile.exists) throw new HttpsError('not-found', 'The registration profile does not exist.');
    const role = profile.get('role');
    if (!registrationRoles.has(String(role))) throw new HttpsError('failed-precondition', 'Only host supervisor or university coordinator registrations can be reviewed.');
    const field = role === 'hostSupervisor' ? 'organizationId' : 'institutionId';
    const collectionName = role === 'hostSupervisor' ? 'organizations' : 'institutions';
    const affiliationId = profile.get(field);
    if (typeof affiliationId !== 'string' || !affiliationId) throw new HttpsError('failed-precondition', 'This registration has no linked affiliation.');
    const affiliationRef = db.collection(collectionName).doc(affiliationId);
    const affiliation = await transaction.get(affiliationRef);
    if (!affiliation.exists) throw new HttpsError('failed-precondition', 'The linked affiliation does not exist.');
    const affiliationStatus = affiliation.get('status');
    const transition = getRegistrationReviewTransition(profile.get('status'), affiliationStatus, decision as 'approved' | 'rejected');
    if (transition === 'already-approved') return true;
    if (transition === 'profile-not-pending') throw new HttpsError('failed-precondition', 'Only pending registrations can be reviewed.');
    if (transition === 'affiliation-not-pending') throw new HttpsError('failed-precondition', decision === 'approved' ? 'The linked affiliation must be pending or verified before this registration is approved.' : 'The linked affiliation must be pending before this registration is rejected.');
    if (decision === 'approved') {
      transaction.update(profileRef, { status: 'active', reviewedBy: auth.uid, reviewedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), updatedBy: auth.uid });
      if (affiliationStatus === 'pending') transaction.update(affiliationRef, { status: 'verified', verifiedBy: auth.uid, verifiedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), updatedBy: auth.uid });
    } else {
      transaction.update(profileRef, { status: 'rejected', reviewedBy: auth.uid, reviewedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), updatedBy: auth.uid });
      transaction.update(affiliationRef, { status: 'rejected', updatedAt: FieldValue.serverTimestamp(), updatedBy: auth.uid });
    }
    transaction.create(auditRef, { actorUid: auth.uid, actorType: 'user', action: `registration.${decision}`, targetType: 'user', targetId: uid, changedFields: ['status', field], createdAt: FieldValue.serverTimestamp() });
    notifyUser(transaction, uid, { type: 'verification', title: decision === 'approved' ? 'Organisation or institution verified' : 'Registration review update', message: decision === 'approved' ? 'Your account is active and your linked affiliation has been verified.' : 'Your registration was not approved. Contact the platform team if you need to provide further information.', href: '/dashboard' });
  });
  return { ok: true, status: decision === 'approved' ? 'active' : 'rejected' };
});

const setAccountStatus = onCall(async (request) => {
  const auth = await requireAdmin(request);
  const input = record(request.data);
  const uid = requireId(input.uid, 'uid');
  const status = text(input.status, 'status', 20, true);
  if (!['active', 'suspended'].includes(status)) throw new HttpsError('invalid-argument', 'Choose active or suspended.');
  if (uid === auth.uid) throw new HttpsError('failed-precondition', 'You cannot change your own account status.');
  const ref = db.collection('users').doc(uid);
  const snapshot = await ref.get();
  if (!snapshot.exists) throw new HttpsError('not-found', 'The user profile does not exist.');
  const currentStatus = snapshot.get('status');
  if (status === 'active' && currentStatus !== 'suspended') throw new HttpsError('failed-precondition', 'Only suspended accounts can be reactivated here. Use registration review to approve or reject a pending account.');
  if (status === 'suspended' && currentStatus !== 'active') throw new HttpsError('failed-precondition', 'Only active accounts can be suspended.');
  const protectedAdmin = isProtectedAdminProfile({ id: snapshot.id, email: snapshot.get('email'), emailNormalized: snapshot.get('emailNormalized'), protectedAdmin: snapshot.get('protectedAdmin') });
  if (protectedAdmin && status !== 'active') throw new HttpsError('failed-precondition', 'This protected administrator account cannot be suspended through the app.');
  if (snapshot.get('role') === 'platformAdmin' && !protectedAdmin) throw new HttpsError('failed-precondition', 'Platform-admin accounts are protected from suspension in this workflow.');
  await ref.update({ status, updatedAt: FieldValue.serverTimestamp(), updatedBy: auth.uid });
  await audit(auth.uid, `user.${status}`, 'user', uid, ['status']);
  return { ok: true };
});

const reviewApplication = onCall(async (request) => {
  const auth = await requireAdmin(request);
  const input = record(request.data);
  const applicationId = requireId(input.applicationId, 'applicationId');
  const status = text(input.status, 'status', 30, true);
  if (!['underReview', 'shortlisted', 'rejected', 'accepted'].includes(status)) throw new HttpsError('invalid-argument', 'Choose a supported application decision.');
  const appRef = db.collection('applications').doc(applicationId);
  const note = text(input.note ?? '', 'note', 1000);
  const placementRef = db.collection('placements').doc();
  const applicationAuditRef = db.collection('auditLogs').doc();
  const placementAuditRef = db.collection('auditLogs').doc();
  const slotAuditRef = db.collection('auditLogs').doc();
  await db.runTransaction(async (transaction) => {
    const appSnapshot = await transaction.get(appRef);
    if (!appSnapshot.exists) throw new HttpsError('not-found', 'The application no longer exists.');
    const priorStatus = appSnapshot.get('status');
    if (typeof priorStatus !== 'string' || !['applied', 'underReview', 'shortlisted'].includes(priorStatus)) throw new HttpsError('failed-precondition', 'This application can no longer be reviewed.');
    let internshipSnapshot;
    let studentSnapshot;
    let organizationId = '';
    let availableSlots = 0;
    const internshipRef = db.collection('internships').doc(String(appSnapshot.get('internshipId')));
    studentSnapshot = await transaction.get(db.collection('users').doc(String(appSnapshot.get('studentUid'))));
    if (!studentSnapshot.exists || studentSnapshot.get('status') !== 'active' || studentSnapshot.get('role') !== 'student') throw new HttpsError('failed-precondition', 'The student profile is no longer available for application review.');
    if (status === 'accepted') {
      internshipSnapshot = await transaction.get(internshipRef);
      if (!internshipSnapshot.exists) {
        throw new HttpsError('failed-precondition', 'The listing or student profile is no longer available for placement.');
      }
      if (internshipSnapshot.get('status') !== 'published') throw new HttpsError('failed-precondition', 'Reopen the internship listing before accepting an application.');
      const linkedOrganizationId = internshipSnapshot.get('organizationId');
      if (typeof linkedOrganizationId !== 'string' || !linkedOrganizationId) throw new HttpsError('failed-precondition', 'This listing needs a confirmed host organisation before an application can be accepted.');
      const organization = await transaction.get(db.collection('organizations').doc(linkedOrganizationId));
      if (!organization.exists || organization.get('status') !== 'verified') throw new HttpsError('failed-precondition', 'The listing host organisation is no longer verified.');
      availableSlots = Number(internshipSnapshot.get('slots') ?? 0);
      if (!Number.isInteger(availableSlots) || availableSlots < 1) throw new HttpsError('failed-precondition', 'This listing has no available placement slots.');
      organizationId = linkedOrganizationId;
    }
    transaction.update(appRef, { status, reviewNote: note, reviewedBy: auth.uid, reviewedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    transaction.create(applicationAuditRef, { actorUid: auth.uid, actorType: 'user', action: `application.${status}`, targetType: 'application', targetId: applicationId, changedFields: ['status', 'reviewNote'], createdAt: FieldValue.serverTimestamp() });
    notifyUser(transaction, String(appSnapshot.get('studentUid')), { type: 'applicationStatus', title: `Application ${status.replace(/([A-Z])/g, ' $1').toLowerCase()}`, message: note || `Your application for “${asText(appSnapshot.get('internshipTitle'))}” was updated.`, href: '/dashboard' });
    if (status === 'accepted' && internshipSnapshot && studentSnapshot) {
      transaction.update(internshipRef, { slots: availableSlots - 1, updatedAt: FieldValue.serverTimestamp(), updatedBy: auth.uid });
      transaction.create(slotAuditRef, { actorUid: auth.uid, actorType: 'user', action: 'internship.slot_reserved', targetType: 'internship', targetId: internshipSnapshot.id, changedFields: ['slots'], createdAt: FieldValue.serverTimestamp() });
      transaction.create(placementRef, {
        applicationId,
        internshipId: appSnapshot.get('internshipId'),
        internshipTitle: appSnapshot.get('internshipTitle') ?? '',
        studentUid: appSnapshot.get('studentUid'),
        organizationId,
        supervisorUid: internshipSnapshot.get('supervisorUid') ?? '',
        institutionId: studentSnapshot.get('institutionId') ?? '',
        status: 'active',
        createdAt: FieldValue.serverTimestamp(),
        createdBy: auth.uid,
      });
      transaction.create(placementAuditRef, { actorUid: auth.uid, actorType: 'user', action: 'placement.created', targetType: 'placement', targetId: placementRef.id, changedFields: ['studentUid', 'internshipId', 'status'], createdAt: FieldValue.serverTimestamp() });
      notifyUser(transaction, String(appSnapshot.get('studentUid')), { type: 'placementAssigned', title: 'Placement assigned', message: `You have been assigned to “${asText(appSnapshot.get('internshipTitle'))}”.`, href: '/dashboard' });
      const supervisorUid = internshipSnapshot.get('supervisorUid');
      if (typeof supervisorUid === 'string' && supervisorUid) notifyUser(transaction, supervisorUid, { type: 'placementAssigned', title: 'New intern assigned', message: `A student has been assigned to “${asText(appSnapshot.get('internshipTitle'))}”.`, href: '/organization' });
    }
  });
  return { ok: true, placementId: status === 'accepted' ? placementRef.id : null };
});

const assignPlacementSupervisor = onCall(async (request) => {
  const auth = await requireAdmin(request);
  const input = record(request.data);
  const placementId = requireId(input.placementId, 'placementId');
  const supervisorUid = requireId(input.supervisorUid, 'supervisorUid');
  const placementRef = db.collection('placements').doc(placementId);
  const supervisorRef = db.collection('users').doc(supervisorUid);
  const auditRef = db.collection('auditLogs').doc();
  await db.runTransaction(async (transaction) => {
    const [placement, supervisor] = await Promise.all([transaction.get(placementRef), transaction.get(supervisorRef)]);
    if (!placement.exists) throw new HttpsError('not-found', 'The placement no longer exists.');
    if (placement.get('status') !== 'active') throw new HttpsError('failed-precondition', 'Only an active placement can receive a supervisor assignment.');
    if (!supervisor.exists || supervisor.get('role') !== 'hostSupervisor' || supervisor.get('status') !== 'active') throw new HttpsError('failed-precondition', 'Choose an active host supervisor account.');
    const organizationId = supervisor.get('organizationId');
    const organization = typeof organizationId === 'string' ? await transaction.get(db.collection('organizations').doc(organizationId)) : null;
    if (!organization?.exists || organization.get('status') !== 'verified') throw new HttpsError('failed-precondition', 'The supervisor must be linked to a verified host organisation.');
    if (typeof placement.get('organizationId') !== 'string' || !placement.get('organizationId') || placement.get('organizationId') !== organizationId) throw new HttpsError('failed-precondition', 'The supervisor organisation must exactly match the verified host organisation linked to this placement.');
    transaction.update(placementRef, { supervisorUid, organizationId, updatedAt: FieldValue.serverTimestamp(), updatedBy: auth.uid });
    transaction.create(auditRef, { actorUid: auth.uid, actorType: 'user', action: 'placement.supervisor_assigned', targetType: 'placement', targetId: placementId, changedFields: ['supervisorUid', 'organizationId'], createdAt: FieldValue.serverTimestamp() });
    const studentUid = String(placement.get('studentUid') ?? '');
    if (studentUid) notifyUser(transaction, studentUid, { type: 'placementAssigned', title: 'Host supervisor assigned', message: 'A host supervisor has been assigned to your placement.', href: '/dashboard' });
    notifyUser(transaction, supervisorUid, { type: 'placementAssigned', title: 'Placement assigned for supervision', message: 'You have been assigned to supervise a student placement.', href: '/organization' });
  });
  return { ok: true };
});

const setPlacementStatus = onCall(async (request) => {
  const auth = await requireAdmin(request);
  const input = record(request.data);
  const placementId = requireId(input.placementId, 'placementId');
  const status = text(input.status, 'status', 20, true);
  if (status !== 'completed') throw new HttpsError('invalid-argument', 'Only active placements may be marked completed.');
  const placementRef = db.collection('placements').doc(placementId);
  const auditRef = db.collection('auditLogs').doc();
  await db.runTransaction(async (transaction) => {
    const placement = await transaction.get(placementRef);
    if (!placement.exists) throw new HttpsError('not-found', 'The placement no longer exists.');
    if (placement.get('status') !== 'active') throw new HttpsError('failed-precondition', 'Only an active placement may be completed.');
    transaction.update(placementRef, { status: 'completed', completedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), updatedBy: auth.uid });
    transaction.create(auditRef, { actorUid: auth.uid, actorType: 'user', action: 'placement.completed', targetType: 'placement', targetId: placementId, changedFields: ['status', 'completedAt'], createdAt: FieldValue.serverTimestamp() });
    const studentUid = String(placement.get('studentUid') ?? '');
    if (studentUid) notifyUser(transaction, studentUid, { type: 'placementCompleted', title: 'Placement marked complete', message: 'Your placement has been marked complete. You can still access and download your logbook.', href: '/logbook' });
    const supervisorUid = String(placement.get('supervisorUid') ?? '');
    if (supervisorUid) notifyUser(transaction, supervisorUid, { type: 'placementCompleted', title: 'Placement marked complete', message: 'A placement you supervise has been marked complete.', href: '/organization' });
  });
  return { ok: true };
});

const submitPlacementRequest = onCall(async (request) => {
  const auth = requireAuth(request);
  const profileRef = db.collection('users').doc(auth.uid);
  const profile = await profileRef.get();
  if (!profile.exists || profile.get('status') !== 'active' || profile.get('role') !== 'hostSupervisor') throw new HttpsError('permission-denied', 'An active host supervisor account is required.');
  const organizationId = profile.get('organizationId');
  if (typeof organizationId !== 'string' || !organizationId) throw new HttpsError('failed-precondition', 'Your account must be linked to a verified organisation.');
  const input = record(request.data);
  let fields;
  try { fields = validatePlacementRequest(input); } catch (cause) { validationError(cause); }
  const organizationRef = db.collection('organizations').doc(organizationId);
  const requestId = input.requestId ? requireId(input.requestId, 'requestId') : db.collection('placementRequests').doc().id;
  const requestRef = db.collection('placementRequests').doc(requestId);
  const auditRef = db.collection('auditLogs').doc();
  await db.runTransaction(async (transaction) => {
    const [organization, prior] = await Promise.all([transaction.get(organizationRef), transaction.get(requestRef)]);
    if (!organization.exists || organization.get('status') !== 'verified') throw new HttpsError('failed-precondition', 'A verified host organisation is required to submit placement requests.');
    if (prior.exists && (prior.get('organizationId') !== organizationId || prior.get('requestedBy') !== auth.uid || prior.get('status') !== 'changesRequested')) throw new HttpsError('permission-denied', 'Only the requesting supervisor may resubmit a request that was returned for changes.');
    const payload = { ...fields, organizationId, organizationName: asText(organization.get('name')), requestedBy: auth.uid, status: 'pending', updatedAt: FieldValue.serverTimestamp(), ...(prior.exists ? { resubmittedAt: FieldValue.serverTimestamp() } : { createdAt: FieldValue.serverTimestamp() }) };
    if (prior.exists) transaction.update(requestRef, payload); else transaction.create(requestRef, payload);
    transaction.create(auditRef, { actorUid: auth.uid, actorType: 'user', action: prior.exists ? 'placementRequest.resubmitted' : 'placementRequest.submitted', targetType: 'placementRequest', targetId: requestId, changedFields: Object.keys(payload), createdAt: FieldValue.serverTimestamp() });
    notifyRole(transaction, 'platformAdmin', { type: 'placementRequest', title: prior.exists ? 'Placement request resubmitted' : 'New host placement request', message: `${asText(organization.get('name'))} submitted “${fields.titleOrField}”.`, href: '/admin?section=placementRequests' });
  });
  return { id: requestId };
});

const getMyPlacementRequests = onCall(async (request) => {
  const auth = requireAuth(request);
  const profile = await db.collection('users').doc(auth.uid).get();
  if (!profile.exists || profile.get('status') !== 'active' || profile.get('role') !== 'hostSupervisor') throw new HttpsError('permission-denied', 'An active host supervisor account is required.');
  const organizationId = profile.get('organizationId');
  const organization = typeof organizationId === 'string' ? await db.collection('organizations').doc(organizationId).get() : null;
  if (!organization?.exists || organization.get('status') !== 'verified') throw new HttpsError('permission-denied', 'A verified host organisation is required.');
  const snapshot = await db.collection('placementRequests').where('organizationId', '==', organizationId).limit(100).get();
  return { records: snapshot.docs.map((item) => ({ id: item.id, ...(serializeForHttp(item.data()) as Record<string, unknown>) })) };
});

const reviewPlacementRequest = onCall(async (request) => {
  const auth = await requireAdmin(request);
  const input = record(request.data);
  const id = requireId(input.requestId, 'requestId');
  const status = text(input.status, 'status', 24, true);
  if (!['underReview', 'changesRequested', 'approved', 'rejected'].includes(status)) throw new HttpsError('invalid-argument', 'Choose a valid placement-request review decision.');
  const note = text(input.note ?? '', 'note', 1500, status === 'changesRequested' || status === 'rejected');
  const requestRef = db.collection('placementRequests').doc(id);
  const auditRef = db.collection('auditLogs').doc();
  const listingRef = db.collection('internships').doc();
  await db.runTransaction(async (transaction) => {
    const placementRequest = await transaction.get(requestRef);
    if (!placementRequest.exists) throw new HttpsError('not-found', 'The placement request no longer exists.');
    if (!canTransitionPlacementRequest(placementRequest.get('status'), status)) throw new HttpsError('failed-precondition', 'This placement request cannot move to the selected status.');
    let listingId = placementRequest.get('listingId');
    if (status === 'approved' && typeof listingId !== 'string') {
      const organizationId = String(placementRequest.get('organizationId') ?? '');
      const organization = await transaction.get(db.collection('organizations').doc(organizationId));
      if (!organization.exists || organization.get('status') !== 'verified') throw new HttpsError('failed-precondition', 'The host organisation must remain verified before approval.');
      listingId = listingRef.id;
      const compensation = asText(placementRequest.get('compensation'));
      transaction.create(listingRef, {
        title: placementRequest.get('titleOrField'), host: organization.get('name'), organizationId,
        role: placementRequest.get('titleOrField'), town: placementRequest.get('town'), region: placementRequest.get('region'),
        slots: placementRequest.get('internsRequired'), support: /transport/i.test(compensation) ? 'Transport' : /stipend|paid/i.test(compensation) ? 'Paid' : 'Unpaid',
        description: placementRequest.get('additionalRequirements') ?? '', requirements: placementRequest.get('requiredProgramsSkills'),
        supervisorName: placementRequest.get('supervisorName') ?? '',
        status: 'draft', sourcePlacementRequestId: id, expectedStartDate: placementRequest.get('expectedStartDate'),
        applicationDeadline: placementRequest.get('applicationDeadline'), durationWeeks: placementRequest.get('durationWeeks'),
        createdAt: FieldValue.serverTimestamp(), createdBy: auth.uid, updatedAt: FieldValue.serverTimestamp(), updatedBy: auth.uid,
      });
    }
    transaction.update(requestRef, { status, reviewNote: note, reviewedBy: auth.uid, reviewedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), ...(status === 'approved' ? { listingId } : {}) });
    transaction.create(auditRef, { actorUid: auth.uid, actorType: 'user', action: `placementRequest.${status}`, targetType: 'placementRequest', targetId: id, changedFields: ['status', 'reviewNote', ...(status === 'approved' ? ['listingId'] : [])], createdAt: FieldValue.serverTimestamp() });
    const requester = String(placementRequest.get('requestedBy') ?? '');
    if (requester) notifyUser(transaction, requester, { type: 'placementRequest', title: `Placement request ${status.replace(/([A-Z])/g, ' $1').toLowerCase()}`, message: note || `Your request “${asText(placementRequest.get('titleOrField'))}” was updated.`, href: '/organization' });
  });
  return { ok: true };
});

const publishPlacementRequest = onCall(async (request) => {
  const auth = await requireAdmin(request);
  const input = record(request.data);
  const id = requireId(input.requestId, 'requestId');
  const requestRef = db.collection('placementRequests').doc(id);
  const auditRef = db.collection('auditLogs').doc();
  await db.runTransaction(async (transaction) => {
    const placementRequest = await transaction.get(requestRef);
    if (!placementRequest.exists || placementRequest.get('status') !== 'approved') throw new HttpsError('failed-precondition', 'Only an approved request can be published.');
    const listingId = placementRequest.get('listingId');
    if (typeof listingId !== 'string') throw new HttpsError('failed-precondition', 'The approved request has no linked draft listing.');
    const listingRef = db.collection('internships').doc(listingId);
    const [listing, organization] = await Promise.all([transaction.get(listingRef), transaction.get(db.collection('organizations').doc(String(placementRequest.get('organizationId'))))]);
    if (!listing.exists || listing.get('status') !== 'draft' || listing.get('sourcePlacementRequestId') !== id || listing.get('organizationId') !== placementRequest.get('organizationId')) throw new HttpsError('failed-precondition', 'The linked request-derived listing must be a matching draft before publication.');
    if (!organization.exists || organization.get('status') !== 'verified') throw new HttpsError('failed-precondition', 'The host organisation must remain verified before publication.');
    transaction.update(listingRef, { status: 'published', publishedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), updatedBy: auth.uid });
    transaction.update(requestRef, { status: 'published', publishedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    transaction.create(auditRef, { actorUid: auth.uid, actorType: 'user', action: 'placementRequest.published', targetType: 'placementRequest', targetId: id, changedFields: ['status', 'listingId'], createdAt: FieldValue.serverTimestamp() });
    const requester = String(placementRequest.get('requestedBy') ?? '');
    if (requester) notifyUser(transaction, requester, { type: 'listingPublished', title: 'Placement published', message: `The placement “${asText(placementRequest.get('titleOrField'))}” is now open to student applications.`, href: `/internships/${listingId}` });
    notifyRole(transaction, 'student', { type: 'listingPublished', title: 'New placement opportunity', message: `A new placement in ${asText(placementRequest.get('town'))} is open for applications.`, href: `/internships/${listingId}` });
  });
  return { ok: true };
});

const withdrawApplication = onCall(async (request) => {
  const auth = requireAuth(request);
  const input = record(request.data);
  const applicationId = requireId(input.applicationId, 'applicationId');
  const applicationRef = db.collection('applications').doc(applicationId);
  const auditRef = db.collection('auditLogs').doc();
  await db.runTransaction(async (transaction) => {
    const application = await transaction.get(applicationRef);
    if (!application.exists || application.get('studentUid') !== auth.uid) throw new HttpsError('permission-denied', 'This application is not available to your account.');
    if (!canWithdrawApplication(application.get('status'))) throw new HttpsError('failed-precondition', 'Only an application still awaiting review can be withdrawn.');
    transaction.update(applicationRef, { status: 'withdrawn', withdrawnAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    transaction.create(auditRef, { actorUid: auth.uid, actorType: 'user', action: 'application.withdrawn', targetType: 'application', targetId: applicationId, changedFields: ['status', 'withdrawnAt'], createdAt: FieldValue.serverTimestamp() });
    notifyRole(transaction, 'platformAdmin', { type: 'application', title: 'Student withdrew an application', message: `Application ${applicationId} was withdrawn before review.`, href: '/admin?section=applications' });
  });
  return { ok: true };
});

const getMyNotifications = onCall(async (request) => {
  const auth = requireAuth(request);
  const profile = await db.collection('users').doc(auth.uid).get();
  if (!profile.exists || profile.get('status') !== 'active') throw new HttpsError('permission-denied', 'An active profile is required.');
  const role = String(profile.get('role'));
  const [personal, roleWide] = await Promise.all([
    db.collection('notifications').where('recipientUid', '==', auth.uid).limit(100).get(),
    db.collection('notifications').where('recipientRole', '==', role).limit(100).get(),
  ]);
  const byId = new Map([...personal.docs, ...roleWide.docs].map((item) => [item.id, item]));
  const records = [...byId.values()].filter((item) => canReadNotification({ recipientUid: item.get('recipientUid'), recipientRole: item.get('recipientRole') }, { uid: auth.uid, role })).map((item) => ({
    id: item.id, type: item.get('type') ?? 'update', title: item.get('title') ?? 'Update', message: item.get('message') ?? '', href: item.get('href') ?? '/dashboard',
    read: item.get('recipientUid') === auth.uid ? Boolean(item.get('readAt')) : Array.isArray(item.get('readBy')) && (item.get('readBy') as unknown[]).includes(auth.uid),
    createdAt: serializeForHttp(item.get('createdAt')) ?? null,
  }));
  records.sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
  return { records };
});

const markNotificationRead = onCall(async (request) => {
  const auth = requireAuth(request);
  const profile = await db.collection('users').doc(auth.uid).get();
  if (!profile.exists || profile.get('status') !== 'active') throw new HttpsError('permission-denied', 'An active profile is required.');
  const ref = db.collection('notifications').doc(requireId(record(request.data).notificationId, 'notificationId'));
  await db.runTransaction(async (transaction) => {
    const notification = await transaction.get(ref);
    if (!notification.exists || !canReadNotification({ recipientUid: notification.get('recipientUid'), recipientRole: notification.get('recipientRole') }, { uid: auth.uid, role: String(profile.get('role')) })) throw new HttpsError('permission-denied', 'This notification is not available to your account.');
    if (notification.get('recipientUid') === auth.uid) transaction.update(ref, { readAt: FieldValue.serverTimestamp() });
    else {
      const readBy = Array.isArray(notification.get('readBy')) ? notification.get('readBy') as string[] : [];
      if (!readBy.includes(auth.uid)) transaction.update(ref, { readBy: [...readBy, auth.uid] });
    }
  });
  return { ok: true };
});

const getMyLogbookWorkspace = onCall(async (request) => {
  const auth = requireAuth(request);
  const profile = await db.collection('users').doc(auth.uid).get();
  if (!profile.exists || profile.get('status') !== 'active') throw new HttpsError('permission-denied', 'An active account is required.');
  const role = profile.get('role');
  let placementQuery;
  if (role === 'student') placementQuery = db.collection('placements').where('studentUid', '==', auth.uid);
  else if (role === 'hostSupervisor') {
    const organizationId = profile.get('organizationId');
    const organization = typeof organizationId === 'string' ? await db.collection('organizations').doc(organizationId).get() : null;
    if (!organization?.exists) throw new HttpsError('permission-denied', 'Your host organisation link could not be found.');
    if (organization.get('status') !== 'verified') return { role, placements: [], entries: [], affiliation: serializeForHttp({ id: organization.id, ...organization.data() }) };
    placementQuery = db.collection('placements').where('supervisorUid', '==', auth.uid);
  }
  else if (role === 'universityCoordinator' && profile.get('institutionId')) {
    const institution = await db.collection('institutions').doc(String(profile.get('institutionId'))).get();
    if (!institution.exists || institution.get('status') !== 'verified') throw new HttpsError('permission-denied', 'A verified institution is required for coordinator access.');
    placementQuery = db.collection('placements').where('institutionId', '==', profile.get('institutionId'));
  }
  else throw new HttpsError('permission-denied', 'This account cannot access the logbook workspace.');
  const placementSnapshot = await placementQuery.limit(101).get();
  const placementsMayBeTruncated = placementSnapshot.size > 100;
  const organizationId = profile.get('organizationId');
  let affiliation: DocumentSnapshot | null = null;
  if (role === 'hostSupervisor' && typeof organizationId === 'string') affiliation = await db.collection('organizations').doc(organizationId).get();
  if (role === 'universityCoordinator' && typeof profile.get('institutionId') === 'string') affiliation = await db.collection('institutions').doc(String(profile.get('institutionId'))).get();
  const placements = placementSnapshot.docs.slice(0, 100)
    .filter((item) => role !== 'hostSupervisor' || item.get('organizationId') === organizationId)
    .map((item) => ({ id: item.id, studentUid: item.get('studentUid') ?? '', supervisorUid: item.get('supervisorUid') ?? '', institutionId: item.get('institutionId') ?? '', organizationId: item.get('organizationId') ?? '', internshipId: item.get('internshipId') ?? '', status: item.get('status') ?? '', internshipTitle: item.get('internshipTitle') ?? item.get('internshipId') ?? '', startDate: serializeForHttp(item.get('startDate')) ?? null, endDate: serializeForHttp(item.get('endDate')) ?? null, durationWeeks: Number(item.get('durationWeeks') ?? 0) || null }));
  const scopedPlacements = await Promise.all(placements.map(async (placement) => {
    const [student, organization, institution, supervisor, internship] = await Promise.all([
      db.collection('users').doc(String(placement.studentUid)).get(),
      typeof placement.organizationId === 'string' && placement.organizationId ? db.collection('organizations').doc(placement.organizationId).get() : Promise.resolve(null),
      typeof placement.institutionId === 'string' && placement.institutionId ? db.collection('institutions').doc(placement.institutionId).get() : Promise.resolve(null),
      typeof placement.supervisorUid === 'string' && placement.supervisorUid ? db.collection('users').doc(placement.supervisorUid).get() : Promise.resolve(null),
      role === 'student' && typeof placement.internshipId === 'string' && placement.internshipId ? db.collection('internships').doc(placement.internshipId).get() : Promise.resolve(null),
    ]);
    return {
      ...placement,
      startDate: placement.startDate ?? (role === 'student' ? serializeForHttp(internship?.get('expectedStartDate') ?? internship?.get('startDate')) ?? null : null),
      endDate: placement.endDate ?? (role === 'student' ? serializeForHttp(internship?.get('endDate')) ?? null : null),
      durationWeeks: placement.durationWeeks ?? (role === 'student' ? Number(internship?.get('durationWeeks') ?? 0) || null : null),
      studentName: student.exists ? asText(student.get('displayName')) : '',
      studentEmail: student.exists && role === 'student' ? asText(student.get('email')) : '',
      studentCourse: student.exists ? asText(student.get('course')) : '',
      studentStudyYear: student.exists ? asText(student.get('studyYear')) : '',
      studentCvAvailable: student.exists && typeof student.get('cvStoragePath') === 'string',
      hostName: organization?.exists ? asText(organization.get('name')) : '',
      hostTown: organization?.exists ? asText(organization.get('town')) : '',
      hostRegion: organization?.exists ? asText(organization.get('region')) : '',
      hostContactEmail: organization?.exists ? asText(organization.get('contactEmail')) : '',
      institutionName: institution?.exists ? asText(institution.get('name')) : '',
      institutionTown: institution?.exists ? asText(institution.get('town')) : '',
      institutionRegion: institution?.exists ? asText(institution.get('region')) : '',
      supervisorName: supervisor?.exists ? asText(supervisor.get('displayName')) : '',
      supervisorEmail: supervisor?.exists ? asText(supervisor.get('contactEmail')) : '',
    };
  }));
  const entrySnapshots = await Promise.all(scopedPlacements.map(async (placement) => {
    const rows: DocumentSnapshot[] = []; let cursor: DocumentSnapshot | null = null; let truncated = false;
    for (let page = 0; page < (role === 'hostSupervisor' || role === 'student' ? 20 : 1); page += 1) {
      let query = db.collection('logbookEntries').where('placementId', '==', placement.id);
      if (cursor) query = query.startAfter(cursor);
      const result = await query.limit(100).get(); rows.push(...result.docs);
      if (result.size < 100) break;
      cursor = result.docs[result.docs.length - 1] ?? null;
      if (page === (role === 'hostSupervisor' || role === 'student' ? 19 : 0)) {
        const next = await db.collection('logbookEntries').where('placementId', '==', placement.id).startAfter(cursor).limit(1).get();
        truncated = next.size > 0; break;
      }
    }
    return { rows, truncated };
  }));
  const entriesMayBeTruncated = entrySnapshots.some((snapshot) => snapshot.truncated);
  const entries = entrySnapshots.flatMap((snapshot) => snapshot.rows
    .filter((item) => role !== 'student' || isStudentLogbookEntryOwner(item.get('studentUid'), auth.uid))
    .map((item) => ({
    id: item.id,
    placementId: item.get('placementId') ?? '',
    studentUid: item.get('studentUid') ?? '',
    week: item.get('week') ?? 0,
    topic: item.get('topic') ?? '',
    theory: item.get('theory') ?? '',
    tasks: item.get('tasks') ?? '',
    result: item.get('result') ?? '',
    challenges: item.get('challenges') ?? '',
    lessons: item.get('lessons') ?? '',
    notes: item.get('notes') ?? '',
    dateStart: item.get('dateStart') ?? '',
    dateEnd: item.get('dateEnd') ?? '',
    hours: item.get('hours') ?? 0,
    status: item.get('status') ?? 'pending',
    reviewNote: item.get('reviewNote') ?? '',
    reviewedBy: item.get('reviewedBy') ?? '',
    reviewerName: asText(item.get('reviewerName')),
    reviewedAt: serializeForHttp(item.get('reviewedAt')) ?? null,
    reviewHistory: serializeForHttp(Array.isArray(item.get('reviewHistory')) ? item.get('reviewHistory') : []),
    attachmentName: typeof record(item.get('attachment')).fileName === 'string' ? record(item.get('attachment')).fileName : '',
    attachmentContentType: typeof record(item.get('attachment')).contentType === 'string' ? record(item.get('attachment')).contentType : '',
    createdAt: serializeForHttp(item.get('createdAt')) ?? null,
  })));
  return { role, placements: scopedPlacements, entries, entriesMayBeTruncated, placementsMayBeTruncated, affiliation: affiliation?.exists ? serializeForHttp({ id: affiliation.id, ...affiliation.data() }) : null };
});

const createLogbookAttachmentUpload = onCall(async (request) => {
  const auth = requireAuth(request); const input = record(request.data); const placementId = requireId(input.placementId, 'placementId'); const entryId = requireId(input.entryId, 'entryId');
  const profile = await db.collection('users').doc(auth.uid).get(); const placement = await db.collection('placements').doc(placementId).get(); const entry = await db.collection('logbookEntries').doc(entryId).get();
  if (!profile.exists || profile.get('role') !== 'student' || profile.get('status') !== 'active' || !placement.exists || placement.get('studentUid') !== auth.uid || !entry.exists || entry.get('studentUid') !== auth.uid || entry.get('placementId') !== placementId) throw new HttpsError('permission-denied', 'Only the student who owns this entry and placement may attach a file.');
  const contentType = text(input.contentType, 'contentType', 100, true).toLowerCase(); const fileName = text(input.fileName, 'fileName', 120, true).replace(/[^A-Za-z0-9._-]/g, '_'); const size = Number(input.size);
  const allowed = new Set(['application/pdf','image/jpeg','image/png','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document']);
  if (!allowed.has(contentType) || !Number.isFinite(size) || size <= 0 || size > 8 * 1024 * 1024) throw new HttpsError('invalid-argument', 'Attach a PDF, Word, JPG or PNG file up to 8 MB.');
  const bucket = Deno.env.get('PRIVATE_PROFILE_BUCKET') || 'private-profile-documents'; const path = `${auth.uid}/logbook/${placementId}/${crypto.randomUUID()}-${fileName}`;
  const result = await getSupabaseAdminClient().storage.from(bucket).createSignedUploadUrl(path);
  if (result.error || !result.data) throw new HttpsError('unavailable', 'Private attachment storage is unavailable.');
  return { bucket, path, token: result.data.token };
});
const completeLogbookAttachmentUpload = onCall(async (request) => {
  const auth = requireAuth(request); const input = record(request.data); const placementId = requireId(input.placementId, 'placementId'); const entryId = requireId(input.entryId, 'entryId'); const path = text(input.path, 'path', 400, true);
  if (!path.startsWith(`${auth.uid}/logbook/${placementId}/`)) throw new HttpsError('permission-denied', 'This attachment is not owned by your account.');
  const placement = await db.collection('placements').doc(placementId).get(); const entryRef = db.collection('logbookEntries').doc(entryId); const entry = await entryRef.get();
  if (!placement.exists || placement.get('studentUid') !== auth.uid || !entry.exists || entry.get('studentUid') !== auth.uid || entry.get('placementId') !== placementId) throw new HttpsError('permission-denied', 'This logbook entry is not available to your account.');
  const fileName = path.split('/').at(-1)?.replace(/^[^-]+-/, '') ?? 'attachment';
  await entryRef.update({ attachment: { storagePath: path, fileName, contentType: text(input.contentType, 'contentType', 100, true).toLowerCase(), size: Number(input.size), uploadedAt: FieldValue.serverTimestamp() }, updatedAt: FieldValue.serverTimestamp() });
  await audit(auth.uid, 'logbook.attachmentUploaded', 'logbookEntry', entryId, ['attachment']); return { ok: true };
});
const getLogbookAttachmentDownload = onCall(async (request) => {
  const auth = requireAuth(request); const entryId = requireId(record(request.data).entryId, 'entryId'); const entry = await db.collection('logbookEntries').doc(entryId).get();
  if (!entry.exists) throw new HttpsError('not-found', 'Logbook entry not found.'); const studentUid = String(entry.get('studentUid') ?? ''); const placementId = String(entry.get('placementId') ?? '');
  const profile = await db.collection('users').doc(auth.uid).get(); const role = String(profile.get('role')); let assignedVerifiedSupervisor = false;
  if (role === 'hostSupervisor') {
    const orgId = String(profile.get('organizationId') ?? ''); const org = orgId ? await db.collection('organizations').doc(orgId).get() : null; const placement = await db.collection('placements').doc(placementId).get();
    assignedVerifiedSupervisor = Boolean(profile.exists && profile.get('status') === 'active' && org?.exists && org.get('status') === 'verified' && placement.exists && canSupervisorAccessStudentAttachment({ uid: auth.uid, role, status: String(profile.get('status')), organizationId: orgId }, placement.data() ?? {}, auth.uid, studentUid, orgId));
  }
  if (!canDownloadLogbookAttachment({ role, uid: auth.uid, active: profile.exists && profile.get('status') === 'active' }, studentUid, assignedVerifiedSupervisor)) throw new HttpsError('permission-denied', 'Only the student owner, assigned verified supervisor, or an active administrator may access this attachment.');
  const attachment = record(entry.get('attachment')); const path = attachment.storagePath;
  if (typeof path !== 'string' || !path.startsWith(`${studentUid}/logbook/${placementId}/`)) throw new HttpsError('not-found', 'No private attachment is available.');
  const bucket = Deno.env.get('PRIVATE_PROFILE_BUCKET') || 'private-profile-documents'; const result = await getSupabaseAdminClient().storage.from(bucket).createSignedUrl(path, 300);
  if (result.error || !result.data) throw new HttpsError('unavailable', 'Private attachment storage is unavailable.'); return { url: result.data.signedUrl, expiresIn: 300 };
});

async function requireCoordinatorScope(request: InternalRequest) {
  const auth = requireAuth(request);
  const actor = request[internalActorContext];
  const profile = await db.collection('users').doc(auth.uid).get();
  const institutionId = profile.get('institutionId');
  if (typeof institutionId !== 'string' || !institutionId) throw new HttpsError('failed-precondition', 'Your coordinator account is not linked to an institution.');
  const institution = await db.collection('institutions').doc(institutionId).get();
  if (!profile.exists || !institution.exists || !canAccessCoordinatorWorkspace({ actorRole: actor?.role, profileRole: profile.get('role'), profileStatus: profile.get('status'), institutionId, institutionStatus: institution.get('status') })) throw new HttpsError('permission-denied', 'An active coordinator linked to a verified institution is required.');
  return { auth, profile, institution, institutionId };
}

function coordinatorFiltersFrom(value: unknown) {
  const input = record(value);
  const status = text(input.status ?? '', 'status', 20);
  if (status && !['active', 'completed'].includes(status)) throw new HttpsError('invalid-argument', 'Choose an available placement status.');
  const course = text(input.course ?? '', 'course', 120);
  const overdue = text(input.overdue ?? 'any', 'overdue', 8, true);
  if (!['any', 'yes', 'no', 'unknown'].includes(overdue)) throw new HttpsError('invalid-argument', 'Choose a valid overdue filter.');
  const date = (raw: unknown, field: string) => {
    const value = text(raw ?? '', field, 10);
    if (!value) return '';
    const timestamp = Date.parse(`${value}T00:00:00.000Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== value) throw new HttpsError('invalid-argument', `Enter a valid ${field} date.`);
    return value;
  };
  const from = date(input.from, 'from'); const to = date(input.to, 'to');
  if (from && to && from > to) throw new HttpsError('invalid-argument', 'The start date must not be after the end date.');
  return { status, course, overdue: overdue as 'any' | 'yes' | 'no' | 'unknown', from, to };
}

function optionalCursor(value: unknown, field: string): string {
  if (value === undefined || value === null || value === '') return '';
  return requireId(value, field);
}

function summarizeCoordinatorPlacement(placement: QueryDocumentSnapshot, student: QueryDocumentSnapshot, organization: QueryDocumentSnapshot | null, logbooks: Awaited<ReturnType<ReturnType<typeof db.collection>['get']>>, skills: Awaited<ReturnType<ReturnType<typeof db.collection>['get']>>) {
  const entryDocs = logbooks.docs.slice(0, 100);
  const entries = entryDocs.map((entry) => ({ id: entry.id, week: entry.get('week') ?? null, hours: Number(entry.get('hours') ?? 0), status: String(entry.get('status') ?? 'pending'), topic: String(entry.get('topic') ?? ''), submittedAt: serializeForHttp(entry.get('submittedAt') ?? entry.get('createdAt')) ?? null }));
  const statuses: Record<string, number> = { draft: 0, pending: 0, returned: 0, signed: 0, other: 0 };
  const weeks: Record<string, Set<string>> = { draft: new Set(), pending: new Set(), returned: new Set(), signed: new Set() };
  for (const entry of entries) {
    const status = ['returned', 'changesRequested'].includes(entry.status) ? 'returned' : entry.status;
    statuses[status in statuses ? status : 'other'] += 1;
    if (status in weeks && entry.week !== null && entry.week !== undefined) weeks[status].add(String(entry.week));
  }
  const datedEntries = entries.map((entry) => ({ ...entry, time: entry.submittedAt ? Date.parse(String(entry.submittedAt)) : 0 })).filter((entry) => entry.time > 0).sort((a, b) => b.time - a.time);
  const latestEntry = datedEntries[0] ? { id: datedEntries[0].id, topic: datedEntries[0].topic, week: datedEntries[0].week, status: datedEntries[0].status, submittedAt: datedEntries[0].submittedAt } : null;
  const lastDate = latestEntry?.submittedAt ? Date.parse(String(latestEntry.submittedAt)) : 0;
  const logbookSummaryComplete = logbooks.size <= 100;
  const overdue = String(placement.get('status') ?? '') === 'active' && (!lastDate || Date.now() - lastDate > 7 * 86400000);
  const overdueState = !logbookSummaryComplete ? 'unknown' : overdue ? 'overdue' : 'current';
  const overdueDays = overdueState === 'overdue' && lastDate ? Math.max(0, Math.floor((Date.now() - lastDate) / 86400000) - 7) : null;
  const skillDocs = skills.docs.slice(0, 20);
  return {
    id: placement.id,
    studentUid: String(placement.get('studentUid') ?? ''),
    studentName: student.exists ? asText(student.get('displayName')) : '',
    course: student.exists ? asText(student.get('course')) : '',
    studyYear: student.exists ? asText(student.get('studyYear')) : '',
    status: String(placement.get('status') ?? ''),
    internshipTitle: String(placement.get('internshipTitle') ?? placement.get('internshipId') ?? ''),
    organizationId: String(placement.get('organizationId') ?? ''),
    organizationName: organization?.exists ? asText(organization.get('name')) : '',
    supervisorUid: String(placement.get('supervisorUid') ?? ''),
    startDate: serializeForHttp(placement.get('startDate')) ?? null,
    endDate: serializeForHttp(placement.get('endDate')) ?? null,
    logbookEntries: entries.length,
    logbookStatusCounts: statuses,
    uniqueWeeksByStatus: Object.fromEntries(Object.entries(weeks).map(([key, value]) => [key, value.size])),
    totalHours: entries.reduce((total, entry) => total + (Number.isFinite(entry.hours) ? entry.hours : 0), 0),
    latestEntry,
    lastLogbookAt: latestEntry?.submittedAt ?? null,
    overdue: overdueState === 'overdue',
    overdueState,
    overdueDays,
    logbookSummaryComplete,
    logbookSummaryLimit: 100,
    skills: skillDocs.map((skill) => ({ id: skill.id, name: asText(skill.get('name'), skill.id), practicePercent: Number(skill.get('practicePercent') ?? 0) || 0 })),
    skillsMayBeTruncated: skills.size > 20,
    skillsSummaryLimit: 20,
  };
}

const getMyCoordinatorWorkspace = onCall(async (request) => {
  const { institution, institutionId } = await requireCoordinatorScope(request);
  const input = record(request.data);
  const filters = coordinatorFiltersFrom(input.filters);
  const cursorId = optionalCursor(input.cursor, 'cursor');
  const pageSize = normalizeCoordinatorPageSize(input.pageSize, 20, 25);
  let query = db.collection('placements').where('institutionId', '==', institutionId).orderBy(FieldPath.documentId()).limit(51);
  if (cursorId) {
    const cursor = await db.collection('placements').doc(cursorId).get();
    if (!cursor.exists || !canReadCoordinatorInstitutionRow(institutionId, cursor.get('institutionId'))) throw new HttpsError('permission-denied', 'The placement page cursor is outside your institution.');
    query = query.startAfter(cursor);
  }
  const snapshot = await query.get();
  const sourceHasMore = snapshot.docs.length > 50;
  const scannedDocs = snapshot.docs.slice(0, 50);
  const candidates = await Promise.all(scannedDocs.map(async (placement) => {
    if (!canReadCoordinatorInstitutionRow(institutionId, placement.get('institutionId'))) return null;
    const studentUid = String(placement.get('studentUid') ?? '');
    const organizationId = String(placement.get('organizationId') ?? '');
    const [student, organization, logbooks, skills] = await Promise.all([
      db.collection('users').doc(studentUid).get(),
      organizationId ? db.collection('organizations').doc(organizationId).get() : Promise.resolve(null),
      db.collection('logbookEntries').where('placementId', '==', placement.id).orderBy(FieldPath.documentId()).limit(101).get(),
      studentUid ? db.collection('users').doc(studentUid).collection('skills').orderBy(FieldPath.documentId()).limit(21).get() : Promise.resolve(null),
    ]);
    const summary = summarizeCoordinatorPlacement(placement, student, organization, logbooks, skills ?? { docs: [], size: 0 } as never);
    const endorsements = await Promise.all(summary.skills.map(async (skill) => {
      const result = await db.collection('users').doc(studentUid).collection('skills').doc(skill.id).collection('endorsements').where('placementId', '==', placement.id).limit(11).get();
      return { skillId: skill.id, endorsementCount: Math.min(result.size, 10), endorsements: result.docs.slice(0, 10).map((item) => ({ id: item.id, supervisorUid: String(item.get('supervisorUid') ?? ''), note: String(item.get('note') ?? ''), createdAt: serializeForHttp(item.get('createdAt')) ?? null })), mayBeTruncated: result.size > 10 };
    }));
    const enriched = { ...summary, skills: summary.skills.map((skill) => ({ ...skill, ...(endorsements.find((row) => row.skillId === skill.id) ?? { endorsementCount: 0, endorsements: [], mayBeTruncated: false }) })) };
    return matchesCoordinatorPlacement(enriched, filters) ? enriched : null;
  }));
  const matches = candidates.filter((item): item is NonNullable<typeof item> => item !== null);
  const page = selectCoordinatorPage(matches, pageSize);
  let nextCursor: string | null = null;
  if (page.nextCursor) nextCursor = page.nextCursor;
  else if (sourceHasMore) nextCursor = scannedDocs.at(-1)?.id ?? null;
  return {
    institution: serializeForHttp({ id: institution.id, name: institution.get('name') ?? '', town: institution.get('town') ?? '', region: institution.get('region') ?? '', contactEmail: institution.get('contactEmail') ?? '', status: institution.get('status') ?? '' }),
    placements: page.rows,
    nextCursor,
    hasMore: Boolean(nextCursor),
    scanned: nextCursor ? Math.max(1, scannedDocs.findIndex((doc) => doc.id === nextCursor) + 1) : scannedDocs.length,
    filters,
    limits: { placementPageSize: pageSize, placementScanSize: 50, logbookSummaryEntries: 100, skillsSummary: 20, endorsementsPerSkill: 10 },
  };
});

const getMyCoordinatorVisits = onCall(async (request) => {
  const { institutionId } = await requireCoordinatorScope(request);
  const input = record(request.data);
  const cursorId = optionalCursor(input.cursor, 'cursor');
  let query = db.collection('coordinatorVisits').where('institutionId', '==', institutionId).orderBy(FieldPath.documentId()).limit(51);
  if (cursorId) {
    const cursor = await db.collection('coordinatorVisits').doc(cursorId).get();
    if (!cursor.exists || !canReadCoordinatorInstitutionRow(institutionId, cursor.get('institutionId'))) throw new HttpsError('permission-denied', 'The visit page cursor is outside your institution.');
    query = query.startAfter(cursor);
  }
  const snapshot = await query.get();
  const docs = snapshot.docs.slice(0, 50);
  const visits = (await Promise.all(docs.map(async (visit) => {
    if (!canReadCoordinatorInstitutionRow(institutionId, visit.get('institutionId'))) return null;
    const placementId = String(visit.get('placementId') ?? '');
    const placement = placementId ? await db.collection('placements').doc(placementId).get() : null;
    if (!placement?.exists || !canReadCoordinatorInstitutionRow(institutionId, placement.get('institutionId'))) return null;
    const studentUid = String(visit.get('studentUid') ?? placement.get('studentUid') ?? '');
    const student = studentUid ? await db.collection('users').doc(studentUid).get() : null;
    return { id: visit.id, placementId, studentUid, studentName: student?.exists ? asText(student.get('displayName')) : '', course: student?.exists ? asText(student.get('course')) : '', internshipTitle: String(placement.get('internshipTitle') ?? placement.get('internshipId') ?? ''), visitAt: serializeForHttp(visit.get('visitAt')) ?? null, purpose: String(visit.get('purpose') ?? ''), notes: String(visit.get('notes') ?? ''), status: String(visit.get('status') ?? 'planned'), createdAt: serializeForHttp(visit.get('createdAt')) ?? null };
  }))).filter((item): item is NonNullable<typeof item> => item !== null);
  return { visits, nextCursor: snapshot.docs.length > 50 ? docs.at(-1)?.id ?? null : null, hasMore: snapshot.docs.length > 50, scanned: docs.length, limit: 50 };
});

const getMyCoordinatorPlacementDetails = onCall(async (request) => {
  const { institutionId } = await requireCoordinatorScope(request);
  const input = record(request.data);
  const placementId = requireId(input.placementId, 'placementId');
  const placement = await db.collection('placements').doc(placementId).get();
  if (!placement.exists || !canReadCoordinatorInstitutionRow(institutionId, placement.get('institutionId'))) throw new HttpsError('permission-denied', 'This placement is outside your institution.');
  const studentUid = String(placement.get('studentUid') ?? '');
  const includeLogbooks = input.includeLogbooks !== false;
  const includeSkills = input.includeSkills !== false;
  const logbookCursorId = includeLogbooks ? optionalCursor(input.logbookCursor, 'logbookCursor') : '';
  const skillCursorId = includeSkills ? optionalCursor(input.skillCursor, 'skillCursor') : '';
  let logbookQuery = db.collection('logbookEntries').where('placementId', '==', placementId).orderBy(FieldPath.documentId()).limit(26);
  if (logbookCursorId) {
    const cursor = await db.collection('logbookEntries').doc(logbookCursorId).get();
    if (!cursor.exists || cursor.get('placementId') !== placementId) throw new HttpsError('permission-denied', 'The logbook page cursor does not belong to this placement.');
    logbookQuery = logbookQuery.startAfter(cursor);
  }
  const skillsRef = db.collection('users').doc(studentUid).collection('skills');
  let skillQuery = skillsRef.orderBy(FieldPath.documentId()).limit(21);
  if (skillCursorId) {
    const cursor = await skillsRef.doc(skillCursorId).get();
    if (!cursor.exists) throw new HttpsError('permission-denied', 'The skill page cursor does not belong to this student.');
    skillQuery = skillQuery.startAfter(cursor);
  }
  const [logbookSnapshot, skillSnapshot] = await Promise.all([includeLogbooks ? logbookQuery.get() : Promise.resolve(null), includeSkills ? skillQuery.get() : Promise.resolve(null)]);
  const logbookDocs = logbookSnapshot?.docs ?? []; const skillDocs = skillSnapshot?.docs ?? [];
  const logbooks = logbookDocs.slice(0, 25).map((entry) => ({ id: entry.id, week: entry.get('week') ?? null, hours: Number(entry.get('hours') ?? 0), status: String(entry.get('status') ?? 'pending'), topic: String(entry.get('topic') ?? ''), submittedAt: serializeForHttp(entry.get('submittedAt') ?? entry.get('createdAt')) ?? null }));
  const skills = await Promise.all(skillDocs.slice(0, 20).map(async (skill) => {
    const endorsementSnapshot = await skill.ref.collection('endorsements').where('placementId', '==', placementId).limit(11).get();
    return { id: skill.id, name: asText(skill.get('name'), skill.id), practicePercent: Number(skill.get('practicePercent') ?? 0) || 0, endorsementCount: Math.min(endorsementSnapshot.size, 10), endorsements: endorsementSnapshot.docs.slice(0, 10).map((endorsement) => ({ id: endorsement.id, supervisorUid: String(endorsement.get('supervisorUid') ?? ''), note: String(endorsement.get('note') ?? ''), createdAt: serializeForHttp(endorsement.get('createdAt')) ?? null })), endorsementsMayBeTruncated: endorsementSnapshot.size > 10 };
  }));
  return {
    logbooks, nextLogbookCursor: logbookSnapshot && logbookSnapshot.docs.length > 25 ? logbooks.at(-1)?.id ?? null : null, hasMoreLogbooks: Boolean(logbookSnapshot && logbookSnapshot.docs.length > 25),
    skills, nextSkillCursor: skillSnapshot && skillSnapshot.docs.length > 20 ? skills.at(-1)?.id ?? null : null, hasMoreSkills: Boolean(skillSnapshot && skillSnapshot.docs.length > 20),
    limits: { logbooksPerPage: 25, skillsPerPage: 20, endorsementsPerSkill: 10 },
  };
});

const getMyCoordinatorSkillEndorsements = onCall(async (request) => {
  const { institutionId } = await requireCoordinatorScope(request);
  const input = record(request.data);
  const placementId = requireId(input.placementId, 'placementId');
  const skillId = requireId(input.skillId, 'skillId');
  const placement = await db.collection('placements').doc(placementId).get();
  if (!placement.exists || !canReadCoordinatorInstitutionRow(institutionId, placement.get('institutionId'))) throw new HttpsError('permission-denied', 'This placement is outside your institution.');
  const studentUid = String(placement.get('studentUid') ?? '');
  const skill = await db.collection('users').doc(studentUid).collection('skills').doc(skillId).get();
  if (!skill.exists) throw new HttpsError('not-found', 'The skill is not linked to this institution-scoped student.');
  const cursorId = optionalCursor(input.cursor, 'cursor');
  const endorsementsRef = skill.ref.collection('endorsements');
  let query = endorsementsRef.where('placementId', '==', placementId).orderBy(FieldPath.documentId()).limit(26);
  if (cursorId) {
    const cursor = await endorsementsRef.doc(cursorId).get();
    if (!cursor.exists || cursor.get('placementId') !== placementId) throw new HttpsError('permission-denied', 'The endorsement page cursor does not belong to this placement.');
    query = query.startAfter(cursor);
  }
  const snapshot = await query.get();
  const rows = snapshot.docs.slice(0, 25).map((item) => ({ id: item.id, supervisorUid: String(item.get('supervisorUid') ?? ''), note: String(item.get('note') ?? ''), createdAt: serializeForHttp(item.get('createdAt')) ?? null }));
  return { endorsements: rows, nextCursor: snapshot.docs.length > 25 ? rows.at(-1)?.id ?? null : null, hasMore: snapshot.docs.length > 25, limit: 25 };
});

const saveCoordinatorVisit = onCall(async (request) => {
  const { auth, institutionId } = await requireCoordinatorScope(request);
  const input = record(request.data);
  const placementId = requireId(input.placementId, 'placementId');
  const visitAt = text(input.visitAt, 'visitAt', 40, true);
  if (Number.isNaN(Date.parse(visitAt))) throw new HttpsError('invalid-argument', 'Enter a valid visit date and time.');
  const purpose = text(input.purpose, 'purpose', 500, true);
  const notes = text(input.notes ?? '', 'notes', 3000);
  const status = text(input.status ?? 'planned', 'status', 20, true);
  if (!['planned', 'completed'].includes(status)) throw new HttpsError('invalid-argument', 'Choose a planned or completed visit.');
  if (status === 'completed' && !notes) throw new HttpsError('invalid-argument', 'Add visit notes before marking a visit completed.');
  const visitRef = db.collection('coordinatorVisits').doc();
  const auditRef = db.collection('auditLogs').doc();
  await db.runTransaction(async (transaction) => {
    const placement = await transaction.get(db.collection('placements').doc(placementId));
    if (!placement.exists || !canReadCoordinatorInstitutionRow(institutionId, placement.get('institutionId'))) throw new HttpsError('permission-denied', 'This placement is outside your institution.');
    const studentUid = String(placement.get('studentUid') ?? '');
    transaction.create(visitRef, { institutionId, placementId, studentUid, coordinatorUid: auth.uid, visitAt: new Date(visitAt), purpose, notes, status, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    transaction.create(auditRef, { actorUid: auth.uid, actorType: 'user', action: `coordinatorVisit.${status}`, targetType: 'coordinatorVisit', targetId: visitRef.id, changedFields: ['visitAt', 'purpose', 'notes', 'status'], createdAt: FieldValue.serverTimestamp() });
    notifyUser(transaction, studentUid, { type: 'coordinatorVisit', title: status === 'planned' ? 'Institution visit scheduled' : 'Institution visit recorded', message: purpose, href: '/dashboard' });
  });
  return { id: visitRef.id };
});

const createLogbookEntry = onCall(async (request) => {
  const auth = requireAuth(request);
  const profile = await db.collection('users').doc(auth.uid).get();
  if (!profile.exists || profile.get('status') !== 'active' || profile.get('role') !== 'student') throw new HttpsError('permission-denied', 'An active student account is required.');
  const input = record(request.data);
  const placementId = requireId(input.placementId, 'placementId');
  let payload;
  try { payload = validateLogbookEntry(input, true); } catch (cause) { validationError(cause); }
  const placementRef = db.collection('placements').doc(placementId);
  const entryRef = db.collection('logbookEntries').doc();
  const auditRef = db.collection('auditLogs').doc();
  await db.runTransaction(async (transaction) => {
    const placement = await transaction.get(placementRef);
    if (!placement.exists || placement.get('studentUid') !== auth.uid || placement.get('status') !== 'active') throw new HttpsError('permission-denied', 'Choose one of your active placements.');
    transaction.create(entryRef, { ...payload, placementId, studentUid: auth.uid, status: 'pending', createdAt: FieldValue.serverTimestamp(), submittedAt: FieldValue.serverTimestamp(), reviewHistory: [] });
    transaction.create(auditRef, { actorUid: auth.uid, actorType: 'user', action: 'logbook.submitted', targetType: 'logbookEntry', targetId: entryRef.id, changedFields: ['week', 'hours', 'status'], createdAt: FieldValue.serverTimestamp() });
    const supervisorUid = placement.get('supervisorUid');
    if (typeof supervisorUid === 'string' && supervisorUid) notifyUser(transaction, supervisorUid, { type: 'logbookSubmitted', title: 'Logbook entry for review', message: `A student submitted week ${payload.week} for your assigned placement.`, href: '/logbook' });
  });
  return { id: entryRef.id };
});

const saveLogbookDraft = onCall(async (request) => {
  const auth = requireAuth(request);
  const profile = await db.collection('users').doc(auth.uid).get();
  if (!profile.exists || profile.get('status') !== 'active' || profile.get('role') !== 'student') throw new HttpsError('permission-denied', 'An active student account is required.');
  const input = record(request.data);
  const placementId = requireId(input.placementId, 'placementId');
  let fields;
  try { fields = validateLogbookEntry(input, false); } catch (cause) { validationError(cause); }
  const entryId = input.entryId ? requireId(input.entryId, 'entryId') : db.collection('logbookEntries').doc().id;
  const entryRef = db.collection('logbookEntries').doc(entryId);
  const placementRef = db.collection('placements').doc(placementId);
  const auditRef = db.collection('auditLogs').doc();
  await db.runTransaction(async (transaction) => {
    const [placement, existing] = await Promise.all([transaction.get(placementRef), transaction.get(entryRef)]);
    if (!placement.exists || placement.get('studentUid') !== auth.uid || placement.get('status') !== 'active') throw new HttpsError('permission-denied', 'Choose one of your active placements.');
    if (existing.exists && (existing.get('studentUid') !== auth.uid || !canEditLogbookEntry(existing.get('status')))) throw new HttpsError('permission-denied', 'Only your draft or returned entry can be edited.');
    const payload = { ...fields, placementId, studentUid: auth.uid, status: 'draft', updatedAt: FieldValue.serverTimestamp(), ...(existing.exists ? {} : { createdAt: FieldValue.serverTimestamp(), reviewHistory: [] }) };
    if (existing.exists) transaction.update(entryRef, payload); else transaction.create(entryRef, payload);
    transaction.create(auditRef, { actorUid: auth.uid, actorType: 'user', action: existing.exists ? 'logbook.draft_updated' : 'logbook.draft_saved', targetType: 'logbookEntry', targetId: entryId, changedFields: Object.keys(payload), createdAt: FieldValue.serverTimestamp() });
  });
  return { id: entryId };
});

const submitLogbookEntry = onCall(async (request) => {
  const auth = requireAuth(request);
  const profile = await db.collection('users').doc(auth.uid).get();
  if (!profile.exists || profile.get('status') !== 'active' || profile.get('role') !== 'student') throw new HttpsError('permission-denied', 'An active student account is required.');
  const input = record(request.data);
  const placementId = requireId(input.placementId, 'placementId');
  let fields;
  try { fields = validateLogbookEntry(input, true); } catch (cause) { validationError(cause); }
  const entryId = input.entryId ? requireId(input.entryId, 'entryId') : db.collection('logbookEntries').doc().id;
  const entryRef = db.collection('logbookEntries').doc(entryId);
  const placementRef = db.collection('placements').doc(placementId);
  const auditRef = db.collection('auditLogs').doc();
  await db.runTransaction(async (transaction) => {
    const [placement, existing] = await Promise.all([transaction.get(placementRef), transaction.get(entryRef)]);
    if (!placement.exists || placement.get('studentUid') !== auth.uid || placement.get('status') !== 'active') throw new HttpsError('permission-denied', 'Choose one of your active placements.');
    if (existing.exists && (existing.get('studentUid') !== auth.uid || existing.get('placementId') !== placementId || !canEditLogbookEntry(existing.get('status')))) throw new HttpsError('permission-denied', 'Only your draft or returned entry can be submitted.');
    const priorHistory = existing.exists && Array.isArray(existing.get('reviewHistory')) ? existing.get('reviewHistory') : [];
    const payload = { ...fields, placementId, studentUid: auth.uid, status: 'pending', submittedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), ...(existing.exists ? { reviewNote: FieldValue.delete(), reviewedBy: FieldValue.delete(), reviewedAt: FieldValue.delete(), reviewerName: FieldValue.delete(), lastReviewedBy: FieldValue.delete(), lastReviewedAt: FieldValue.delete() } : { createdAt: FieldValue.serverTimestamp() }), reviewHistory: priorHistory };
    if (existing.exists) transaction.update(entryRef, payload); else transaction.create(entryRef, payload);
    transaction.create(auditRef, { actorUid: auth.uid, actorType: 'user', action: 'logbook.submitted', targetType: 'logbookEntry', targetId: entryId, changedFields: Object.keys(payload), createdAt: FieldValue.serverTimestamp() });
    const supervisorUid = placement.get('supervisorUid');
    if (typeof supervisorUid === 'string' && supervisorUid) notifyUser(transaction, supervisorUid, { type: 'logbookSubmitted', title: 'Logbook entry for review', message: `A student submitted week ${fields.week} for your assigned placement.`, href: '/logbook' });
    else notifyRole(transaction, 'platformAdmin', { type: 'logbookSubmitted', title: 'Logbook needs supervisor assignment', message: `Entry ${entryId} was submitted without an assigned supervisor.`, href: '/admin?section=placements' });
  });
  return { id: entryId };
});

const getMySkillWorkspace = onCall(async (request) => {
  const auth = requireAuth(request);
  const profile = await db.collection('users').doc(auth.uid).get();
  if (!profile.exists || profile.get('status') !== 'active' || profile.get('role') !== 'hostSupervisor') {
    throw new HttpsError('permission-denied', 'An active host supervisor account is required.');
  }
  const organizationId = profile.get('organizationId');
  const organization = typeof organizationId === 'string' ? await db.collection('organizations').doc(organizationId).get() : null;
  if (!organization?.exists || organization.get('status') !== 'verified') throw new HttpsError('permission-denied', 'A verified host organisation is required for supervisor access.');
  const placements = await db.collection('placements').where('supervisorUid', '==', auth.uid).limit(100).get();
  const records = await Promise.all(placements.docs.map(async (placement) => {
    if (placement.get('organizationId') !== organizationId) return [];
    const studentUid = String(placement.get('studentUid') ?? '');
    if (!studentUid) return [];
    const skills = await db.collection('users').doc(studentUid).collection('skills').limit(100).get();
    return Promise.all(skills.docs.map(async (skill) => {
      const endorsements = await skill.ref.collection('endorsements').where('placementId', '==', placement.id).limit(20).get();
      return {
        studentUid,
        placementId: placement.id,
        placementTitle: placement.get('internshipTitle') ?? placement.get('internshipId') ?? '',
        skillId: skill.id,
        name: skill.get('name') ?? skill.id,
        practicePercent: skill.get('practicePercent') ?? 0,
        endorsedForPlacement: !endorsements.empty,
      };
    }));
  }));
  return { records: records.flat() };
});

const getAdminSkillWorkspace = onCall(async (request) => {
  await requireAdmin(request);
  const skills = await db.collectionGroup('skills').limit(200).get();
  const records = await Promise.all(skills.docs.map(async (skill) => {
    const studentUid = skill.ref.parent.parent?.id ?? '';
    const endorsements = await skill.ref.collection('endorsements').limit(20).get();
    return {
      id: skill.ref.path,
      studentUid,
      skillId: skill.id,
      name: skill.get('name') ?? skill.id,
      practicePercent: skill.get('practicePercent') ?? 0,
      endorsements: endorsements.docs.map((endorsement) => ({
        supervisorUid: endorsement.get('supervisorUid') ?? '',
        placementId: endorsement.get('placementId') ?? '',
        note: endorsement.get('note') ?? '',
        createdAt: endorsement.get('createdAt') instanceof Date ? (endorsement.get('createdAt') as Date).toISOString() : null,
      })),
    };
  }));
  return { records };
});

const createSkillEndorsement = onCall(async (request) => {
  const auth = requireAuth(request);
  const profile = await db.collection('users').doc(auth.uid).get();
  if (!profile.exists || profile.get('status') !== 'active' || profile.get('role') !== 'hostSupervisor') {
    throw new HttpsError('permission-denied', 'An active host supervisor account is required.');
  }
  const organizationId = profile.get('organizationId');
  const organization = typeof organizationId === 'string' ? await db.collection('organizations').doc(organizationId).get() : null;
  if (!organization?.exists || organization.get('status') !== 'verified') throw new HttpsError('permission-denied', 'A verified host organisation is required for supervisor access.');
  const input = record(request.data);
  const placementId = requireId(input.placementId, 'placementId');
  const studentUid = requireId(input.studentUid, 'studentUid');
  const skillId = requireId(input.skillId, 'skillId');
  const note = text(input.note, 'note', 1000, true);
  const placementRef = db.collection('placements').doc(placementId);
  const skillRef = db.collection('users').doc(studentUid).collection('skills').doc(skillId);
  const endorsementRef = skillRef.collection('endorsements').doc(`${placementId}_${auth.uid}`);
  const auditRef = db.collection('auditLogs').doc();
  await db.runTransaction(async (transaction) => {
    const [placement, skill, existing] = await Promise.all([
      transaction.get(placementRef), transaction.get(skillRef), transaction.get(endorsementRef),
    ]);
    if (!placement.exists || placement.get('studentUid') !== studentUid || placement.get('supervisorUid') !== auth.uid || placement.get('organizationId') !== organizationId) {
      throw new HttpsError('permission-denied', 'Only the assigned supervisor for this placement may endorse this skill.');
    }
    if (!skill.exists) throw new HttpsError('not-found', 'The student skill no longer exists.');
    if (existing.exists) throw new HttpsError('already-exists', 'You have already endorsed this skill for this placement.');
    transaction.create(endorsementRef, { studentUid, supervisorUid: auth.uid, placementId, note, createdAt: FieldValue.serverTimestamp() });
    transaction.create(auditRef, { actorUid: auth.uid, actorType: 'user', action: 'skill.endorsed', targetType: 'skill', targetId: skillId, changedFields: ['endorsement'], createdAt: FieldValue.serverTimestamp() });
  });
  return { ok: true };
});

const reviewLogbookEntry = onCall(async (request) => {
  const internalActor = (request as InternalRequest)[internalActorContext];
  const caller = requireAuth(request);
  const input = record(request.data);
  const entryId = requireId(input.entryId, 'entryId');
  const decision = text(input.decision, 'decision', 20, true);
  if (!['signed', 'returned'].includes(decision)) throw new HttpsError('invalid-argument', 'Choose signed or returned.');
  const note = text(input.note, 'note', 1000, true);
  const entryRef = db.collection('logbookEntries').doc(entryId);
  const auditRef = db.collection('auditLogs').doc();
  await db.runTransaction(async (transaction) => {
    const entry = await transaction.get(entryRef);
    if (!entry.exists || entry.get('status') !== 'pending') throw new HttpsError('failed-precondition', 'This entry is no longer awaiting review.');
    const profileRef = db.collection('users').doc(caller.uid);
    const profile = await transaction.get(profileRef);
    if (!profile.exists || profile.get('status') !== 'active') throw new HttpsError('permission-denied', 'An active account is required.');
    const isAdmin = internalActor?.role === 'platformAdmin';
    const placementRef = db.collection('placements').doc(String(entry.get('placementId')));
    const placement = await transaction.get(placementRef);
    let isAssignedSupervisor = false;
    if (profile.get('role') === 'hostSupervisor' && placement.exists && placement.get('supervisorUid') === caller.uid) {
      const organizationId = profile.get('organizationId');
      if (typeof organizationId === 'string') {
        const organization = await transaction.get(db.collection('organizations').doc(organizationId));
        isAssignedSupervisor = organization.exists && organization.get('status') === 'verified' && placement.get('organizationId') === organizationId;
      }
    }
    if (!isAdmin && !canSignLogbookEntry({ role: profile.get('role'), uid: caller.uid }, placement.exists ? placement.get('supervisorUid') : undefined, isAssignedSupervisor)) throw new HttpsError('permission-denied', 'Only the assigned supervisor for a verified host may sign this entry; students cannot approve their own logbooks.');
    if (isAdmin && decision === 'signed') throw new HttpsError('permission-denied', 'An administrator cannot sign on behalf of the assigned supervisor.');
    const reviewHistory = Array.isArray(entry.get('reviewHistory')) ? entry.get('reviewHistory') as Record<string, unknown>[] : [];
    const reviewerName = asText(profile.get('displayName'));
    transaction.update(entryRef, { status: decision, reviewNote: note, reviewedBy: caller.uid, reviewerName, reviewedAt: FieldValue.serverTimestamp(), reviewHistory: [...reviewHistory, { decision, note, reviewerUid: caller.uid, reviewerName, reviewedAt: new Date() }] });
    transaction.create(auditRef, { actorUid: caller.uid, actorType: 'user', action: `logbook.${decision}`, targetType: 'logbookEntry', targetId: entryId, changedFields: ['status', 'reviewNote', 'reviewedBy', 'reviewerName', 'reviewedAt', 'reviewHistory'], createdAt: FieldValue.serverTimestamp() });
    const studentUid = String(entry.get('studentUid') ?? '');
    if (studentUid) notifyUser(transaction, studentUid, { type: 'logbookReview', title: decision === 'signed' ? 'Logbook entry signed' : 'Logbook changes requested', message: note, href: '/logbook' });
  });
  return { ok: true };
});

const submitContentReport = onCall(async (request) => {
  const input = record(request.data);
  const targetType = text(input.targetType, 'targetType', 30, true);
  if (!['internship', 'event', 'resource', 'faq'].includes(targetType)) throw new HttpsError('invalid-argument', 'Unsupported reported content.');
  const collection = ({ internship: 'internships', event: 'events', resource: 'resources', faq: 'faqs' } as Record<string, string>)[targetType];
  const targetId = requireId(input.targetId, 'targetId');
  if (!(await db.collection(collection).doc(targetId).get()).exists) throw new HttpsError('not-found', 'The reported item could not be found.');
  const reason = text(input.reason, 'reason', 60, true);
  const details = text(input.details, 'details', 2000, false);
  const auth = request.auth;
  const ref = db.collection('contentReports').doc();
  await ref.create({ targetType, targetId, reason, details, reporterUid: auth?.uid ?? '', reporterEmail: typeof input.email === 'string' ? input.email.slice(0, 254) : '', status: 'new', createdAt: FieldValue.serverTimestamp() });
  await db.runTransaction(async (tx) => { notifyRole(tx, 'platformAdmin', { type: 'contentReport', title: 'New public-content report', message: `${targetType} · ${reason}`, href: '/admin' }); });
  if (auth?.uid) await audit(auth.uid, 'contentReport.created', 'contentReport', ref.id, ['targetType','targetId','reason']);
  return { id: ref.id, ok: true };
});
const getMyPublishedListings = onCall(async (request) => {
  const auth = requireAuth(request); const profile = await db.collection('users').doc(auth.uid).get();
  const orgId = String(profile.get('organizationId') ?? ''); const org = orgId ? await db.collection('organizations').doc(orgId).get() : null;
  if (!profile.exists || profile.get('role') !== 'hostSupervisor' || profile.get('status') !== 'active' || !org?.exists || org.get('status') !== 'verified') throw new HttpsError('permission-denied', 'A verified host supervisor account is required.');
  const rows = await db.collection('internships').where('organizationId', '==', orgId).limit(100).get();
  return { listings: rows.docs.filter((row) => row.get('status') === 'published').map((row) => ({ id: row.id, title: row.get('title') ?? '', town: row.get('town') ?? '', region: row.get('region') ?? '', status: row.get('status') })) };
});
const getMySupportConversations = onCall(async (request) => {
  const auth = requireAuth(request);
  const profile = await db.collection('users').doc(auth.uid).get();
  if (!profile.exists || profile.get('role') !== 'hostSupervisor' || profile.get('status') !== 'active') throw new HttpsError('permission-denied', 'An active host supervisor account is required.');
  const orgId = String(profile.get('organizationId') ?? '');
  const org = orgId ? await db.collection('organizations').doc(orgId).get() : null;
  if (!org?.exists || org.get('status') !== 'verified') throw new HttpsError('permission-denied', 'A verified host organisation is required.');
  const snapshot = await db.collection('supportConversations').where('hostUid', '==', auth.uid).limit(100).get();
  return { conversations: snapshot.docs.filter((doc) => doc.get('organizationId') === orgId).map((doc) => ({ id: doc.id, ...record(serializeForHttp(doc.data())) })) };
});
const createHostSupportConversation = onCall(async (request) => {
  const auth = requireAuth(request); const input = record(request.data);
  const profile = await db.collection('users').doc(auth.uid).get(); const orgId = String(profile.get('organizationId') ?? '');
  const org = orgId ? await db.collection('organizations').doc(orgId).get() : null;
  if (!profile.exists || profile.get('role') !== 'hostSupervisor' || profile.get('status') !== 'active' || !org?.exists || org.get('status') !== 'verified') throw new HttpsError('permission-denied', 'A verified host supervisor account is required.');
  const subject = text(input.subject, 'subject', 140, true); const message = text(input.message, 'message', 4000, true);
  const conversation = db.collection('supportConversations').doc(); const firstMessage = conversation.collection('messages').doc();
  await db.runTransaction(async (tx) => {
    tx.create(conversation, { hostUid: auth.uid, organizationId: orgId, subject, status: 'open', createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    tx.create(firstMessage, { senderUid: auth.uid, senderRole: 'hostSupervisor', message, createdAt: FieldValue.serverTimestamp() });
    tx.create(db.collection('auditLogs').doc(), { actorUid: auth.uid, actorType: 'user', action: 'hostSupport.created', targetType: 'supportConversation', targetId: conversation.id, changedFields: ['subject','message'], createdAt: FieldValue.serverTimestamp() });
    notifyRole(tx, 'platformAdmin', { type: 'hostSupport', title: 'Host support request', message: subject, href: '/admin' });
  });
  return { id: conversation.id, ok: true };
});
const getSupportConversation = onCall(async (request) => {
  const auth = requireAuth(request); const input = record(request.data); const id = requireId(input.id, 'id');
  const conversation = await db.collection('supportConversations').doc(id).get();
  if (!conversation.exists) throw new HttpsError('not-found', 'Support conversation not found.');
  const profile = await db.collection('users').doc(auth.uid).get(); const admin = profile.get('role') === 'platformAdmin' && profile.get('status') === 'active';
  const scope = { hostUid: conversation.get('hostUid'), organizationId: conversation.get('organizationId') };
  const actor = { uid: auth.uid, role: String(profile.get('role')), organizationId: String(profile.get('organizationId') ?? '') };
  if (!profile.exists || profile.get('status') !== 'active' || !canAccessSupportConversation(scope, actor, admin)) throw new HttpsError('permission-denied', 'This private support conversation is not available to your account.');
  if (!admin) { const org = actor.organizationId ? await db.collection('organizations').doc(actor.organizationId).get() : null; if (actor.role !== 'hostSupervisor' || !org?.exists || org.get('status') !== 'verified') throw new HttpsError('permission-denied', 'A verified host organisation is required to read support messages.'); }
  const messages = await conversation.ref.collection('messages').orderBy('createdAt', 'asc').limit(200).get();
  return { conversation: { id, ...record(serializeForHttp(conversation.data())) }, messages: messages.docs.map((doc) => ({ id: doc.id, ...record(serializeForHttp(doc.data())) })) };
});
const replySupportConversation = onCall(async (request) => {
  const auth = requireAuth(request); const input = record(request.data); const id = requireId(input.id, 'id');
  const message = text(input.message, 'message', 4000, true); const ref = db.collection('supportConversations').doc(id);
  const profile = await db.collection('users').doc(auth.uid).get(); const admin = profile.get('role') === 'platformAdmin' && profile.get('status') === 'active';
  const orgId = String(profile.get('organizationId') ?? '');
  const actorOrg = !admin && orgId ? await db.collection('organizations').doc(orgId).get() : null;
  if (!admin && (!profile.exists || profile.get('status') !== 'active' || profile.get('role') !== 'hostSupervisor' || !actorOrg?.exists || actorOrg.get('status') !== 'verified')) throw new HttpsError('permission-denied', 'A verified host supervisor account is required.');
  await db.runTransaction(async (tx) => {
    const conv = await tx.get(ref); if (!conv.exists) throw new HttpsError('not-found', 'Support conversation not found.');
    const scope = { hostUid: conv.get('hostUid'), organizationId: conv.get('organizationId') };
    const actor = { uid: auth.uid, role: String(profile.get('role')), organizationId: orgId };
    if (!canAccessSupportConversation(scope, actor, admin) || !canSendSupportReply({ status: conv.get('status') }, actor, admin)) throw new HttpsError('permission-denied', 'You cannot reply to this conversation.');
    const messageRef = ref.collection('messages').doc();
    tx.create(messageRef, { senderUid: auth.uid, senderRole: admin ? 'platformAdmin' : 'hostSupervisor', message, createdAt: FieldValue.serverTimestamp() });
    tx.update(ref, { status: admin ? 'waitingForHost' : 'open', updatedAt: FieldValue.serverTimestamp(), lastMessage: message });
    tx.create(db.collection('auditLogs').doc(), { actorUid: auth.uid, actorType: 'user', action: admin ? 'hostSupport.adminReplied' : 'hostSupport.hostReplied', targetType: 'supportConversation', targetId: id, changedFields: ['message','status'], createdAt: FieldValue.serverTimestamp() });
    if (admin) notifyUser(tx, String(conv.get('hostUid')), { type: 'supportReply', title: 'Administrator replied to your support request', message, href: '/organization' });
    else notifyRole(tx, 'platformAdmin', { type: 'hostSupportReply', title: 'Host replied to support', message: String(conv.get('subject') ?? ''), href: '/admin' });
  });
  return { ok: true };
});
const getMyPlacementChangeRequests = onCall(async (request) => {
  const auth = requireAuth(request); const profile = await db.collection('users').doc(auth.uid).get();
  if (!profile.exists || profile.get('role') !== 'hostSupervisor' || profile.get('status') !== 'active') throw new HttpsError('permission-denied', 'An active host supervisor account is required.');
  const orgId = String(profile.get('organizationId') ?? ''); const org = orgId ? await db.collection('organizations').doc(orgId).get() : null;
  if (!org?.exists || org.get('status') !== 'verified') throw new HttpsError('permission-denied', 'A verified host organisation is required.');
  const rows = await db.collection('hostPlacementChangeRequests').where('hostUid', '==', auth.uid).limit(100).get();
  return { records: rows.docs.filter((row) => row.get('organizationId') === orgId).map((row) => ({ id: row.id, ...record(serializeForHttp(row.data())) })) };
});
const createPlacementChangeRequest = onCall(async (request) => {
  const auth = requireAuth(request); const input = record(request.data); const profile = await db.collection('users').doc(auth.uid).get();
  const orgId = String(profile.get('organizationId') ?? ''); const org = orgId ? await db.collection('organizations').doc(orgId).get() : null;
  if (!profile.exists || profile.get('role') !== 'hostSupervisor' || profile.get('status') !== 'active' || !org?.exists || org.get('status') !== 'verified') throw new HttpsError('permission-denied', 'A verified host supervisor account is required.');
  const listingId = requireId(input.listingId, 'listingId'); const changes = record(input.changes);
  const allowed = ['title','role','town','region','support','slots','description','requirements'];
  const clean: Record<string, unknown> = {}; for (const key of allowed) if (changes[key] !== undefined) clean[key] = text(changes[key], key, 2000, true);
  if (clean.slots !== undefined && (!/^\d+$/.test(String(clean.slots)) || Number(clean.slots) < 0 || Number(clean.slots) > 500)) throw new HttpsError('invalid-argument', 'Available slots must be a whole number from 0 to 500.');
  if (clean.region !== undefined && !['Central','Eastern','Northern','Western'].includes(String(clean.region))) throw new HttpsError('invalid-argument', 'Choose a valid Uganda region.');
  if (!Object.keys(clean).length) throw new HttpsError('invalid-argument', 'Provide at least one proposed listing change.');
  const listing = await db.collection('internships').doc(listingId).get();
  if (!listing.exists || listing.get('status') !== 'published' || listing.get('organizationId') !== orgId) throw new HttpsError('permission-denied', 'You may request changes only for your organisation’s published listings.');
  const ref = db.collection('hostPlacementChangeRequests').doc();
  await ref.create({ listingId, organizationId: orgId, hostUid: auth.uid, changes: clean, status: 'pending', createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
  await audit(auth.uid, 'placementChangeRequest.created', 'hostPlacementChangeRequest', ref.id, Object.keys(clean));
  await db.runTransaction(async (tx) => { notifyRole(tx, 'platformAdmin', { type: 'placementChangeRequest', title: 'Placement listing change request', message: asText(listing.get('title')), href: '/admin' }); });
  return { id: ref.id, ok: true };
});
const reviewPlacementChangeRequest = onCall(async (request) => {
  const admin = await requireAdmin(request); const input = record(request.data); const id = requireId(input.id, 'id'); const decision = text(input.decision, 'decision', 20, true);
  if (!['approved','rejected'].includes(decision)) throw new HttpsError('invalid-argument', 'Choose approve or reject.');
  const note = text(input.note, 'note', 1000, false); const ref = db.collection('hostPlacementChangeRequests').doc(id);
  await db.runTransaction(async (tx) => {
    const doc = await tx.get(ref);
    if (!doc.exists || !canTransitionPlacementChangeRequest(doc.get('status'), decision)) throw new HttpsError('failed-precondition', 'This change request is no longer awaiting review.');
    tx.update(ref, { status: decision, reviewedBy: admin.uid, reviewedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), reviewNote: note });
    tx.create(db.collection('auditLogs').doc(), { actorUid: admin.uid, actorType: 'user', action: `placementChangeRequest.${decision}`, targetType: 'hostPlacementChangeRequest', targetId: id, changedFields: ['status','reviewNote'], createdAt: FieldValue.serverTimestamp() });
    notifyUser(tx, String(doc.get('hostUid')), { type: 'placementChangeRequest', title: `Placement change request ${decision}`, message: note || `Your proposed listing changes were ${decision}.`, href: '/organization' });
  });
  return { ok: true };
});
const publishPlacementChangeRequest = onCall(async (request) => {
  const admin = await requireAdmin(request); const id = requireId(record(request.data).id, 'id'); const ref = db.collection('hostPlacementChangeRequests').doc(id);
  await db.runTransaction(async (tx) => {
    const req = await tx.get(ref);
    if (!req.exists || !canTransitionPlacementChangeRequest(req.get('status'), 'published')) throw new HttpsError('failed-precondition', 'Only an approved change request may be published.');
    const listingRef = db.collection('internships').doc(String(req.get('listingId'))); const listing = await tx.get(listingRef);
    if (!listing.exists || listing.get('status') !== 'published' || listing.get('organizationId') !== req.get('organizationId')) throw new HttpsError('failed-precondition', 'The live listing has changed or is no longer published.');
    const changes = record(req.get('changes')); const safe: Record<string, unknown> = {};
    for (const key of ['title','role','town','region','support','slots','description','requirements']) if (typeof changes[key] === 'string') safe[key] = changes[key];
    tx.update(listingRef, { ...safe, updatedAt: FieldValue.serverTimestamp(), updatedBy: admin.uid });
    tx.update(ref, { status: 'published', publishedBy: admin.uid, publishedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    tx.create(db.collection('auditLogs').doc(), { actorUid: admin.uid, actorType: 'user', action: 'placementChangeRequest.published', targetType: 'internship', targetId: listingRef.id, changedFields: Object.keys(safe), createdAt: FieldValue.serverTimestamp() });
    tx.create(db.collection('auditLogs').doc(), { actorUid: admin.uid, actorType: 'user', action: 'placementChangeRequest.published', targetType: 'hostPlacementChangeRequest', targetId: id, changedFields: ['status','publishedAt','publishedBy'], createdAt: FieldValue.serverTimestamp() });
    notifyUser(tx, String(req.get('hostUid')), { type: 'placementChangeRequest', title: 'Listing change request published', message: String(listing.get('title') ?? ''), href: '/organization' });
  });
  return { ok: true };
});
const reviewContentReport = onCall(async (request) => {
  const admin = await requireAdmin(request); const input = record(request.data); const id = requireId(input.id, 'id'); const status = text(input.status, 'status', 20, true);
  if (!['underReview','dismissed','actionTaken'].includes(status)) throw new HttpsError('invalid-argument', 'Choose a valid moderation outcome.');
  const note = text(input.note, 'note', 1000, false); const ref = db.collection('contentReports').doc(id);
  await db.runTransaction(async (tx) => {
    const report = await tx.get(ref); if (!report.exists) throw new HttpsError('not-found', 'Report not found.');
    if (!canTransitionContentReport(report.get('status'), status)) throw new HttpsError('failed-precondition', 'This report is no longer open for moderation.');
    const collectionByType: Record<string, string> = { internship: 'internships', event: 'events', resource: 'resources', faq: 'faqs' };
    const targetCollection = collectionByType[String(report.get('targetType') ?? '')]; const targetId = String(report.get('targetId') ?? '');
    if (status === 'actionTaken') {
      if (!targetCollection || !targetId) throw new HttpsError('failed-precondition', 'The reported content reference is invalid.');
      const targetRef = db.collection(targetCollection).doc(targetId); const target = await tx.get(targetRef);
      if (target.exists) tx.update(targetRef, { status: 'archived', archivedAt: FieldValue.serverTimestamp(), archivedBy: admin.uid, moderationReportId: id });
      tx.create(db.collection('auditLogs').doc(), { actorUid: admin.uid, actorType: 'user', action: 'content.moderationArchived', targetType: targetCollection, targetId, changedFields: ['status','archivedAt','archivedBy'], createdAt: FieldValue.serverTimestamp() });
    }
    tx.update(ref, { status, reviewNote: note, reviewedBy: admin.uid, reviewedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    tx.create(db.collection('auditLogs').doc(), { actorUid: admin.uid, actorType: 'user', action: `contentReport.${status}`, targetType: 'contentReport', targetId: id, changedFields: ['status','reviewNote'], createdAt: FieldValue.serverTimestamp() });
    const reporterUid = String(report.get('reporterUid') ?? '');
    if (reporterUid) notifyUser(tx, reporterUid, { type: 'contentReportStatus', title: `Your report is ${status.replace(/([A-Z])/g, ' $1').toLowerCase()}`, message: note || 'The platform team reviewed your report.', href: '/notifications' });
  });
  return { ok: true };
});

const resolveEnquiry = onCall(async (request) => {
  const auth = await requireAdmin(request);
  const input = record(request.data);
  const id = requireId(input.id);
  const status = text(input.status, 'status', 20, true);
  if (!['new', 'inProgress', 'resolved'].includes(status)) throw new HttpsError('invalid-argument', 'Choose new, in progress, or resolved.');
  const ref = db.collection('enquiries').doc(id);
  if (!(await ref.get()).exists) throw new HttpsError('not-found', 'The enquiry no longer exists.');
  await ref.update({ status, updatedAt: FieldValue.serverTimestamp(), updatedBy: auth.uid });
  await audit(auth.uid, `enquiry.${status}`, 'enquiry', id, ['status']);
  return { ok: true };
});

const submitEnquiry = onCall(async (request) => {
  const input = record(request.data);
  const kind = text(input.kind, 'kind', 24, true);
  if (!['contact', 'partnership'].includes(kind)) throw new HttpsError('invalid-argument', 'Choose a supported enquiry type.');
  const payload = kind === 'contact'
    ? { kind, name: text(input.name, 'name', 120, true), email: text(input.email, 'email', 254, true), topic: text(input.topic, 'topic', 60, true), message: text(input.message, 'message', 5000, true) }
    : { kind, institution: text(input.institution, 'institution', 180, true), town: text(input.town, 'town', 100, true), contactName: text(input.contactName, 'contactName', 120, true), email: text(input.email, 'email', 254, true), interest: text(input.interest, 'interest', 5000, true) };
  const ref = await db.collection('enquiries').add({ ...payload, status: 'new', createdAt: FieldValue.serverTimestamp(), ...(request.auth ? { submittedBy: request.auth.uid } : {}) });
  return { ok: true, id: ref.id };
});


const apiCallableHandlers: Record<string, CallableHandler<any>> = {
  getPublicInternshipListings,
  getPublicInternshipDetail,
  getPublicContent,
  getPublicSitePage,
  getAdminSitePages,
  saveSitePage,
  getPublicSiteSettings,
  getPublicInstitutions,
  getPublicInstitutionDetail,
  getPublicStudentDirectory,
  getPublicInsights,
  getMyAssessments,
  subscribeWeeklyPlacementEmail,
  saveEvent,
  removeEventSave,
  submitEnquiry,
  submitApplication,
  saveInternship,
  deleteInternship,
  savePublicContent,
  saveSiteSettings,
  deletePublicContent,
  setUserRole,
  setAdminAccess,
  setUserAffiliation,
  saveNetworkRecord,
  reviewRegistration,
  setAccountStatus,
  reviewApplication,
  withdrawApplication,
  submitPlacementRequest,
  getMyPlacementRequests,
  reviewPlacementRequest,
  publishPlacementRequest,
  assignPlacementSupervisor,
  setPlacementStatus,
  getMyDashboard,
  updateMyProfile,
  createProfileUpload,
  completeProfileUpload,
  createProfileDownload,
  getMyLogbookWorkspace,
  createLogbookAttachmentUpload,
  completeLogbookAttachmentUpload,
  getLogbookAttachmentDownload,
  getMyCoordinatorWorkspace,
  getMyCoordinatorVisits,
  getMyCoordinatorPlacementDetails,
  getMyCoordinatorSkillEndorsements,
  saveCoordinatorVisit,
  createLogbookEntry,
  saveLogbookDraft,
  submitLogbookEntry,
  getMySkills,
  saveMySkill,
  addStarterSkills,
  getMySkillWorkspace,
  getAdminSkillWorkspace,
  createSkillEndorsement,
  reviewLogbookEntry,
  getMyNotifications,
  markNotificationRead,
  resolveEnquiry,
  getAdminAccounts,
  submitContentReport,
  getMySupportConversations,
  getMyPublishedListings,
  createHostSupportConversation,
  getSupportConversation,
  replySupportConversation,
  createPlacementChangeRequest,
  getMyPlacementChangeRequests,
  reviewPlacementChangeRequest,
  publishPlacementChangeRequest,
  reviewContentReport,
};

const adminDashboardCollections = [
  'users', 'internships', 'applications', 'placements', 'logbookEntries', 'events', 'resources',
  'faqs', 'templates', 'enquiries', 'auditLogs', 'organizations', 'institutions', 'placementRequests', 'contentReports', 'supportConversations', 'hostPlacementChangeRequests',
] as const;

async function scanAdminCollectionCounts(name: (typeof adminDashboardCollections)[number]) {
  let cursor: DocumentSnapshot | undefined;
  let total = 0;
  const byStatus: Record<string, number> = {};
  const byRole: Record<string, number> = {};
  const byRoleStatus: Record<string, number> = {};
  let availableSlots = 0;
  for (let page = 0; page < 10000; page += 1) {
    let query = db.collection(name).limit(500);
    if (cursor) query = query.startAfter(cursor);
    const snapshot = await query.get();
    total += snapshot.size;
    for (const item of snapshot.docs) {
      const status = item.get('status');
      if (typeof status === 'string') byStatus[status] = (byStatus[status] ?? 0) + 1;
      const role = item.get('role');
      if (typeof role === 'string') { byRole[role] = (byRole[role] ?? 0) + 1; if (typeof status === 'string') { const key = `${role}:${status}`; byRoleStatus[key] = (byRoleStatus[key] ?? 0) + 1; } }
      if (name === 'internships' && status === 'published') { const slots = Number(item.get('slots') ?? 0); if (Number.isInteger(slots) && slots > 0) availableSlots += slots; }
    }
    if (snapshot.size < 500) return { total, byStatus, byRole, byRoleStatus, ...(name === 'internships' ? { availableSlots } : {}) };
    cursor = snapshot.docs[snapshot.docs.length - 1];
  }
  throw new HttpsError('resource-exhausted', `Exact totals for ${name} are not available right now. Try again later.`);
}

async function countPlacedStudents(): Promise<number> {
  let cursor: DocumentSnapshot | undefined;
  const studentUids = new Set<string>();
  for (let page = 0; page < 10000; page += 1) {
    let query = db.collection('placements').limit(500);
    if (cursor) query = query.startAfter(cursor);
    const snapshot = await query.get();
    for (const placement of snapshot.docs) {
      if (['active', 'completed'].includes(String(placement.get('status') ?? '')) && typeof placement.get('studentUid') === 'string') studentUids.add(String(placement.get('studentUid')));
    }
    if (snapshot.size < 500) return studentUids.size;
    cursor = snapshot.docs[snapshot.docs.length - 1];
  }
  throw new HttpsError('resource-exhausted', 'Placed-student totals are not available right now. Try again later.');
}
async function loadAdminDashboard(actor: VerifiedActor) {
  const [collectionResults, skillsResult, accountsResult, metricPairs, placedStudents, siteSettingsSnapshot] = await Promise.all([
    Promise.all(adminDashboardCollections.map(async (name) => {
      const snapshot = await db.collection(name).orderBy('createdAt', 'desc').limit(100).get();
      return [name, snapshot.docs.map((item) => ({ id: item.id, ...item.data() }))] as const;
    })),
    getAdminSkillWorkspace.run(createInternalRequest(actor, undefined)),
    getAdminAccounts.run(createInternalRequest(actor, undefined)),
    Promise.all(adminDashboardCollections.map(async (name) => [name, await scanAdminCollectionCounts(name)] as const)),
    countPlacedStudents(),
    db.collection('siteSettings').doc('public').get(),
  ]);
  const records = Object.fromEntries(collectionResults.map(([name, rows]) => [name, serializeForHttp(rows)]));
  const metrics = Object.fromEntries(metricPairs);
  const studentTotal = metrics.users?.byRole?.student ?? 0;
  if (metrics.users) Object.assign(metrics.users, { students: studentTotal, placedStudents, seekingStudents: Math.max(0, studentTotal - placedStudents) });
  return {
    data: { ...records, skills: serializeForHttp(skillsResult.records), metrics, siteSettings: siteSettingsSnapshot.exists ? serializeForHttp(siteSettingsSnapshot.data()) : null },
    accounts: serializeForHttp(accountsResult.accounts),
  };
}

const adminSearchCollections = new Set([
  'users', 'organizations', 'institutions', 'placementRequests', 'internships', 'applications',
  'placements', 'logbookEntries', 'enquiries', 'auditLogs', 'notifications',
]);
const adminSearchFields: Record<string, string[]> = {
  users: ['displayName', 'email', 'role', 'status', 'region', 'town'],
  organizations: ['name', 'town', 'region', 'status', 'contactEmail'],
  institutions: ['name', 'town', 'region', 'status', 'contactEmail'],
  placementRequests: ['organizationName', 'titleOrField', 'town', 'region', 'status'],
  internships: ['title', 'host', 'town', 'region', 'status'],
  applications: ['studentName', 'internshipTitle', 'status'],
  placements: ['studentName', 'internshipTitle', 'status'],
  logbookEntries: ['studentUid', 'topic', 'status'],
  enquiries: ['name', 'email', 'kind', 'status', 'town', 'region'],
  auditLogs: ['actorUid', 'action', 'targetType', 'targetId'],
  notifications: ['recipientUid', 'title', 'type'],
  contentReports: ['targetType', 'targetId', 'reason', 'status'],
  supportConversations: ['subject', 'hostUid', 'organizationId', 'status', 'lastMessage'],
  hostPlacementChangeRequests: ['listingId', 'organizationId', 'hostUid', 'status'],
};
function adminFilterText(input: Record<string, unknown>, key: string, maximum: number): string {
  const value = input[key];
  if (value === undefined || value === '') return '';
  if (typeof value !== 'string' || value.length > maximum || /[\u0000-\u001f]/.test(value)) throw new HttpsError('invalid-argument', `${key} is invalid.`);
  return value.trim();
}
async function queryAdminRecords(input: unknown) {
  const filters = record(input);
  const collection = adminFilterText(filters, 'collection', 40);
  if (!adminSearchCollections.has(collection)) throw new HttpsError('invalid-argument', 'This admin record type is not searchable.');
  const term = adminFilterText(filters, 'q', 120).toLocaleLowerCase();
  const status = adminFilterText(filters, 'status', 40);
  const region = adminFilterText(filters, 'region', 40);
  const from = adminFilterText(filters, 'from', 30);
  const to = adminFilterText(filters, 'to', 30);
  const cursor = adminFilterText(filters, 'cursor', 128);
  if (cursor && !/^[A-Za-z0-9_-]{1,128}$/.test(cursor)) throw new HttpsError('invalid-argument', 'The page cursor has an invalid format.');
  const pageSizeValue = Number(filters.pageSize ?? 25);
  if (!Number.isInteger(pageSizeValue) || pageSizeValue < 1 || pageSizeValue > 50) throw new HttpsError('invalid-argument', 'Page size must be from 1 to 50.');
  const date = (value: string, field: string) => {
    if (!value) return null;
    const result = new Date(value);
    if (Number.isNaN(result.getTime())) throw new HttpsError('invalid-argument', `${field} must be a valid date.`);
    return result;
  };
  const fromDate = date(from, 'from');
  const toDate = date(to, 'to');
  if (fromDate && toDate && fromDate > toDate) throw new HttpsError('invalid-argument', 'The start date must be before the end date.');
  let query = db.collection(collection).orderBy('createdAt', 'desc');
  if (cursor) {
    const cursorSnapshot = await db.collection(collection).doc(cursor).get();
    if (!cursorSnapshot.exists) throw new HttpsError('invalid-argument', 'The page cursor is no longer available; restart the search.');
    query = query.startAfter(cursorSnapshot);
  }
  const output: Record<string, unknown>[] = [];
  let lastScanned = '';
  let scanned = 0;
  const scanLimit = 500;
  while (output.length < pageSizeValue && scanned < scanLimit) {
    const batchSize = Math.min(100, scanLimit - scanned, Math.max(pageSizeValue, 25));
    let pageQuery = query.limit(batchSize);
    if (lastScanned) {
      const nextSnapshot = await db.collection(collection).doc(lastScanned).get();
      if (!nextSnapshot.exists) break;
      pageQuery = query.startAfter(nextSnapshot).limit(batchSize);
    }
    const snapshot = await pageQuery.get();
    if (!snapshot.size) break;
    scanned += snapshot.size;
    for (const document of snapshot.docs) {
      lastScanned = document.id;
      const data = document.data() ?? {};
      const searchable = [document.id, ...adminSearchFields[collection].map((field) => String(data[field] ?? ''))].join(' ').toLocaleLowerCase();
      const createdAt = data.createdAt instanceof Date ? data.createdAt : new Date(String(data.createdAt ?? ''));
      const matchesStatus = !status || String(data.status ?? '') === status;
      const matchesRegion = !region || String(data.region ?? '') === region;
      const matchesFrom = !fromDate || (!Number.isNaN(createdAt.getTime()) && createdAt >= fromDate);
      const matchesTo = !toDate || (!Number.isNaN(createdAt.getTime()) && createdAt <= toDate);
      if (matchesStatus && matchesRegion && matchesFrom && matchesTo && (!term || searchable.includes(term))) output.push({ id: document.id, ...data });
      if (output.length === pageSizeValue) break;
    }
    if (snapshot.size < batchSize) break;
  }
  const hasMore = output.length === pageSizeValue || scanned === scanLimit;
  const nextCursor = hasMore ? (output.length === pageSizeValue ? String(output.at(-1)?.id ?? lastScanned) : lastScanned) : null;
  return { records: serializeForHttp(output), nextCursor, scanned, bounded: scanned === scanLimit, pageSize: pageSizeValue, filters: { collection, q: term, status, region, from, to } };
}
const handleRequest = createAppApiHandler<VerifiedActor>({
  allowedOrigins,
  publicActions,
  initializationError,
  authenticate: (authorization) => verifySupabaseRequest(authorization ?? undefined),
  dispatch: async (action, payload, actor) => {
    if (action === 'whoAmI') {
      if (!actor) throw new HttpsError('unauthenticated', 'A valid Supabase session is required.');
      const profileSnapshot = await db.collection('users').doc(actor.profileUid).get();
      return { user: { id: actor.supabaseUid, email: actor.email }, profile: serializeForHttp({ uid: actor.profileUid, ...profileSnapshot.data() }) };
    }
    if (action === 'dashboard') {
      if (!actor || actor.role !== 'platformAdmin' || actor.status !== 'active') throw new HttpsError('permission-denied', 'An active platform administrator is required.');
      return loadAdminDashboard(actor);
    }
    if (action === 'adminQueryRecords') {
      if (!actor || actor.role !== 'platformAdmin' || actor.status !== 'active') throw new HttpsError('permission-denied', 'An active platform administrator is required.');
      return queryAdminRecords(payload);
    }
    const handler = apiCallableHandlers[action];
    if (!handler) throw new HttpsError('invalid-argument', 'This application API action is not available.');
    return handler.run(createInternalRequest(actor, payload));
  },
  logUnexpectedError: (cause) => console.error('Application API request failed.', describeUnexpectedError(cause)),
});

Deno.serve(handleRequest);
