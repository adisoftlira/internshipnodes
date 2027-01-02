import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { deleteObject, headObject, isMissingR2ObjectError, listMediaR2Objects, objectKey, readObjectBytes, signedDownloadUrl, signedUploadUrl, validateFileMetadata, type FileKind, type R2Config } from './r2.ts';
import { configuredMediaMaxBytes, configuredMediaVideoMaxBytes, inspectMedia, inspectMediaImage, MediaValidationError, validateMediaMetadata } from './media-validation.ts';
import { classifyMediaObject, cleanupUploadIntent, deleteMediaAssetLifecycle, isManagedMediaObjectKey, MEDIA_ORPHAN_GRACE_MS, MediaLifecycleStepError } from './media-lifecycle.ts';
import { getBrevoDiagnostics, sendBrevoEmail } from './brevo.ts';
import { renderNotificationEmail } from './email-renderer.ts';
import { renderCampaignTemplate } from './campaign-renderer.mjs';
import { normalizeProfileEditRequest, PROFILE_EDIT_FIELDS_BY_ROLE, PROFILE_FIELD_COLUMNS, PROFILE_FIELD_MAX_LENGTHS, PROFILE_PICTURE_ROLES, ProfileEditContractError, profileEditableFieldsForRole, profilePatchForRole } from '../_shared/profile-edit-contract.ts';

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Dict = Record<string, unknown>;
type Actor = { id: string; email: string; profile: Dict; client: SupabaseClient };
type Context = { requestId: string; actor: Actor | null; service: () => SupabaseClient; webhookSignature?: string | null };

const MAX_BODY_BYTES = 64 * 1024;
const MEDIA_UPLOAD_URL_TTL_SECONDS = 120;
const RATE_WINDOW_MS = 60_000;
const RATE_LIMITS = { anonymous: 60, authenticated: 120 };
const rateBuckets = new Map<string, { startedAt: number; count: number }>();
let publicInsightsCache: { expiresAt: number; data: unknown } | null = null;
let publicInsightsInFlight: Promise<unknown> | null = null;
const DEFAULT_ORIGINS = new Set([
  'https://aditernship.web.app', 'https://aditernship.firebaseapp.com',
  'http://localhost:5173', 'http://127.0.0.1:5173',
]);
const REGIONS = new Set(['Central', 'Eastern', 'Northern', 'Western']);
const ACCOUNT_ROLES = new Set(['student', 'hostSupervisor', 'universityCoordinator', 'institutionAdmin', 'platformAdmin']);
const EMAIL_AUTOMATION_EVENTS = [
  ...['email_test', 'application_submitted', 'application_received', 'institution_application_received', 'application_applied', 'application_underreview', 'application_shortlisted', 'application_accepted', 'application_rejected', 'application_withdrawn', 'placement_assigned', 'logbook_submitted', 'logbook_signed', 'logbook_returned', 'assessment_submitted', 'assessment_finalised', 'placement_request_pending', 'placement_request_review_required', 'placement_request_underreview', 'placement_request_changesrequested', 'placement_request_rejected', 'placement_request_approved', 'placement_request_published', 'supervision_update', 'verification_approved', 'verification_rejected', 'logbook_daily_records_approved', 'logbook_daily_records_returned', 'logbook_weekly_reports_approved', 'logbook_weekly_reports_returned'].map((eventKey) => ({ eventKey, categoryKey: 'account_transactional', source: 'InternshipNode events', requiredVariables: ['title', 'message'] })),
  { eventKey: 'auth_email_confirmation', categoryKey: 'account_security', source: 'Supabase Auth', requiredVariables: ['confirmation_url'], external: true },
  { eventKey: 'auth_password_reset', categoryKey: 'account_security', source: 'Supabase Auth', requiredVariables: ['recovery_url'], external: true },
  { eventKey: 'auth_email_change', categoryKey: 'account_security', source: 'Supabase Auth', requiredVariables: ['confirmation_url'], external: true },
];
const CONTENT_TABLES: Record<string, { table: string; fields: string[] }> = {
  events: { table: 'events', fields: ['id', 'title', 'start_at', 'venue', 'category', 'description', 'status'] },
  resources: { table: 'resources', fields: ['id', 'title', 'body', 'category', 'status'] },
  faqs: { table: 'faqs', fields: ['id', 'question', 'answer', 'status'] },
  templates: { table: 'templates', fields: ['id', 'title', 'body', 'category', 'status'] },
  news: { table: 'news', fields: ['id', 'title', 'body', 'category', 'status'] },
  testimonials: { table: 'testimonials', fields: ['id', 'quote', 'author', 'organization', 'status'] },
};
const ADMIN_COLLECTIONS: Record<string, { table: string; search?: string[]; status?: string; region?: string; sort?: string[] }> = {
  users: { table: 'profiles', search: ['display_name', 'email', 'town'], status: 'status', region: 'region', sort: ['created_at', 'display_name', 'status', 'role'] },
  organizations: { table: 'organizations', search: ['name', 'town', 'contact_email'], status: 'status', region: 'region', sort: ['created_at', 'name', 'status'] },
  institutions: { table: 'institutions', search: ['name', 'town', 'contact_email'], status: 'status', region: 'region', sort: ['created_at', 'name', 'status'] },
  placementRequests: { table: 'placement_requests', search: ['title_or_field', 'town', 'supervisor_name'], status: 'status', region: 'region', sort: ['created_at', 'title_or_field', 'status'] },
  internships: { table: 'internship_listings', search: ['title', 'role', 'town', 'district'], status: 'status', region: 'region', sort: ['created_at', 'title', 'application_deadline', 'status'] },
  applications: { table: 'applications', status: 'status', sort: ['created_at', 'submitted_at', 'status'] },
  placements: { table: 'placements', status: 'status', sort: ['created_at', 'start_date', 'status'] },
  logbookEntries: { table: 'logbook_entries', search: ['topic', 'tasks'], status: 'status', sort: ['created_at', 'submitted_at', 'status'] },
  enquiries: { table: 'enquiries', search: ['name', 'email', 'subject'], status: 'status', sort: ['created_at', 'name', 'status'] },
  auditLogs: { table: 'audit_logs', search: ['action', 'target_type'], sort: ['created_at', 'action'] },
  contentReports: { table: 'content_reports', search: ['reason'], status: 'status', sort: ['created_at', 'status'] },
  supportConversations: { table: 'support_conversations', search: ['subject'], status: 'status', sort: ['created_at', 'status'] },
  hostPlacementChangeRequests: { table: 'placement_change_requests', status: 'status', sort: ['created_at', 'status'] },
};
const SITE_KEYS = new Set(['home', 'about', 'contact', 'terms', 'privacy', 'cv', 'report']);
const SITE_FIELDS = new Set(['eyebrow', 'title', 'description', 'body', 'announcement', 'checklist', 'chapters', 'chapterGuidance', 'status']);
const PUBLIC_IMAGE_SLOTS = [
  { key: 'home.hero', label: 'Homepage hero banner (legacy layout)', description: 'Large opening visual used by the previous homepage layout.', dimensions: '1600 × 1000 px', aspectRatio: '8:5' },
  { key: 'home.hero.redesign', label: 'Homepage hero banner', description: 'Photographic opening visual used by the current homepage layout.', dimensions: '1600 × 1000 px', aspectRatio: '8:5' },
  { key: 'home.student-opportunities', label: 'Student opportunities section', description: 'Image shown with the student opportunities doorway.', dimensions: '1200 × 900 px', aspectRatio: '4:3' },
  { key: 'home.institution-partnerships', label: 'Institution partnerships section', description: 'Wide visual for verified institution partnerships.', dimensions: '1600 × 700 px', aspectRatio: '16:7' },
  { key: 'home.employer-partnerships', label: 'Employer partnerships section', description: 'Image shown with the host-organisation partnership doorway.', dimensions: '1200 × 900 px', aspectRatio: '4:3' },
  { key: 'home.internship-experience', label: 'Internship experience story', description: 'Photo accompanying the homepage story about workplace learning and the digital logbook.', dimensions: '1600 × 900 px', aspectRatio: '16:9' },
  { key: 'home.partner-network', label: 'Partner network gallery', description: 'Images shown beside the verified partner institution network.', dimensions: '1600 × 700 px', aspectRatio: '16:7' },
];
const LISTING_CHANGE_FIELDS: Record<string, string> = {
  title: 'title', role: 'role', discipline: 'discipline', town: 'town', district: 'district', region: 'region',
  slotsTotal: 'slots_total', slotsAvailable: 'slots_available', slots: 'slots_available', support: 'support', stipend: 'stipend',
  durationWeeks: 'duration_weeks', applicationDeadline: 'application_deadline', expectedStartDate: 'expected_start_date',
  expectedEndDate: 'expected_end_date', description: 'description', requirements: 'requirements',
  applicationInstructions: 'application_instructions', featured: 'featured', supervisorName: 'supervisor_name',
  coordinatorVisitWeek: 'coordinator_visit_week', coordinatorVisitPurpose: 'coordinator_visit_purpose',
};

class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}
const fail = (status: number, code: string, message: string): never => { throw new ApiError(status, code, message); };
const object = (value: unknown, label = 'Request body'): Dict => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'INVALID_INPUT', `${label} must be a JSON object.`);
  return value as Dict;
};
const text = (value: unknown, name: string, max = 2000, required = true): string => {
  if (value === undefined || value === null || value === '') {
    if (required) fail(400, 'INVALID_INPUT', `${name} is required.`);
    return '';
  }
  if (typeof value !== 'string') return fail(400, 'INVALID_INPUT', `${name} must be text.`);
  const result = value.trim();
  if (required && !result) fail(400, 'INVALID_INPUT', `${name} is required.`);
  if (result.length > max) fail(400, 'INVALID_INPUT', `${name} is too long.`);
  return result;
};
const uuid = (value: unknown, name: string): string => {
  const result = text(value, name, 36);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(result)) fail(400, 'INVALID_INPUT', `${name} is invalid.`);
  return result;
};
const integer = (value: unknown, name: string, min: number, max: number): number => {
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(number) || number < min || number > max) fail(400, 'INVALID_INPUT', `${name} must be a whole number between ${min} and ${max}.`);
  return number;
};
const decimal = (value: unknown, name: string, min: number, max: number): number => {
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(number) || number < min || number > max) fail(400, 'INVALID_INPUT', `${name} must be between ${min} and ${max}.`);
  return Math.round(number * 100) / 100;
};
const timeValue = (value: unknown, name: string, required = false): string | null => {
  if (value === '' || value === null || value === undefined) {
    if (required) fail(400, 'INVALID_INPUT', `${name} is required.`);
    return null;
  }
  const result = text(value, name, 5);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(result)) fail(400, 'INVALID_INPUT', `${name} must use HH:MM format.`);
  return result;
};
const LEGAL_BLOCK_TYPES = ['DOCUMENT_TITLE', 'SECTION_HEADING', 'SUBHEADING', 'BODY_TEXT', 'BULLET_LIST', 'NUMBERED_LIST', 'IMPORTANT_NOTICE', 'FOOTER_TEXT', 'HYPERLINK'] as const;
function legalBlocks(value: unknown): Dict[] {
  if (!Array.isArray(value) || value.length > 200) fail(400, 'INVALID_INPUT', 'Blocks must be a list of no more than 200 items.');
  return value.map((item, index) => {
    const row = object(item, `Block ${index + 1}`);
    const type = enumValue(row.type, `Block ${index + 1} type`, [...LEGAL_BLOCK_TYPES]);
    const content = text(row.content, `Block ${index + 1} content`, 20000);
    const result: Dict = { id: typeof row.id === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(row.id) ? row.id : crypto.randomUUID(), type, content };
    if (type === 'HYPERLINK') { const href = text(row.href, `Block ${index + 1} link`, 1000); if (!/^https:\/\//i.test(href)) fail(400, 'INVALID_INPUT', 'Hyperlink destinations must use HTTPS.'); result.href = href; }
    return result;
  });
}
const enumValue = (value: unknown, name: string, values: string[]): string => {
  const result = text(value, name, 80);
  if (!values.includes(result)) fail(400, 'INVALID_INPUT', `${name} is not supported.`);
  return result;
};
function publicImageSlotKey(value: unknown): string {
  const key = text(value, 'Image slot', 120);
  if (PUBLIC_IMAGE_SLOTS.some((slot) => slot.key === key)) return key;
  const match = /^(placement|institution|organization|template):([0-9a-f-]{36})$/i.exec(key);
  if (!match) fail(400, 'INVALID_INPUT', 'The public image slot is not supported.');
  return `${match[1].toLowerCase()}:${uuid(match[2], 'Public content ID').toLowerCase()}`;
}
const email = (value: unknown, name = 'Email'): string => {
  const result = text(value, name, 320).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result)) fail(400, 'INVALID_INPUT', `${name} is invalid.`);
  return result;
};
function maskEmailAddress(address: string): string {
  const [local, domain] = address.split('@');
  if (!local || !domain) return '***';
  const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visible}${'*'.repeat(Math.max(1, Math.min(8, local.length - visible.length)))}@${domain}`;
}
function oneOffIdempotencyKey(value: unknown): string {
  const key = text(value, 'Idempotency key', 160);
  if (!/^[A-Za-z0-9._:-]{8,160}$/.test(key)) fail(400, 'INVALID_INPUT', 'Idempotency key is invalid.');
  return key;
}
function oneOffMessage(value: unknown): string {
  const result = text(value, 'Message', 100000);
  if ([...result].some((character) => character.charCodeAt(0) < 32 && !['\n', '\r', '\t'].includes(character))) fail(400, 'INVALID_INPUT', 'Message contains unsupported control characters.');
  return result;
}
function emailRoleList(value: unknown, name: string, allowEmpty = true): string[] {
  if (value === undefined && allowEmpty) return [];
  if (!Array.isArray(value) || value.length > ACCOUNT_ROLES.size || (!allowEmpty && value.length === 0)) fail(400, 'INVALID_INPUT', `${name} must be a list of supported account roles.`);
  const roles = [...new Set(value.map((role) => text(role, name, 32)))];
  if (roles.some((role) => !ACCOUNT_ROLES.has(role))) fail(400, 'INVALID_INPUT', `${name} contains an unsupported account role.`);
  return roles;
}
function emailMetadata(value: unknown, name: string): Dict {
  const result = object(value ?? {}, name);
  const inspect = (item: unknown): void => {
    if (Array.isArray(item)) { for (const nested of item) inspect(nested); return; }
    if (!item || typeof item !== 'object') return;
    for (const [key, nested] of Object.entries(item as Dict)) {
      if (/(?:secret|api.?key|token|password|credential|authorization)/i.test(key)) fail(400, 'INVALID_INPUT', `${name} must not contain credentials or secrets.`);
      inspect(nested);
    }
  };
  inspect(result);
  if (JSON.stringify(result).length > 8000) fail(400, 'INVALID_INPUT', `${name} is too large.`);
  return result;
}
async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
async function hmacHex(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value));
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
function randomToken(bytes = 32): string {
  const values = new Uint8Array(bytes); crypto.getRandomValues(values);
  return btoa(String.fromCharCode(...values)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
async function deterministicUnsubscribeToken(address: string): Promise<string> {
  return hmacHex(env('NEWSLETTER_UNSUBSCRIBE_SECRET', false) || env('SUPABASE_SERVICE_ROLE_KEY'), address.toLowerCase());
}
function publicAppUrl(): string { return (env('PUBLIC_APP_URL', false) || 'https://aditernship.web.app').replace(/\/$/, ''); }
const parseDate = (value: unknown, name: string, optional = true): string | null => {
  if (value === '' || value === null || value === undefined) {
    if (!optional) fail(400, 'INVALID_INPUT', `${name} is required.`);
    return null;
  }
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) return fail(400, 'INVALID_INPUT', `${name} must be a valid date.`);
  return value;
};
const parseCalendarDate = (value: unknown, name: string, optional = true, timestamp = false): string | null => {
  if (value === '' || value === null || value === undefined) {
    if (optional) return null;
    return fail(400, 'INVALID_INPUT', `${name} is required.`);
  }
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return fail(400, 'INVALID_INPUT', `${name} must use YYYY-MM-DD format.`);
  const instant = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(instant.getTime()) || instant.toISOString().slice(0, 10) !== value) return fail(400, 'INVALID_INPUT', `${name} must be a valid calendar date.`);
  return timestamp ? `${value}T00:00:00.000Z` : value;
};
const ok = (data: unknown, status = 200) => new Response(JSON.stringify({ data }), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });
function safeErrorType(cause: unknown): 'error' | 'non-error' {
  return cause instanceof Error ? 'error' : 'non-error';
}
const failResponse = (error: unknown, requestId: string) => {
  if (error instanceof ApiError) return new Response(JSON.stringify({ error: error.message, code: error.code, requestId }), { status: error.status, headers: { 'content-type': 'application/json; charset=utf-8' } });
  const db = error as { code?: string; message?: string };
  if (db?.code === '23505') return new Response(JSON.stringify({ error: 'This record already exists.', code: 'CONFLICT', requestId }), { status: 409, headers: { 'content-type': 'application/json; charset=utf-8' } });
  if (db?.code === '42501') return new Response(JSON.stringify({ error: 'Your account is not authorized for this operation.', code: 'FORBIDDEN', requestId }), { status: 403, headers: { 'content-type': 'application/json; charset=utf-8' } });
  if (db?.code === 'P0002') return new Response(JSON.stringify({ error: 'The requested record is unavailable or no longer in a valid state.', code: 'NOT_FOUND', requestId }), { status: 404, headers: { 'content-type': 'application/json; charset=utf-8' } });
  if (db?.code === '23503' || db?.code === '23514' || db?.code === '23502' || db?.code === '22P02' || db?.code === '22023') return new Response(JSON.stringify({ error: 'The submitted values do not match an available record or valid state.', code: 'INVALID_INPUT', requestId }), { status: 400, headers: { 'content-type': 'application/json; charset=utf-8' } });
  console.error(JSON.stringify({ requestId, event: 'app_api_error', code: db?.code ?? 'UNEXPECTED' }));
  return new Response(JSON.stringify({ error: 'The request could not be completed. Please try again.', code: 'INTERNAL_ERROR', requestId }), { status: 500, headers: { 'content-type': 'application/json; charset=utf-8' } });
};

function env(name: string, required = true): string {
  const value = Deno.env.get(name)?.trim();
  if (!value && required) fail(503, 'SERVICE_NOT_CONFIGURED', 'Application services are not configured.');
  return value ?? '';
}
function r2Config(): R2Config {
  const config = {
    accountId: env('R2_ACCOUNT_ID'),
    accessKeyId: env('R2_ACCESS_KEY_ID'),
    secretAccessKey: env('R2_SECRET_ACCESS_KEY'),
    bucketName: env('R2_BUCKET_NAME'),
    endpoint: env('R2_ENDPOINT'),
  };
  try {
    const endpoint = new URL(config.endpoint);
    if (!/^[a-f0-9]{32}$/i.test(config.accountId) || endpoint.protocol !== 'https:' || endpoint.hostname !== `${config.accountId.toLowerCase()}.r2.cloudflarestorage.com` || endpoint.port || endpoint.pathname !== '/' || endpoint.search || endpoint.hash || endpoint.username || endpoint.password) fail(503, 'SERVICE_NOT_CONFIGURED', 'Private file storage is not configured.');
  }
  catch { fail(503, 'SERVICE_NOT_CONFIGURED', 'Private file storage is not configured.'); }
  return config;
}
function mediaImageMaxBytes(): number {
  try { return configuredMediaMaxBytes(Deno.env.get('MEDIA_IMAGE_MAX_BYTES')); }
  catch { return fail(503, 'SERVICE_NOT_CONFIGURED', 'The configured image upload limit is invalid.'); }
}
function fileKind(value: unknown, allowed: FileKind[]): FileKind { return enumValue(value, 'File kind', allowed) as FileKind; }
function profileFileKind(value: unknown): 'cv' | 'verificationDocument' | 'profilePicture' | 'cvEvidence' {
  return enumValue(value, 'File kind', ['cv', 'verificationDocument', 'profilePicture', 'cvEvidence']) as 'cv' | 'verificationDocument' | 'profilePicture' | 'cvEvidence';
}
function directoryVisibility(value: unknown): Dict {
  const input = object(value, 'Directory field visibility');
  const allowed = new Set(['displayName', 'biography', 'institution', 'course', 'education', 'skillsAndInterests', 'experience', 'interests', 'links', 'location', 'profilePicture']);
  const result: Dict = {};
  for (const [key, visible] of Object.entries(input)) {
    if (!allowed.has(key) || typeof visible !== 'boolean') fail(400, 'INVALID_INPUT', 'Directory field visibility contains an unsupported value.');
    result[key] = visible;
  }
  return result;
}
function fileValidation(kind: FileKind, fileName: unknown, contentType: unknown, size: unknown): { fileName: string; contentType: string; size: number; extension: string } {
  try { return validateFileMetadata(kind, fileName, contentType, size); }
  catch (error) { return fail(400, 'INVALID_FILE', error instanceof Error ? error.message : 'The file is not valid.'); }
}
function mediaFileValidation(fileName: unknown, contentType: unknown, size: unknown) {
  try { return validateMediaMetadata(fileName, contentType, size, mediaImageMaxBytes(), configuredMediaVideoMaxBytes(Deno.env.get('MEDIA_VIDEO_MAX_BYTES'))); }
  catch (error) { return fail(400, 'INVALID_FILE', error instanceof Error ? error.message : 'The image is not valid.'); }
}
function assertR2Key(key: unknown, prefix: string, expectedExtension?: string): string {
  const result = text(key, 'Object key', 500);
  if (!result.startsWith(`${prefix}/`) || result.includes('..') || result.includes('\\')) fail(400, 'INVALID_INPUT', 'The object key is invalid.');
  if (expectedExtension && !result.toLowerCase().endsWith(expectedExtension)) fail(400, 'INVALID_INPUT', 'The object key extension does not match the file type.');
  return result;
}
async function verifyUploadedObject(config: R2Config, key: string, expected: { contentType: string; size: number }, inspectImage = false): Promise<{ widthPx: number | null; heightPx: number | null; durationSeconds: number | null }> {
  try {
    const object = await headObject(config, key);
    if (Number(object.ContentLength ?? 0) !== expected.size || String(object.ContentType ?? '').toLowerCase() !== expected.contentType.toLowerCase()) fail(400, 'INVALID_FILE', 'The uploaded file metadata does not match the requested file.');
  } catch (error) {
    if (error instanceof ApiError) throw error;
    fail(400, 'UPLOAD_NOT_FOUND', 'The uploaded file could not be verified. Upload it again.');
  }
  if (!inspectImage) return { widthPx: null, heightPx: null, durationSeconds: null };
  let bytes: Uint8Array;
  try { bytes = await readObjectBytes(config, key, expected.size); }
  catch { return fail(400, 'INVALID_FILE', 'The uploaded image bytes could not be verified. Upload a valid image again.'); }
  try { return expected.contentType.startsWith('image/') ? { ...inspectMediaImage(bytes, expected.contentType), durationSeconds: null } : inspectMedia(bytes, expected.contentType); }
  catch (error) { return fail(400, 'INVALID_FILE', error instanceof MediaValidationError ? error.message : 'The file contents are not a supported media file.'); }
}
async function mediaAssetAssignmentSlots(db: SupabaseClient, assetId: string): Promise<string[]> {
  const [assignments, members] = await Promise.all([
    db.from('website_image_assignments').select('slot_key').eq('media_asset_id', assetId).order('slot_key'),
    db.from('media_collection_assets').select('collection_id').eq('media_asset_id', assetId).order('collection_id'),
  ]);
  if (assignments.error) throw assignments.error;
  if (members.error && members.error.code !== '42P01') throw members.error;
  const assignmentSlots = (assignments.data ?? []).map((row) => String((row as Dict).slot_key));
  const collectionIds = (members.data ?? []).map((row) => `collection:${String((row as Dict).collection_id)}`);
  return [...assignmentSlots, ...collectionIds].sort();
}
function failReferencedMediaAsset(slots: string[]): never {
  const visible = slots.slice(0, 12);
  const remaining = slots.length - visible.length;
  const list = `${visible.join(', ')}${remaining > 0 ? `, and ${remaining} more` : ''}`;
  return fail(409, 'ASSET_REFERENCED', `This image is still assigned to ${list}. Replace the image or remove each assignment before deleting it.`);
}
async function verifiedHostAccess(ctx: Context, targetStudentId: string, placementId?: string): Promise<void> {
  const actor = ctx.actor!;
  activeRole(actor, 'hostSupervisor');
  if (!actor.profile.organization_id) fail(403, 'AFFILIATION_REQUIRED', 'Your account is not linked to a host organisation.');
  const org = await ctx.service().from('organizations').select('status').eq('id', actor.profile.organization_id).maybeSingle();
  if (org.error) throw org.error;
  if (org.data?.status !== 'verified') fail(403, 'AFFILIATION_REQUIRED', 'Host access requires a verified organisation.');
  let query = ctx.service().from('placements').select('id').eq('student_id', targetStudentId).eq('supervisor_id', actor.id).eq('organization_id', actor.profile.organization_id).in('status', ['active', 'completed']).limit(1);
  if (placementId) query = query.eq('id', placementId);
  const { data, error } = await query.maybeSingle();
  if (error) throw error;
  if (!data) fail(403, 'FORBIDDEN', 'This file is outside your assigned placements.');
}
async function profileFileTarget(ctx: Context, uid: string, kind: 'cv' | 'verificationDocument'): Promise<Dict> {
  const actor = ctx.actor!;
  if (uid === actor.id) {
    if (kind === 'cv' || kind === 'profilePicture') activeRole(actor, 'student');
    else activeRole(actor, 'hostSupervisor', 'universityCoordinator');
    return getProfile(ctx.service(), uid);
  }
  if (actor.profile.role === 'platformAdmin') { admin(actor); return getProfile(ctx.service(), uid); }
  if (kind === 'cv') await verifiedHostAccess(ctx, uid);
  else fail(403, 'FORBIDDEN', 'This private document is not available to your account.');
  return getProfile(ctx.service(), uid);
}
async function cvEvidenceFileTarget(ctx: Context, uid: string): Promise<Dict> {
  if (uid !== ctx.actor!.id) { if (ctx.actor!.profile.role !== 'platformAdmin') fail(403, 'FORBIDDEN', 'This private evidence is not available to your account.'); admin(ctx.actor!); }
  activeRole(ctx.actor!, 'student');
  return getProfile(ctx.service(), uid);
}
async function profilePictureFileTarget(ctx: Context, uid: string): Promise<Dict> {
  if (uid !== ctx.actor!.id) { if (ctx.actor!.profile.role !== 'platformAdmin') fail(403, 'FORBIDDEN', 'This profile picture is not available to your account.'); admin(ctx.actor!); }
  activeRole(ctx.actor!, ...PROFILE_PICTURE_ROLES);
  return getProfile(ctx.service(), uid);
}

function client(url: string, key: string, token?: string): SupabaseClient {
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: token ? { Authorization: `Bearer ${token}` } : {} },
  });
}
function camel(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(camel);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value as Dict).map(([key, item]) => [key.replace(/_([a-z])/g, (_match, letter: string) => letter.toUpperCase()), camel(item)]));
}
function asDict(value: unknown): Dict { return value && typeof value === 'object' && !Array.isArray(value) ? value as Dict : {}; }
async function fetchAllPages(makeQuery: (start: number, end: number) => any, pageSize = 500): Promise<Dict[]> {
  const records: Dict[] = [];
  for (let start = 0; ; start += pageSize) {
    const { data, error } = await makeQuery(start, start + pageSize - 1);
    if (error) throw error;
    const page = (data ?? []) as Dict[];
    records.push(...page);
    if (page.length < pageSize) return records;
  }
}
function chunks<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let start = 0; start < items.length; start += size) result.push(items.slice(start, start + size));
  return result;
}
function isMainAdmin(actor: Actor): boolean { return actor.profile.protected_admin === true; }
function activeRole(actor: Actor, ...roles: string[]): void {
  if (actor.profile.status !== 'active' || (roles.length && !roles.includes(String(actor.profile.role)))) fail(403, 'FORBIDDEN', 'Your account is not authorized for this operation.');
}
function admin(actor: Actor): void { activeRole(actor, 'platformAdmin'); }
function mainAdmin(actor: Actor): void { admin(actor); if (!isMainAdmin(actor)) fail(403, 'MAIN_ADMIN_REQUIRED', 'This operation requires a Main Administrator.'); }
function listingDto(row: Dict): Dict {
  const data = asDict(camel(row));
  return { ...data, host: data.organizationName ?? data.host ?? '', slots: data.slotsAvailable ?? data.slots ?? 0, institution: data.institutionName ?? '' };
}
function profileDto(row: Dict): Dict {
  const p = asDict(camel(row));
  return {
    uid: p.id, supabaseUid: p.id, displayName: p.displayName, email: p.email, phone: p.phone, town: p.town, region: p.region,
    position: p.position, contactEmail: p.contactEmail, organizationId: p.organizationId, institutionId: p.institutionId,
    organizationName: p.organizationName ?? p.organizationType ?? '', organizationType: p.organizationType,
    organizationAddress: p.organizationAddress, organizationDescription: p.organizationDescription, organizationWebsite: p.organizationWebsite,
    organizationOfficialPhone: p.organizationOfficialPhone, organizationRegistrationNumber: p.organizationRegistrationNumber,
    internsPerCycle: p.internsPerCycle, namedSupervisorsAvailable: p.namedSupervisorsAvailable, placementAreas: p.placementAreas,
    institutionName: p.institutionName ?? p.institutionType ?? '', institutionType: p.institutionType, institutionAddress: p.institutionAddress,
    department: p.department, institutionWebsite: p.institutionWebsite, officialInstitutionalEmail: p.officialInstitutionalEmail,
    accreditationDetails: p.accreditationDetails, facultiesParticipating: p.facultiesParticipating,
    studentsExpectedOnPlacement: p.studentsExpectedOnPlacement, course: p.course, studyYear: p.studyYear, graduationYear: p.graduationYear,
    skillsAndInterests: p.skillsAndInterests, preferredInternshipField: p.preferredInternshipField,
    preferredInternshipLocation: p.preferredInternshipLocation, biography: p.biography, education: p.education, experience: p.experience,
    linkedinUrl: p.linkedinUrl, portfolioUrl: p.portfolioUrl, githubUrl: p.githubUrl, directoryVisible: Boolean(p.directoryVisible),
    directoryVisibility: p.directoryVisibility ?? {}, role: p.role, status: p.status,
    protectedAdmin: p.protectedAdmin, createdAt: p.createdAt ?? null, profileRevision: p.profileRevision,
    termsAccepted: Boolean(p.termsAcceptedAt), privacyAccepted: Boolean(p.privacyAcceptedAt),
  };
}
function paged(rows: Dict[], offset: number, pageSize: number): { records: unknown[]; nextCursor: string | null; pageSize: number } {
  const next = rows.length === pageSize ? String(offset + pageSize) : null;
  return { records: rows.map(camel), nextCursor: next, pageSize };
}
function offsetFrom(cursor: unknown): number {
  if (cursor === undefined || cursor === null || cursor === '') return 0;
  if (typeof cursor !== 'string' || !/^\d{1,8}$/.test(cursor)) fail(400, 'INVALID_INPUT', 'Pagination cursor is invalid.');
  const offset = Number(cursor);
  if (offset > 100000) fail(400, 'INVALID_INPUT', 'Pagination cursor is outside the supported range.');
  return offset;
}
function auditData(action: string, targetType: string, targetId: string | null, before: unknown, after: unknown): Dict {
  return { action, target_type: targetType, target_id: targetId, before_data: before ?? null, after_data: after ?? null };
}
async function audit(ctx: Context, action: string, targetType: string, targetId: string | null, before: unknown, after: unknown): Promise<void> {
  if (!ctx.actor) return;
  const { error } = await ctx.service().from('audit_logs').insert({ ...auditData(action, targetType, targetId, before, after), actor_id: ctx.actor.id, institution_id: ctx.actor.profile.institution_id ?? null, request_id: ctx.requestId });
  if (error) throw error;
}
async function notify(ctx: Context, recipientId: string, type: string, title: string, message: string, href?: string, dedupeKey?: string): Promise<void> {
  const db = ctx.service();
  const { data: preference } = await db.from('notification_preferences').select('in_app_enabled,event_preferences').eq('profile_id', recipientId).maybeSingle();
  const eventPreferences = asDict(preference?.event_preferences);
  let notification: Dict | null = null;
  if (dedupeKey) {
    const existing = await db.from('notifications').select('id').eq('recipient_id', recipientId).eq('dedupe_key', dedupeKey).maybeSingle();
    if (existing.error) throw existing.error;
    notification = existing.data as Dict | null;
  }
  if (!notification) {
    const inserted = await db.from('notifications').insert({ recipient_id: recipientId, type, title, message, href: href ?? null, dedupe_key: dedupeKey ?? null }).select('id').single();
    if (inserted.error) throw inserted.error;
    notification = inserted.data as Dict;
  }
  // Email is a mandatory transactional channel here. The optional in-app preference
  // only controls the in-app row and must never suppress account email.
  const emailDelivery = await db.from('notification_deliveries').upsert({ notification_id: notification.id, recipient_id: recipientId, channel: 'email', status: 'queued', attempt_count: 0, email_category_key: 'account_transactional', email_template_key: type }, { onConflict: 'notification_id,channel', ignoreDuplicates: true });
  if (emailDelivery.error) throw emailDelivery.error;
  // The ledger remains the durable source of truth and the existing worker still
  // performs all claiming, suppression, retry, and provider-state transitions.
  // Kick one bounded batch here so ordinary event notifications do not remain
  // queued indefinitely when no external scheduler is configured. Provider or
  // configuration failures are recorded by the worker and do not roll back the
  // originating business action.
  try {
    await processEmailDeliveryBatch(ctx, 1);
  } catch (error) {
    console.error(JSON.stringify({ event: 'email_delivery_worker_error', requestId: ctx.requestId, code: error instanceof Error ? error.name : 'UNKNOWN' }));
  }
  if (preference?.in_app_enabled === false || eventPreferences[type] === false) return;
  const delivery = await db.from('notification_deliveries').upsert({ notification_id: notification.id, recipient_id: recipientId, channel: 'in_app', status: 'delivered', attempt_count: 1, delivered_at: new Date().toISOString() }, { onConflict: 'notification_id,channel' });
  if (delivery.error) throw delivery.error;
}
function safeRetryAt(attemptCount: number, retryAfterSeconds: number | null): string | null {
  const seconds = retryAfterSeconds ?? Math.min(3600, 60 * (2 ** Math.max(0, attemptCount - 1)));
  return new Date(Date.now() + seconds * 1000).toISOString();
}
async function runAdminSelfEmailVerification(ctx: Context): Promise<Dict> {
  const actor = ctx.actor;
  if (!actor) fail(401, 'UNAUTHENTICATED', 'A valid sign-in is required.');
  const authResult = await ctx.service().auth.admin.getUserById(actor.id);
  const verifiedAddress = String(authResult.data.user?.email ?? '').trim().toLowerCase();
  if (authResult.error || !authResult.data.user?.email_confirmed_at || !verifiedAddress || verifiedAddress !== actor.email.toLowerCase() || verifiedAddress !== String(actor.profile.email ?? '').trim().toLowerCase()) {
    fail(409, 'EMAIL_UNVERIFIED', 'The administrator profile must match its own verified sign-in email before a delivery test.');
  }
  const suppression = await ctx.service().from('email_suppressions').select('id').eq('email', verifiedAddress).eq('active', true).limit(1).maybeSingle();
  if (suppression.error) throw suppression.error;
  if (suppression.data) fail(409, 'SUPPRESSED', 'The verified administrator address is suppressed; no test message was sent.');
  const template = await ctx.service().from('email_templates').select('id').eq('template_key', 'email_test').eq('category_key', 'account_transactional').eq('locale', 'en').eq('status', 'active').order('version', { ascending: false }).limit(1).maybeSingle();
  if (template.error) throw template.error;
  if (!template.data) fail(409, 'MISSING_TEMPLATE', 'The administrator test template is not active. No message was sent.');
  const dedupeKey = `email-test:${actor.id}:${crypto.randomUUID()}`;
  const notification = await ctx.service().from('notifications').insert({ recipient_id: actor.id, type: 'email_test', title: 'InternshipNode email delivery test', message: 'This is a controlled transactional email delivery test requested by an administrator.', href: null, dedupe_key: dedupeKey }).select('id').single();
  if (notification.error) throw notification.error;
  const delivery = await ctx.service().from('notification_deliveries').insert({ notification_id: notification.data.id, recipient_id: actor.id, channel: 'email', status: 'queued', attempt_count: 0, email_category_key: 'account_transactional', email_template_id: template.data.id, email_template_key: 'email_test' }).select('id').single();
  if (delivery.error) throw delivery.error;
  const outcome = await deliverEmailRow(ctx, String(delivery.data.id));
  const saved = await ctx.service().from('notification_deliveries').select('status,failure_code,provider_message_id,delivered_at').eq('id', delivery.data.id).maybeSingle();
  if (saved.error) throw saved.error;
  const status = String(saved.data?.status ?? outcome);
  await audit(ctx, status === 'sent' || status === 'delivered' ? 'email_self_test_accepted' : 'email_self_test_failed', 'notification_delivery', String(delivery.data.id), null, { status, failure_code: saved.data?.failure_code ?? null, recipient: maskEmailAddress(verifiedAddress) });
  return {
    accepted: status === 'sent' || status === 'delivered', status, recipientMask: maskEmailAddress(verifiedAddress),
    providerMessageId: saved.data?.provider_message_id ?? null,
    failureSource: status === 'failed' ? String(saved.data?.failure_code ?? '').startsWith('provider_') ? 'provider' : 'application' : null,
    safeFailureMessage: status === 'failed' ? status === 'failed' && String(saved.data?.failure_code ?? '').startsWith('provider_') ? 'The email provider did not accept or could not deliver the test message.' : 'The application could not complete the test delivery.' : null,
    emailsSent: status === 'sent' || status === 'delivered' ? 1 : 0,
  };
}
async function getEmailAutomationMatrix(db: SupabaseClient): Promise<Dict[]> {
  const [templateResult, categoryResult, historyResult] = await Promise.all([
    db.from('email_templates').select('id,template_key,version,category_key,subject,status,metadata').order('version', { ascending: false }).limit(500),
    db.from('email_categories').select('category_key,enabled,category_type').limit(100),
    db.from('notification_deliveries').select('email_template_key,status,queued_at,last_attempt_at,delivered_at').eq('channel', 'email').not('email_template_key', 'is', null).order('queued_at', { ascending: false }).limit(5000),
  ]);
  if (templateResult.error || categoryResult.error || historyResult.error) throw templateResult.error ?? categoryResult.error ?? historyResult.error;
  const templates = templateResult.data ?? [];
  const categories = new Map((categoryResult.data ?? []).map((row) => [String(row.category_key), row]));
  const history = historyResult.data ?? [];
  const now = Date.now();
  return EMAIL_AUTOMATION_EVENTS.map((event) => {
    const category = categories.get(event.categoryKey);
    const matching = templates.filter((template) => template.template_key === event.eventKey && template.category_key === event.categoryKey);
    const active = matching.filter((template) => template.status === 'active').sort((a, b) => Number(b.version) - Number(a.version))[0];
    const eventHistory = history.filter((row) => row.email_template_key === event.eventKey);
    const latest = eventHistory[0] ?? null;
    const successful = eventHistory.find((row) => row.status === 'sent' || row.status === 'delivered') ?? null;
    const failure = eventHistory.find((row) => row.status === 'failed' || row.status === 'suppressed') ?? null;
    const latestFailureAt = failure?.last_attempt_at ?? failure?.queued_at ?? null;
    const latestSuccessAt = successful?.delivered_at ?? successful?.last_attempt_at ?? successful?.queued_at ?? null;
    const failedRecently = latestFailureAt && now - Date.parse(String(latestFailureAt)) < 24 * 60 * 60 * 1000 && (!latestSuccessAt || Date.parse(String(latestFailureAt)) > Date.parse(String(latestSuccessAt)));
    const metadata = asDict(active?.metadata);
    const validContent = Boolean(active && String(active.subject ?? '').trim() && (metadata.renderer === 'notification-v1' || typeof metadata.textBody === 'string'));
    const status = event.external ? 'externally_managed' : !category?.enabled ? 'disabled' : !matching.length ? 'needs_template' : !active ? 'disabled' : !validContent ? 'missing_variables' : failedRecently ? 'failed_recently' : latest ? 'healthy' : 'not_tested';
    return {
      eventKey: event.eventKey, categoryKey: event.categoryKey, source: event.source,
      templateKey: event.eventKey, templateExists: matching.length > 0,
      activeVersion: active?.version ?? null, requiredVariables: event.requiredVariables,
      enabled: Boolean(category?.enabled && (event.external || active)), status,
      lastAttemptAt: latest?.last_attempt_at ?? latest?.queued_at ?? null,
      lastSuccessAt: successful?.delivered_at ?? successful?.last_attempt_at ?? successful?.queued_at ?? null,
      lastFailureAt: latestFailureAt, failureCode: failure?.status === 'failed' ? 'failed_delivery' : failure ? 'suppressed_delivery' : null,
    };
  });
}
async function updateEmailDelivery(db: SupabaseClient, id: string, patch: Dict, leaseId: string): Promise<void> {
  const { data, error } = await db.from('notification_deliveries').update({ ...patch, processing_started_at: null, processing_lease_id: null }).eq('id', id).eq('channel', 'email').eq('status', 'processing').eq('processing_lease_id', leaseId).select('id').maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('Email delivery state changed before finalization.');
}
function renderCampaignEmail(template: Dict, title: string, campaignMessage: string, recipientName: string, href: string | null, includeUnsubscribe: boolean) {
  const templateBody = asDict(template.metadata).textBody;
  const content = renderCampaignTemplate({ templateSubject: template.subject, templateBody: typeof templateBody === 'string' ? templateBody : '', title, campaignMessage, firstName: recipientName });
  const rendered = renderNotificationEmail({ id: String(template.id ?? ''), template_key: String(template.template_key ?? 'campaign'), subject: content.subject }, { title, message: content.bodyText, href });
  if (includeUnsubscribe && href?.includes('/newsletter/unsubscribe')) rendered.htmlContent += `<p><a href="${escapeHtml(href)}">Unsubscribe</a></p>`;
  return { ...rendered, subject: content.subject, bodyText: content.bodyText };
}
async function reconcilePendingBrevoEventsForMessage(db: SupabaseClient, providerMessageId: string): Promise<number> {
  if (!providerMessageId) return 0;
  const pending = await db.from('email_provider_events').select('id,event_type').eq('provider', 'brevo').eq('provider_message_id', providerMessageId).is('processed_at', null).order('received_at', { ascending: true }).limit(100);
  if (pending.error) throw pending.error;
  let reconciled = 0;
  for (const event of pending.data ?? []) {
    const delivered = event.event_type === 'delivered';
    const status = delivered ? 'delivered' : 'failed';
    const failureCode = delivered ? null : `provider_${String(event.event_type)}`;
    const safeError = delivered ? null : `Provider event: ${String(event.event_type)}`;
    const [delivery, oneOff] = await Promise.all([
      db.from('notification_deliveries').update({ status, delivered_at: delivered ? new Date().toISOString() : null, failure_code: failureCode, last_error: safeError, processing_started_at: null, processing_lease_id: null }).eq('provider_message_id', providerMessageId).eq('channel', 'email').select('id,email_campaign_id'),
      db.from('email_one_off_messages').update({ status, delivered_at: delivered ? new Date().toISOString() : null, failure_code: failureCode, safe_failure_message: delivered ? null : 'The email provider reported a delivery problem.' }).eq('provider_message_id', providerMessageId).select('id'),
    ]);
    if (delivery.error || oneOff.error) throw delivery.error ?? oneOff.error;
    if (!(delivery.data?.length || oneOff.data?.length)) continue;
    for (const campaignId of new Set((delivery.data ?? []).map((row) => String((row as Dict).email_campaign_id ?? '')).filter(Boolean))) await finalizeEmailCampaignIfSettled(db, campaignId);
    const processed = await db.from('email_provider_events').update({ processed_at: new Date().toISOString() }).eq('id', event.id).is('processed_at', null);
    if (processed.error) throw processed.error;
    reconciled += 1;
  }
  return reconciled;
}
async function finalizeEmailCampaignIfSettled(db: SupabaseClient, campaignId: string): Promise<void> {
  const { error } = await db.rpc('finalize_email_campaign_if_settled', { p_campaign_id: campaignId });
  if (error) throw error;
}
async function emailCampaignAudienceRows(db: SupabaseClient, campaign: Dict, campaignId: string): Promise<Dict[]> {
  const categoryKey = String(campaign.category_key ?? '');
  const campaignKey = String(campaign.campaign_key ?? '');
  const roles = Array.isArray(campaign.target_roles) ? campaign.target_roles.map(String) : [];
  const includeNewsletter = campaign.include_newsletter_subscribers === true;
  if (includeNewsletter && categoryKey !== 'weekly_placement_updates') fail(409, 'INVALID_STATE', 'Weekly newsletter consent can only be used for weekly placement updates.');
  const rows: Dict[] = [];
  const seenAddresses = new Set<string>();
  if (roles.length) {
    const count = await db.from('profiles').select('id', { count: 'exact', head: true }).eq('status', 'active').in('role', roles);
    if (count.error) throw count.error;
    if ((count.count ?? 0) > 5000) fail(409, 'AUDIENCE_TOO_LARGE', 'This audience exceeds the safe 5,000-account preview limit. Narrow the approved roles or use a saved segment.');
    const accounts = await db.from('profiles').select('id,email').eq('status', 'active').in('role', roles).order('id').limit(5000);
    if (accounts.error) throw accounts.error;
    const accountRows = accounts.data ?? [];
    for (let offset = 0; offset < accountRows.length; offset += 200) {
      const batch = accountRows.slice(offset, offset + 200);
      const addresses = batch.map((account) => String(account.email ?? '').trim().toLowerCase()).filter((address) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address));
      const ids = batch.map((account) => String(account.id));
      const [preferences, notificationPrefs, suppressions] = await Promise.all([
        db.from('email_preferences').select('profile_id,subscribed').eq('category_key', categoryKey).in('profile_id', ids),
        db.from('notification_preferences').select('profile_id,email_enabled,event_preferences').in('profile_id', ids),
        addresses.length ? db.from('email_suppressions').select('email').eq('active', true).in('email', addresses) : Promise.resolve({ data: [], error: null }),
      ]);
      if (preferences.error || notificationPrefs.error || suppressions.error) throw preferences.error ?? notificationPrefs.error ?? suppressions.error;
      const consented = new Set((preferences.data ?? []).filter((pref) => pref.subscribed).map((pref) => String(pref.profile_id)));
      const disabled = new Set((notificationPrefs.data ?? []).filter((pref) => {
        const choices = asDict(pref.event_preferences);
        return pref.email_enabled === false || choices[categoryKey] === false || choices[campaignKey] === false || choices[`campaign:${campaignKey}`] === false;
      }).map((pref) => String(pref.profile_id)));
      const suppressed = new Set((suppressions.data ?? []).map((item) => String(item.email).toLowerCase()));
      for (const account of batch) {
        const address = String(account.email ?? '').trim().toLowerCase();
        if (!consented.has(String(account.id)) || disabled.has(String(account.id)) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) || suppressed.has(address) || seenAddresses.has(address)) continue;
        seenAddresses.add(address);
        rows.push({ recipient_id: account.id, channel: 'email', status: 'queued', attempt_count: 0, email_category_key: categoryKey, email_template_id: campaign.template_id, email_campaign_id: campaignId });
      }
    }
  }
  if (includeNewsletter) {
    const count = await db.from('weekly_email_subscriptions').select('email', { count: 'exact', head: true }).eq('status', 'active').eq('double_opt_in_status', 'confirmed');
    if (count.error) throw count.error;
    if ((count.count ?? 0) > 5000) fail(409, 'AUDIENCE_TOO_LARGE', 'This newsletter audience exceeds the safe 5,000-subscriber preview limit. Narrow the audience before launching.');
    const subscribers = await db.from('weekly_email_subscriptions').select('email').eq('status', 'active').eq('double_opt_in_status', 'confirmed').order('email').limit(5000);
    if (subscribers.error) throw subscribers.error;
    const addresses = (subscribers.data ?? []).map((subscriber) => String(subscriber.email).toLowerCase());
    const suppressionResult = addresses.length ? await db.from('email_suppressions').select('email').eq('active', true).in('email', addresses) : { data: [], error: null };
    if (suppressionResult.error) throw suppressionResult.error;
    const suppressed = new Set((suppressionResult.data ?? []).map((item) => String(item.email).toLowerCase()));
    for (const subscriber of subscribers.data ?? []) {
      const address = String(subscriber.email).toLowerCase();
      if (suppressed.has(address) || seenAddresses.has(address)) continue;
      seenAddresses.add(address);
      rows.push({ newsletter_subscription_email: address, channel: 'email', status: 'queued', attempt_count: 0, email_category_key: categoryKey, email_template_id: campaign.template_id, email_campaign_id: campaignId });
    }
  }
  if (rows.length > 5000) fail(409, 'AUDIENCE_TOO_LARGE', 'The combined campaign audience exceeds the safe 5,000-recipient limit. Narrow the approved roles or newsletter audience.');
  return rows;
}
async function deliverEmailRow(ctx: Context, deliveryId: string): Promise<'sent' | 'failed' | 'suppressed' | 'skipped' | 'uncertain'> {
  const db = ctx.service();
  const claimedResult = await db.rpc('claim_notification_email_delivery', { p_delivery_id: deliveryId });
  if (claimedResult.error) throw claimedResult.error;
  const claimed = Array.isArray(claimedResult.data) ? claimedResult.data[0] as Dict | undefined : claimedResult.data as Dict | null;
  if (!claimed) return 'skipped';
  const leaseId = String(claimed.processing_lease_id ?? '').trim();
  if (!leaseId) return 'skipped';
  const newsletterEmail = String(claimed.newsletter_subscription_email ?? '').trim().toLowerCase();
  const campaignId = String(claimed.email_campaign_id ?? '').trim();
  let recipientEmail = newsletterEmail;
  let recipientName = '';
  let title = '';
  let message = '';
  let href: string | null = null;
  let templateKey = String(claimed.email_template_key ?? '').trim();
  let categoryKey = String(claimed.email_category_key ?? 'account_transactional');
  let campaign: Dict | null = null;
  if (campaignId) {
    const campaignResult = await db.from('email_campaigns').select('id,campaign_key,display_name,category_key,template_id,metadata,status').eq('id', campaignId).maybeSingle();
    if (campaignResult.error) throw campaignResult.error;
    campaign = campaignResult.data as Dict | null;
    if (!campaign) { await updateEmailDelivery(db, deliveryId, { status: 'failed', failure_code: 'missing_campaign', last_error: 'Campaign not found.', next_attempt_at: null }, leaseId); return 'failed'; }
    if (campaign.status !== 'sending') {
      await updateEmailDelivery(db, deliveryId, { status: 'suppressed', failure_code: 'campaign_not_sending', last_error: 'Campaign is not in an active sending state.', next_attempt_at: null }, leaseId);
      return 'suppressed';
    }
    categoryKey = String(campaign.category_key);
  }
  if (newsletterEmail) {
    const { data: subscription, error } = await db.from('weekly_email_subscriptions').select('email,subscriber_name,status,double_opt_in_status').eq('email', newsletterEmail).maybeSingle();
    if (error) throw error;
    if (!subscription || subscription.status !== 'active' || subscription.double_opt_in_status !== 'confirmed') {
      await updateEmailDelivery(db, deliveryId, { status: 'suppressed', failure_code: 'not_confirmed', last_error: 'Newsletter subscription is not confirmed.', next_attempt_at: null }, leaseId); return 'suppressed';
    }
    recipientName = String(subscription.subscriber_name ?? '');
  } else {
    const recipientId = String(claimed.recipient_id ?? '');
    const { data: profile, error } = await db.from('profiles').select('id,email,display_name,status').eq('id', recipientId).maybeSingle();
    if (error) throw error;
    recipientEmail = String(profile?.email ?? '').trim().toLowerCase(); recipientName = String(profile?.display_name ?? '');
    if (!profile || profile.status !== 'active') { await updateEmailDelivery(db, deliveryId, { status: 'failed', failure_code: 'invalid_recipient', last_error: 'Recipient validation failed.', next_attempt_at: null }, leaseId); return 'failed'; }
  }
  if (!recipientEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) { await updateEmailDelivery(db, deliveryId, { status: 'failed', failure_code: 'invalid_recipient', last_error: 'Recipient validation failed.', next_attempt_at: null }, leaseId); return 'failed'; }
  const { data: suppression, error: suppressionError } = await db.from('email_suppressions').select('id,reason,source').eq('email', recipientEmail).eq('active', true).limit(1).maybeSingle();
  if (suppressionError) throw suppressionError;
  const categoryResult = await db.from('email_categories').select('category_type').eq('category_key', categoryKey).maybeSingle();
  if (categoryResult.error) throw categoryResult.error;
  if (suppression && (categoryResult.data?.category_type === 'optional' || suppression.source === 'provider')) {
    await updateEmailDelivery(db, deliveryId, { status: categoryResult.data?.category_type === 'optional' ? 'suppressed' : 'failed', failure_code: categoryResult.data?.category_type === 'optional' ? 'active_suppression' : 'mandatory_recipient_unavailable', last_error: 'Recipient is suppressed.', next_attempt_at: null }, leaseId); return categoryResult.data?.category_type === 'optional' ? 'suppressed' : 'failed';
  }
  let template: Dict | null = null;
  if (campaignId) {
    categoryKey = String(campaign.category_key); const metadata = asDict(campaign.metadata); title = String(metadata.subject ?? campaign.display_name); message = String(metadata.textBody ?? metadata.body ?? '');
    if (!newsletterEmail) {
      const campaignKey = String(campaign.campaign_key ?? '');
      const recipientId = String(claimed.recipient_id ?? '');
      const [consent, preferences] = await Promise.all([
        db.from('email_preferences').select('subscribed').eq('profile_id', recipientId).eq('category_key', categoryKey).maybeSingle(),
        db.from('notification_preferences').select('email_enabled,event_preferences').eq('profile_id', recipientId).maybeSingle(),
      ]);
      if (consent.error || preferences.error) throw consent.error ?? preferences.error;
      const choices = asDict(preferences.data?.event_preferences);
      if (categoryResult.data?.category_type !== 'optional' || consent.data?.subscribed !== true || preferences.data?.email_enabled === false || choices[categoryKey] === false || choices[campaignKey] === false || choices[`campaign:${campaignKey}`] === false) {
        await updateEmailDelivery(db, deliveryId, { status: 'suppressed', failure_code: 'consent_withdrawn', last_error: 'Campaign consent is no longer active.', next_attempt_at: null }, leaseId);
        return 'suppressed';
      }
    }
    const templateResult = campaign.template_id ? await db.from('email_templates').select('id,template_key,subject,metadata').eq('id', campaign.template_id).maybeSingle() : { data: null, error: null };
    if (templateResult.error) throw templateResult.error; template = templateResult.data as Dict | null; if (template) templateKey = String(template.template_key);
    const unsubToken = await deterministicUnsubscribeToken(recipientEmail);
    href = `${publicAppUrl()}/newsletter/unsubscribe?email=${encodeURIComponent(recipientEmail)}&token=${encodeURIComponent(unsubToken)}`;
  } else {
    const notificationId = String(claimed.notification_id ?? '');
    const { data: notification, error } = await db.from('notifications').select('id,type,title,message,href').eq('id', notificationId).maybeSingle();
    if (error) throw error; if (!notification) { await updateEmailDelivery(db, deliveryId, { status: 'failed', failure_code: 'missing_notification', last_error: 'Notification not found.', next_attempt_at: null }, leaseId); return 'failed'; }
    title = String(notification.title ?? ''); message = String(notification.message ?? ''); href = notification.href as string | null; templateKey = templateKey || String(notification.type ?? '');
  }
  if (!template) {
    const result = await db.from('email_templates').select('id,template_key,subject,metadata').eq('template_key', templateKey).eq('category_key', categoryKey).eq('locale', 'en').eq('status', 'active').order('version', { ascending: false }).limit(1).maybeSingle();
    if (result.error) throw result.error; template = result.data as Dict | null;
  }
  if (!template) { await updateEmailDelivery(db, deliveryId, { status: 'failed', failure_code: 'missing_template', last_error: 'No active email template is configured.', next_attempt_at: null }, leaseId); return 'failed'; }
  const rendered = campaign
    ? renderCampaignEmail(template, title, message, recipientName, href, newsletterEmail)
    : renderNotificationEmail({ id: String(template.id ?? ''), template_key: String(template.template_key ?? templateKey), subject: String(template.subject ?? title) }, { title, message: message.replace(/\{\{\s*first_name\s*\}\}/gi, recipientName.split(/\s+/)[0] || 'there'), href });
  try {
    const result = await sendBrevoEmail({ to: [{ email: recipientEmail, name: recipientName || undefined }], subject: rendered.subject, htmlContent: rendered.htmlContent, textContent: rendered.textContent, tags: ['internshipnodes', categoryKey, ...(campaignId ? ['campaign'] : [])] });
    if (result.accepted) {
      await updateEmailDelivery(db, deliveryId, { status: 'sent', provider_message_id: result.providerMessageId, delivered_at: null, last_error: null, failure_code: null, next_attempt_at: null }, leaseId);
      if (result.providerMessageId) { try { await reconcilePendingBrevoEventsForMessage(db, result.providerMessageId); } catch { /* Keep provider-accepted activity intact; pending events remain available for reconciliation. */ } }
      return 'sent';
    }
    const attemptCount = Number(claimed.attempt_count ?? 1); const retryable = result.transient && attemptCount < 5;
    await updateEmailDelivery(db, deliveryId, { status: 'failed', failure_code: result.code, last_error: result.code, next_attempt_at: retryable ? safeRetryAt(attemptCount, result.retryAfterSeconds) : null }, leaseId); return 'failed';
  } catch {
    await updateEmailDelivery(db, deliveryId, { status: 'processing', failure_code: 'provider_outcome_unknown', last_error: 'Provider acceptance could not be confirmed; verify provider logs before requesting a retry.', next_attempt_at: null }, leaseId);
    return 'uncertain';
  }
}

async function processEmailDeliveryBatch(ctx: Context, limit: number): Promise<Dict> {
  const db = ctx.service();
  const now = new Date().toISOString();
  const [queued, retryable] = await Promise.all([
    db.from('notification_deliveries').select('id').eq('channel', 'email').eq('status', 'queued').lte('queued_at', now).order('queued_at', { ascending: true }).limit(limit),
    db.from('notification_deliveries').select('id').eq('channel', 'email').eq('status', 'failed').not('next_attempt_at', 'is', null).lte('next_attempt_at', now).order('next_attempt_at', { ascending: true }).limit(limit),
  ]);
  if (queued.error || retryable.error) throw queued.error ?? retryable.error;
  const ids = [...new Set([...(queued.data ?? []), ...(retryable.data ?? [])].map((row) => String((row as Dict).id)))].slice(0, limit);
  const counts = { selected: ids.length, sent: 0, failed: 0, suppressed: 0, skipped: 0, uncertain: 0 };
  for (const id of ids) {
    const result = await deliverEmailRow(ctx, id);
    (counts as Record<string, number>)[result] += 1;
  }
  const campaignRows = await db.from('notification_deliveries').select('email_campaign_id').in('id', ids).not('email_campaign_id', 'is', null).limit(limit);
  if (campaignRows.error) throw campaignRows.error;
  for (const campaignId of [...new Set((campaignRows.data ?? []).map((row) => String((row as Dict).email_campaign_id)))]) await finalizeEmailCampaignIfSettled(db, campaignId);
  return counts;
}

async function getProfile(db: SupabaseClient, id: string): Promise<Dict> {
  const { data, error } = await db.from('profiles').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data) fail(403, 'PROFILE_NOT_FOUND', 'This account is not linked to an InternshipNode profile.');
  return data as Dict;
}
async function getById(db: SupabaseClient, table: string, id: string, selection = '*'): Promise<Dict> {
  const { data, error } = await db.from(table).select(selection).eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data) return fail(404, 'NOT_FOUND', 'The requested record was not found.');
  return data as unknown as Dict;
}
async function activeStudentPlacement(ctx: Context, placementId: string): Promise<Dict> {
  const placement = await getById(ctx.service(), 'placements', placementId, 'id,student_id,institution_id,organization_id,supervisor_id,status,start_date,end_date');
  if (placement.student_id !== ctx.actor!.id || placement.status !== 'active') fail(403, 'FORBIDDEN', 'This record is outside your active placement.');
  return placement;
}
async function reviewablePlacement(ctx: Context, placementId: string): Promise<Dict> {
  const placement = await getById(ctx.service(), 'placements', placementId, 'id,student_id,institution_id,organization_id,supervisor_id,status,start_date,end_date');
  const role = String(ctx.actor!.profile.role);
  if (role === 'hostSupervisor') {
    if (placement.supervisor_id !== ctx.actor!.id || placement.organization_id !== ctx.actor!.profile.organization_id || !['active', 'completed'].includes(String(placement.status))) fail(403, 'FORBIDDEN', 'This record is outside your assigned placements.');
    const org = await ctx.service().from('organizations').select('status').eq('id', ctx.actor!.profile.organization_id).maybeSingle();
    if (org.error) throw org.error;
    if (org.data?.status !== 'verified') fail(403, 'AFFILIATION_REQUIRED', 'Supervisor access requires a verified organisation.');
  } else if (role === 'platformAdmin') admin(ctx.actor!);
  else fail(403, 'FORBIDDEN', 'Only the assigned host supervisor or an administrator may review this record.');
  return placement;
}
async function logbookConfiguration(ctx: Context, placement: Dict): Promise<Dict> {
  const db = ctx.service();
  const institutionId = String(placement.institution_id ?? '');
  const organizationId = String(placement.organization_id ?? '');
  const programmeKey = text(ctx.actor!.profile.course, 'Programme', 180, false);
  const candidates = [
    institutionId ? await db.from('logbook_configurations').select('*').eq('active', true).eq('institution_id', institutionId).order('updated_at', { ascending: false }).limit(1).maybeSingle() : { data: null, error: null },
    organizationId ? await db.from('logbook_configurations').select('*').eq('active', true).eq('organization_id', organizationId).order('updated_at', { ascending: false }).limit(1).maybeSingle() : { data: null, error: null },
    programmeKey ? await db.from('logbook_configurations').select('*').eq('active', true).eq('programme_key', programmeKey).is('institution_id', null).is('organization_id', null).order('updated_at', { ascending: false }).limit(1).maybeSingle() : { data: null, error: null },
  ];
  for (const result of candidates) {
    if (result.error) throw result.error;
    if (result.data) return camel(result.data) as Dict;
  }
  return { requiredFields: ['activity_date', 'title', 'work_description', 'hours_spent'], activityCategories: ['orientation', 'technical', 'administrative', 'community', 'other'], targetHours: 160, minimumWeeklyHours: 0, maximumDailyHours: 24, evidenceRequired: false, approvalWorkflow: 'hostSupervisor' };
}
async function authenticatedActor(request: Request, url: string, anonKey: string): Promise<Actor | null> {
  const auth = request.headers.get('authorization');
  if (!auth) return null;
  const match = /^Bearer\s+([^\s]+)$/i.exec(auth);
  if (!match) return fail(401, 'UNAUTHENTICATED', 'A valid sign-in is required.');
  const token = match[1];
  const db = client(url, anonKey, token);
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) return fail(401, 'UNAUTHENTICATED', 'Your sign-in could not be verified. Please sign in again.');
  const user = data.user;
  const profile = await getProfile(db, user.id);
  return { id: user.id, email: user.email ?? String(profile.email ?? ''), profile, client: db };
}
function settingObject(value: unknown, name: string, keys: string[]): Dict {
  const result = object(value, name);
  for (const key of Object.keys(result)) if (!keys.includes(key)) fail(400, 'INVALID_INPUT', `${name} contains an unsupported field.`);
  return result;
}
function settingText(value: unknown, name: string, max: number, required = false): string {
  const result = text(value, name, max, required);
  if (result && [...result].some((character) => { const code = character.charCodeAt(0); return code < 32 && code !== 9 && code !== 10 && code !== 13; })) fail(400, 'INVALID_INPUT', `${name} contains unsupported characters.`);
  return result;
}
function normalizeWhatsAppNumber(value: unknown): string {
  if (typeof value !== 'string') return '';
  const input = value.trim();
  if (!input) return '';
  const withoutFormatting = input.replace(/[\s().-]/g, '');
  const digits = withoutFormatting.startsWith('+') ? withoutFormatting.slice(1) : withoutFormatting.startsWith('00') ? withoutFormatting.slice(2) : withoutFormatting;
  return /^\d{8,15}$/.test(digits) && !digits.startsWith('0') ? digits : '';
}
function settingHref(value: unknown, name: string): string {
  const href = settingText(value, name, 500, true);
  if (href.startsWith('/') && !href.startsWith('//')) return href;
  try { const url = new URL(href); if (url.protocol === 'https:' && url.hostname) return href; } catch { /* rejected below */ }
  return fail(400, 'INVALID_INPUT', `${name} must be an internal path or an HTTPS URL.`);
}
function validateSiteSettings(value: unknown): { settings: Dict; status: string } {
  const input = settingObject(value, 'Site settings', ['status', 'brandName', 'brandSubtitle', 'navigation', 'home', 'resources', 'legal', 'footerCopyright', 'socialLinks', 'features', 'whatsappNumber', 'whatsappMessage']);
  const status = enumValue(input.status ?? 'draft', 'Settings status', ['draft', 'published', 'archived']);
  const settings: Dict = {
    brandName: settingText(input.brandName, 'Brand name', 120, true),
    brandSubtitle: settingText(input.brandSubtitle, 'Brand subtitle', 180),
    footerCopyright: settingText(input.footerCopyright, 'Footer copyright', 240),
    whatsappNumber: settingText(input.whatsappNumber ?? '', 'WhatsApp number', 40),
    whatsappMessage: settingText(input.whatsappMessage, 'WhatsApp message', 500),
  };
  if (settings.whatsappNumber && !normalizeWhatsAppNumber(settings.whatsappNumber)) fail(400, 'INVALID_INPUT', 'WhatsApp number must be an international number with 8 to 15 digits.');
  settings.whatsappNumber = normalizeWhatsAppNumber(settings.whatsappNumber);
  const navKeys = ['label', 'href'];
  if (!Array.isArray(input.navigation) || input.navigation.length > 30) fail(400, 'INVALID_INPUT', 'Navigation must be a list of at most 30 links.');
  const navigationItems = input.navigation as unknown[];
  settings.navigation = navigationItems.map((item: unknown, index: number) => { const link = settingObject(item, `Navigation link ${index + 1}`, navKeys); return { label: settingText(link.label, 'Navigation label', 80, true), href: settingHref(link.href, 'Navigation link') }; });
  const homeKeys = ['eyebrow','title','description','primaryCtaLabel','primaryCtaHref','secondaryCtaLabel','secondaryCtaHref','tertiaryCtaLabel','tertiaryCtaHref','toolsEyebrow','toolsTitle','toolsDescription','quickLinks','regionsEyebrow','regionsTitle','regionsDescription','regions'];
  const homeInput = settingObject(input.home, 'Home settings', homeKeys);
  const home: Dict = {};
  for (const key of homeKeys.filter((item) => item !== 'quickLinks' && item !== 'regions')) {
    const href = key.endsWith('Href'); home[key] = href ? settingHref(homeInput[key], key) : settingText(homeInput[key], key, key === 'description' || key === 'toolsDescription' || key === 'regionsDescription' ? 1000 : 240);
  }
  if (!Array.isArray(homeInput.quickLinks) || homeInput.quickLinks.length > 30) fail(400, 'INVALID_INPUT', 'Quick links must contain at most 30 records.');
  const quickLinkItems = homeInput.quickLinks as unknown[];
  home.quickLinks = quickLinkItems.map((item: unknown, index: number) => { const link = settingObject(item, `Quick link ${index + 1}`, ['label','href','description']); return { label: settingText(link.label, 'Quick link label', 80, true), href: settingHref(link.href, 'Quick link'), description: settingText(link.description, 'Quick link description', 300) }; });
  const regionsInput = settingObject(homeInput.regions, 'Region descriptions', [...REGIONS]);
  const regions: Dict = {};
  for (const name of REGIONS) { const region = settingObject(regionsInput[name], 'Region description', ['towns','description']); regions[name] = { towns: settingText(region.towns, 'Region towns', 300), description: settingText(region.description, 'Region description', 500) }; }
  home.regions = regions; settings.home = home;
  const resourceKeys = ['eyebrow','title','description','faqEyebrow','faqTitle','templatesEyebrow','templatesTitle','templatesDescription','directoryEyebrow','directoryTitle','directoryDescription','directoryBadge'];
  const resourcesInput = settingObject(input.resources, 'Resource settings', resourceKeys); settings.resources = Object.fromEntries(resourceKeys.map((key) => [key, settingText(resourcesInput[key], key, key.endsWith('Description') ? 1000 : 240)]));
  const legalInput = settingObject(input.legal, 'Legal pages', ['terms','privacy']); const legal: Dict = {};
  for (const name of ['terms','privacy']) {
    const page = settingObject(legalInput[name], `${name} page`, ['eyebrow','title','description','sections']);
    if (!Array.isArray(page.sections) || page.sections.length > 40) fail(400, 'INVALID_INPUT', 'A legal page can contain at most 40 sections.');
    const sections = page.sections as unknown[];
    legal[name] = { eyebrow: settingText(page.eyebrow, 'Legal eyebrow', 120), title: settingText(page.title, 'Legal title', 240, true), description: settingText(page.description, 'Legal description', 1000), sections: sections.map((item: unknown, index: number) => { const section = settingObject(item, `Legal section ${index + 1}`, ['heading','body']); return { heading: settingText(section.heading, 'Legal heading', 240, true), body: settingText(section.body, 'Legal text', 5000, true) }; }) };
  }
  settings.legal = legal;
  const platforms = ['facebook','instagram','linkedin','x','youtube','tiktok','whatsapp','whatsappChannel','telegramChannel','telegramContact','github','website'];
  const placements = ['header','footer','contact','other'];
  if (!Array.isArray(input.socialLinks) || input.socialLinks.length > 12) fail(400, 'INVALID_INPUT', 'Provide at most twelve social links.');
  const socialLinks = input.socialLinks as unknown[];
  const seenPlatforms = new Set<string>();
  settings.socialLinks = socialLinks.map((item: unknown, index: number) => {
    const link = settingObject(item, `Social link ${index + 1}`, ['platform','label','url','enabled','order','placements']);
    const platform = enumValue(link.platform, 'Social platform', platforms);
    if (seenPlatforms.has(platform)) fail(400, 'INVALID_INPUT', `Social platform ${platform} may only be configured once.`);
    seenPlatforms.add(platform);
    const url = settingText(link.url, 'Social URL', 500, true);
    try { if (new URL(url).protocol !== 'https:') return fail(400, 'INVALID_INPUT', 'Social links must use HTTPS.'); } catch { return fail(400, 'INVALID_INPUT', 'Social links must use HTTPS.'); }
    if (link.enabled !== undefined && typeof link.enabled !== 'boolean') fail(400, 'INVALID_INPUT', 'Social link enabled must be boolean.');
    const order = link.order === undefined ? index : integer(link.order, 'Social link order', 0, 999);
    const linkPlacements = link.placements === undefined ? ['footer'] : link.placements;
    if (!Array.isArray(linkPlacements) || linkPlacements.length > 4 || linkPlacements.some((placement) => !placements.includes(String(placement)))) fail(400, 'INVALID_INPUT', 'Social link placements are invalid.');
    return { platform, url, enabled: link.enabled !== false, order, placements: [...new Set(linkPlacements.map(String))] };
  });
  const defaultFeatures = [
    { key: 'publicSocialLinks', label: 'Public social links', description: 'Show enabled social icons in selected public placements.', enabled: true, protected: false },
    { key: 'whatsappContact', label: 'WhatsApp contact', description: 'Show the floating WhatsApp contact button when configured.', enabled: true, protected: false },
    { key: 'newsletterSignup', label: 'Newsletter signup', description: 'Allow visitors to subscribe to weekly placement updates.', enabled: true, protected: false },
    { key: 'homeAnnouncements', label: 'Homepage announcements', description: 'Show published announcements above the homepage.', enabled: true, protected: false },
    { key: 'authentication', label: 'Authentication and account security', description: 'Required for sign-in and protected workspaces.', enabled: true, protected: true },
    { key: 'privacyAndCompliance', label: 'Privacy and compliance controls', description: 'Required legal, privacy and audit protections.', enabled: true, protected: true },
  ];
  const suppliedFeatures = input.features === undefined ? defaultFeatures : input.features;
  if (!Array.isArray(suppliedFeatures) || suppliedFeatures.length > 50) fail(400, 'INVALID_INPUT', 'Features must be a list of at most 50 records.');
  const featureKeys = new Set<string>();
  settings.features = suppliedFeatures.map((item, index) => {
    const feature = settingObject(item, `Feature ${index + 1}`, ['key','label','description','enabled','protected','config']);
    const key = settingText(feature.key, 'Feature key', 80, true);
    if (!/^[a-z][a-z0-9_.-]{1,79}$/.test(key) || featureKeys.has(key)) fail(400, 'INVALID_INPUT', 'Feature keys must be unique lowercase identifiers.');
    featureKeys.add(key);
    const fallback = defaultFeatures.find((candidate) => candidate.key === key);
    const protectedFeature = fallback?.protected === true || feature.protected === true;
    if (protectedFeature && feature.enabled === false) fail(400, 'INVALID_INPUT', `Protected feature ${key} cannot be disabled.`);
    return { key, label: settingText(feature.label ?? fallback?.label ?? key, 'Feature label', 160, true), description: settingText(feature.description ?? fallback?.description ?? '', 'Feature description', 500), enabled: protectedFeature ? true : feature.enabled !== false, protected: protectedFeature, config: feature.config === undefined ? {} : object(feature.config, 'Feature configuration') };
  });
  if (JSON.stringify(settings).length > 30000) fail(400, 'INVALID_INPUT', 'Site settings are too large.');
  return { settings, status };
}

function rateLimitSubject(request: Request, actor: Actor | null): string {
  if (actor) return `user:${actor.id}`;
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return `ip:${forwarded || request.headers.get('cf-connecting-ip') || 'unknown'}`;
}
function enforceRateLimit(request: Request, actor: Actor | null, action: string): void {
  const now = Date.now();
  const subject = rateLimitSubject(request, actor);
  const key = `${subject}:${action}`;
  const bucket = rateBuckets.get(key);
  const limit = actor ? RATE_LIMITS.authenticated : RATE_LIMITS.anonymous;
  if (!bucket || now - bucket.startedAt >= RATE_WINDOW_MS) {
    rateBuckets.set(key, { startedAt: now, count: 1 });
    if (rateBuckets.size > 5000) for (const [candidate, value] of rateBuckets) if (now - value.startedAt >= RATE_WINDOW_MS) rateBuckets.delete(candidate);
    return;
  }
  bucket.count += 1;
  if (bucket.count > limit) fail(429, 'RATE_LIMITED', 'Too many requests. Please wait and try again.');
}

function allowedOrigins(request: Request): Headers {
  const origin = request.headers.get('origin') ?? '';
  const config = Deno.env.get('APP_API_ALLOWED_ORIGINS')?.split(',').map((item) => item.trim()).filter(Boolean);
  const allowed = new Set([...DEFAULT_ORIGINS, ...(config ?? [])]);
  const headers = new Headers({
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type, x-request-id',
    'access-control-max-age': '86400',
    'vary': 'Origin',
  });
  if (origin && allowed.has(origin)) headers.set('access-control-allow-origin', origin);
  return headers;
}

function cvDocumentDto(row: Dict): Dict {
  const data = asDict(camel(row));
  return { id: data.id, title: data.title, status: data.status, createdAt: data.createdAt, updatedAt: data.updatedAt };
}
function cvDocumentDetailDto(row: Dict): Dict {
  const data = asDict(camel(row));
  return { ...cvDocumentDto(row), content: asDict(data.content) };
}
function starterCvContent(profile: Dict, emailAddress: string, includeProfileDetails = true): Dict {
  if (!includeProfileDetails) return {
    template: 'classic',
    personalDetails: { fullName: '', email: '', phone: '', town: '', region: '', linkedinUrl: '', portfolioUrl: '', githubUrl: '', otherLinks: [] },
    professionalProfile: { summary: '', targetRole: '' },
    education: [], workExperience: [], skills: [], projects: [], certifications: [], awards: [], volunteering: [], extracurriculars: [], references: [], referencesAvailableOnRequest: false,
  };
  const value = (key: string, max: number): string => typeof profile[key] === 'string' ? String(profile[key]).trim().slice(0, max) : '';
  const course = value('course', 180);
  const educationDetails = value('education', 3000);
  const experienceDetails = value('experience', 5000);
  const skills = value('skills_and_interests', 2000).split(/[,;\n]/).map((item) => item.trim()).filter(Boolean).slice(0, 60);
  const education = course || educationDetails ? [{ id: crypto.randomUUID(), institution: value('institution_name', 180), qualification: course, fieldOfStudy: course, studyYear: value('study_year', 40), graduationYear: value('graduation_year', 10), details: educationDetails }] : [];
  const workExperience = experienceDetails ? [{ id: crypto.randomUUID(), employer: '', position: '', location: '', startDate: '', endDate: '', description: experienceDetails }] : [];
  return {
    template: 'classic',
    personalDetails: {
      fullName: value('display_name', 120), email: emailAddress.slice(0, 320), phone: value('phone', 40), town: value('town', 100), region: value('region', 20),
      linkedinUrl: value('linkedin_url', 400), portfolioUrl: value('portfolio_url', 400), githubUrl: value('github_url', 400), otherLinks: [],
    },
    professionalProfile: { summary: value('biography', 3000), targetRole: value('preferred_internship_field', 180) },
    education, workExperience, skills, projects: [], certifications: [], awards: [], volunteering: [], extracurriculars: [], references: [], referencesAvailableOnRequest: false,
  };
}

function validatedCvContent(value: unknown): Dict {
  const source = object(value, 'CV information');
  const template = source.template === undefined ? 'classic' : enumValue(source.template, 'CV template', ['classic', 'modern', 'graduate']);
  const personal = object(source.personalDetails, 'Personal information');
  const professional = object(source.professionalProfile, 'Professional profile');
  const rows = (value: unknown, label: string, max: number): Dict[] => {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.length > max) fail(400, 'INVALID_INPUT', `${label} must contain no more than ${max} entries.`);
    return value.map((entry, index) => object(entry, `${label} entry ${index + 1}`));
  };
  const field = (row: Dict, key: string, label: string, max: number) => text(row[key], label, max, false);
  const idFor = (row: Dict, label: string, index: number) => field(row, 'id', `${label} ID`, 80) || crypto.randomUUID();
  const personalLinks = rows(personal.otherLinks, 'Professional links', 20).map((row, index) => ({
    id: idFor(row, 'Professional link', index), label: field(row, 'label', 'Link label', 80), url: field(row, 'url', 'Link URL', 400),
  }));
  const education = rows(source.education, 'Education', 40).map((row, index) => ({
    id: idFor(row, 'Education', index), institution: field(row, 'institution', 'Institution', 200),
    qualification: field(row, 'qualification', 'Qualification', 200), fieldOfStudy: field(row, 'fieldOfStudy', 'Field of study', 180),
    startDate: field(row, 'startDate', 'Education start date', 10), endDate: field(row, 'endDate', 'Education end date', 10),
    studyYear: field(row, 'studyYear', 'Current year of study', 40), graduationYear: field(row, 'graduationYear', 'Graduation year', 10),
    achievements: field(row, 'achievements', 'Education achievements', 3000), description: field(row, 'description', 'Education description', 3000),
    details: field(row, 'details', 'Legacy education details', 3000),
  }));
  const workExperience = rows(source.workExperience, 'Work experience', 40).map((row, index) => {
    if (row.isCurrent !== undefined && typeof row.isCurrent !== 'boolean') fail(400, 'INVALID_INPUT', 'Current-position status must be a boolean.');
    return {
      id: idFor(row, 'Work experience', index), employer: field(row, 'employer', 'Employer', 180), position: field(row, 'position', 'Position', 180),
      location: field(row, 'location', 'Work location', 180), startDate: field(row, 'startDate', 'Work start date', 10),
      endDate: field(row, 'endDate', 'Work end date', 10), isCurrent: row.isCurrent === true,
      description: field(row, 'description', 'Work responsibilities', 5000), achievements: field(row, 'achievements', 'Work achievements', 3000),
    };
  });
  if (source.skills !== undefined && (!Array.isArray(source.skills) || source.skills.length > 100)) fail(400, 'INVALID_INPUT', 'Skills must contain no more than 100 entries.');
  const skills = (Array.isArray(source.skills) ? source.skills : []).map((value, index) => {
    if (typeof value === 'string') return { id: `legacy-skill-${index + 1}`, name: text(value, 'Skill', 120, false), category: 'other' };
    const row = object(value, `Skill entry ${index + 1}`);
    const category = row.category === undefined ? 'other' : enumValue(row.category, 'Skill category', ['technical', 'soft', 'other']);
    return { id: idFor(row, 'Skill', index), name: field(row, 'name', 'Skill', 120), category };
  });
  const projects = rows(source.projects, 'Projects', 40).map((row, index) => ({
    id: idFor(row, 'Project', index), name: field(row, 'name', 'Project name', 180), role: field(row, 'role', 'Project role', 150),
    url: field(row, 'url', 'Project URL', 400), technologies: field(row, 'technologies', 'Project technologies', 1000),
    description: field(row, 'description', 'Project description', 3000), achievements: field(row, 'achievements', 'Project achievements', 3000),
  }));
  const certifications = rows(source.certifications, 'Certifications', 40).map((row, index) => ({
    id: idFor(row, 'Certification', index), name: field(row, 'name', 'Certification name', 180), issuer: field(row, 'issuer', 'Issuing organisation', 180),
    issueDate: field(row, 'issueDate', 'Certification issue date', 10), expiryDate: field(row, 'expiryDate', 'Certification expiry date', 10),
    credentialUrl: field(row, 'credentialUrl', 'Credential URL', 400), evidenceId: field(row, 'evidenceId', 'Evidence ID', 80),
  }));
  const references = rows(source.references, 'References', 40).map((row, index) => ({
    id: idFor(row, 'Reference', index), name: field(row, 'name', 'Reference name', 180), position: field(row, 'position', 'Reference position', 180),
    organization: field(row, 'organization', 'Reference organisation', 180), email: field(row, 'email', 'Reference email', 320), phone: field(row, 'phone', 'Reference phone', 40),
  }));
  const highlights = (key: string, label: string) => rows(source[key], label, 40).map((row, index) => ({
    id: idFor(row, label, index), title: field(row, 'title', `${label} title`, 180), organization: field(row, 'organization', `${label} organisation`, 180), date: field(row, 'date', `${label} date`, 80), description: field(row, 'description', `${label} description`, 3000), url: field(row, 'url', `${label} URL`, 400), evidenceId: field(row, 'evidenceId', 'Evidence ID', 80),
  }));
  const awards = highlights('awards', 'Awards');
  const volunteering = highlights('volunteering', 'Volunteering');
  const extracurriculars = highlights('extracurriculars', 'Extracurricular activities');
  if (source.referencesAvailableOnRequest !== undefined && typeof source.referencesAvailableOnRequest !== 'boolean') fail(400, 'INVALID_INPUT', 'Reference availability must be a boolean.');
  const normalized: Dict = {
    template,
    personalDetails: {
      fullName: field(personal, 'fullName', 'Full name', 120), email: field(personal, 'email', 'Professional email', 320),
      phone: field(personal, 'phone', 'Phone number', 40), town: field(personal, 'town', 'Town or city', 100), region: field(personal, 'region', 'Region', 80),
      linkedinUrl: field(personal, 'linkedinUrl', 'LinkedIn URL', 400), portfolioUrl: field(personal, 'portfolioUrl', 'Portfolio URL', 400),
      githubUrl: field(personal, 'githubUrl', 'GitHub URL', 400), otherLinks: personalLinks,
    },
    professionalProfile: { summary: field(professional, 'summary', 'Professional summary', 3000), targetRole: field(professional, 'targetRole', 'Target role', 180) },
    education, workExperience, skills, projects, certifications, awards, volunteering, extracurriculars, references, referencesAvailableOnRequest: source.referencesAvailableOnRequest === true,
  };
  const contentBytes = new TextEncoder().encode(JSON.stringify(normalized)).byteLength;
  if (contentBytes > 48 * 1024) fail(400, 'INVALID_INPUT', 'CV information is too large to save. Shorten descriptions or remove some details, then try again.');
  return normalized;
}

async function adminLegalAcceptanceOverview(ctx: Context): Promise<Dict> {
  const actor = ctx.actor;
  if (!actor) fail(401, 'UNAUTHENTICATED', 'Sign in to continue.');
  admin(actor);
  const service = ctx.service;
      const [profiles, documents, requirements, acceptances] = await Promise.all([
        service().from('profiles').select('id,display_name,email,role,status'), service().from('legal_documents').select('id,title,slug'), service().from('legal_policy_requirements').select('document_id,workflow,required,affected_roles'), service().from('legal_policy_acceptances').select('id,user_id,document_id,version_id,accepted_at,acceptance_method,workflow').order('accepted_at', { ascending: false }).limit(20000),
      ]); for (const result of [profiles, documents, requirements, acceptances]) if (result.error) throw result.error;
      const current = await service().from('legal_document_publications').select('document_id,version_id'); if (current.error) throw current.error;
      const versionRows = current.data?.length ? await service().from('legal_document_versions').select('id,requires_reacceptance').in('id', current.data.map((item) => item.version_id)) : { data: [], error: null }; if (versionRows.error) throw versionRows.error; const versionMap = new Map((versionRows.data ?? []).map((item) => [item.id, item.requires_reacceptance]));
      const pending: Dict[] = []; for (const profile of profiles.data ?? []) for (const publication of current.data ?? []) { const rule = (requirements.data ?? []).find((item) => item.document_id === publication.document_id); if (!rule?.required || (rule.affected_roles?.length && !rule.affected_roles.includes(profile.role))) continue; const reaccept = rule.require_reacceptance_on_material_change && versionMap.get(publication.version_id) === true; if ((acceptances.data ?? []).some((item) => item.user_id === profile.id && item.document_id === publication.document_id && item.workflow === rule.workflow && (!reaccept || item.version_id === publication.version_id))) continue; pending.push({ userId: profile.id, displayName: profile.display_name, email: profile.email, role: profile.role, documentId: publication.document_id, policyTitle: (documents.data ?? []).find((doc) => doc.id === publication.document_id)?.title, versionId: publication.version_id, workflow: rule.workflow }); }
      const userMap = new Map((profiles.data ?? []).map((profile) => [profile.id, { displayName: profile.display_name, email: profile.email, role: profile.role }]));
      return { outstanding: pending, acceptances: (acceptances.data ?? []).map((item) => ({ ...camel(item), user: userMap.get(item.user_id) ?? null })), requirements: (requirements.data ?? []).map((item) => ({ ...camel(item), title: (documents.data ?? []).find((doc) => doc.id === item.document_id)?.title ?? 'Policy' })) };
}

async function runAction(action: string, payload: Dict, ctx: Context): Promise<unknown> {
  const actor = ctx.actor;
  const db = actor?.client;
  const service = ctx.service;
  const active = (...roles: string[]) => { if (!actor) return fail(401, 'UNAUTHENTICATED', 'Sign in to continue.'); activeRole(actor, ...roles); };
  const mustAdmin = () => { if (!actor) return fail(401, 'UNAUTHENTICATED', 'Sign in to continue.'); admin(actor); };
  const mustInstitutionManager = () => {
    if (!actor) return fail(401, 'UNAUTHENTICATED', 'Sign in to continue.');
    if (actor.profile.role === 'platformAdmin') { admin(actor); return; }
    activeRole(actor, 'institutionAdmin', 'universityCoordinator');
    if (!actor.profile.institution_id) fail(403, 'AFFILIATION_REQUIRED', 'An active institution affiliation is required.');
  };
  const institutionScope = () => actor!.profile.role === 'platformAdmin' ? uuid(payload.institutionId, 'Institution ID') : String(actor!.profile.institution_id);

  switch (action) {
    case 'whoAmI': {
      if (!actor) fail(401, 'UNAUTHENTICATED', 'Sign in to continue.');
      if (actor!.profile.role === 'student' && actor!.profile.status === 'pending') {
        const { data: authData } = await db!.auth.getUser();
        if (authData.user?.email_confirmed_at) {
          const { error } = await service().from('profiles').update({ status: 'active' }).eq('id', actor!.id).eq('role', 'student').eq('status', 'pending');
          if (error) throw error;
          actor!.profile = { ...actor!.profile, status: 'active' };
          await audit(ctx, 'student_profile_activated', 'profile', actor!.id, { status: 'pending' }, { status: 'active' });
        }
      }
      const [org, institution] = await Promise.all([
        actor!.profile.organization_id ? service().from('organizations').select('name,status').eq('id', actor!.profile.organization_id).maybeSingle() : Promise.resolve({ data: null }),
        actor!.profile.institution_id ? service().from('institutions').select('name,status').eq('id', actor!.profile.institution_id).maybeSingle() : Promise.resolve({ data: null }),
      ]);
      const joined = { ...actor!.profile, organization_name: org.data?.name, institution_name: institution.data?.name };
      return { user: { id: actor!.id, email: actor!.email }, profile: profileDto(joined) };
    }
    case 'updateMyProfile': {
      active();
      const role = String(actor!.profile.role);
      let request: ReturnType<typeof normalizeProfileEditRequest>;
      let patch: Dict;
      try {
        request = normalizeProfileEditRequest(payload);
        patch = profilePatchForRole(role, request.values);
      } catch (cause) {
        if (cause instanceof ProfileEditContractError) fail(400, 'INVALID_INPUT', cause.message);
        throw cause;
      }
      const expectedRevision = request.expectedRevision === undefined ? undefined : integer(request.expectedRevision, 'Profile revision', 1, Number.MAX_SAFE_INTEGER);
      for (const [field, max] of Object.entries(PROFILE_FIELD_MAX_LENGTHS)) {
        const column = PROFILE_FIELD_COLUMNS[field as keyof typeof PROFILE_FIELD_COLUMNS];
        if (Object.hasOwn(request.values, field)) {
          const normalized = text(request.values[field], field.replaceAll(/([A-Z])/g, ' $1').toLowerCase(), Number(max), field === 'displayName');
          patch[column] = field === 'displayName' ? normalized : normalized || null;
        }
      }
      if (Object.hasOwn(patch, 'region') && patch.region && !REGIONS.has(String(patch.region))) fail(400, 'INVALID_INPUT', 'Region is invalid.');
      for (const column of ['contact_email', 'official_institutional_email']) if (patch[column]) patch[column] = email(patch[column], column.replaceAll('_', ' '));
      if (Object.hasOwn(patch, 'directory_visibility')) patch.directory_visibility = directoryVisibility(patch.directory_visibility);
      for (const column of ['linkedin_url', 'portfolio_url', 'github_url']) if (patch[column] && !/^https:\/\//i.test(String(patch[column]))) fail(400, 'INVALID_INPUT', 'Profile links must use HTTPS.');
      for (const column of ['organization_website', 'institution_website']) if (patch[column] && !/^https:\/\//i.test(String(patch[column]))) fail(400, 'INVALID_INPUT', 'Organisation and institution websites must use HTTPS.');
      if (Object.hasOwn(patch, 'directory_visible') && (role !== 'student' || typeof patch.directory_visible !== 'boolean')) fail(400, 'INVALID_INPUT', 'Directory visibility must be a student boolean preference.');
      if (!Object.keys(patch).length) fail(400, 'INVALID_INPUT', 'No editable profile values were provided.');
      let query = db!.from('profiles').update(patch).eq('id', actor!.id);
      if (expectedRevision !== undefined) query = query.eq('profile_revision', expectedRevision);
      const { data, error } = await query.select('*').maybeSingle();
      if (error) throw error;
      if (!data && expectedRevision !== undefined) fail(409, 'PROFILE_REVISION_CONFLICT', 'This profile changed elsewhere. Your edits were not saved; reload the latest profile before trying again.');
      if (!data) fail(404, 'NOT_FOUND', 'Your profile is no longer available. Sign in again or contact support.');
      return { profile: profileDto(data as Dict) };
    }
    case 'getPublicInternshipListings': {
      const pageSize = Math.min(integer(payload.pageSize ?? 100, 'Page size', 1, 100), 100);
      const offset = offsetFrom(payload.cursor);
      let query = client(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY')).from('public_internship_listings').select('*').order('published_at', { ascending: false }).range(offset, offset + pageSize - 1);
      const region = payload.region ? enumValue(payload.region, 'Region', [...REGIONS]) : '';
      if (region) query = query.eq('region', region);
      if (payload.q) {
        const q = text(payload.q, 'Search', 100).replace(/[^\p{L}\p{N}\s-]/gu, ' ').trim();
        if (q) query = query.or(`title.ilike.%${q}%,role.ilike.%${q}%,town.ilike.%${q}%,organization_name.ilike.%${q}%`);
      }
      const { data, error } = await query;
      if (error) throw error;
      const records = (data ?? []).map((row) => listingDto(row as Dict));
      return { records, nextCursor: records.length === pageSize ? String(offset + pageSize) : null, hasMore: records.length === pageSize, pageSize };
    }
    case 'getPublicInternshipDetail': {
      const listingId = uuid(payload.id, 'Listing ID');
      const pub = client(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'));
      const { data, error } = await pub.from('public_internship_listings').select('*').eq('id', listingId).maybeSingle();
      if (error) throw error;
      if (!data) fail(404, 'NOT_FOUND', 'This placement is not available.');
      return { record: listingDto(data as Dict) };
    }
    case 'getPublicContent': {
      const collection = text(payload.collection, 'Content type', 30);
      const entry = CONTENT_TABLES[collection];
      if (!entry) fail(400, 'INVALID_INPUT', 'Content type is not supported.');
      const { data, error } = await client(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY')).from(entry.table).select(entry.fields.join(',')).eq('status', 'published').order('created_at', { ascending: false }).limit(100);
      if (error) throw error;
      return { records: (data ?? []).map(camel) };
    }
    case 'getPublicSitePage': {
      const key = enumValue(payload.key, 'Page', [...SITE_KEYS]);
      const { data, error } = await client(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY')).from('public_site_pages').select('key,eyebrow,title,description,body,sections').eq('key', key).maybeSingle();
      if (error) throw error;
      return { page: data ? { ...asDict(camel(data)), ...flattenSiteData((data as Dict).sections) } : null };
    }
    case 'getPublicSiteSettings': {
      const { data, error } = await client(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY')).from('site_settings').select('data').eq('status', 'published').limit(1).maybeSingle();
      if (error) throw error;
      return { settings: data?.data ?? null };
    }
    case 'getPublicSiteImages': {
      if (!Array.isArray(payload.keys) || payload.keys.length > 500) fail(400, 'INVALID_INPUT', 'Provide up to 500 image slot keys.');
      const keys = [...new Set(payload.keys.map(publicImageSlotKey))];
      if (!keys.length) return { images: {}, collections: {} };
      const { data: assignments, error } = await service().from('website_image_assignments').select('slot_key,media_asset_id,alt_text').in('slot_key', keys).eq('status', 'published');
      if (error) throw error;
      const rows = (assignments ?? []) as Dict[];
      const assetIds = [...new Set(rows.map((row) => String(row.media_asset_id)))];
      const { data: assets, error: assetError } = assetIds.length
        ? await service().from('media_assets').select('id,object_key,content_type,media_kind,duration_seconds,category').in('id', assetIds).eq('status', 'published').eq('is_public', true).is('deleted_at', null).eq('storage_state', 'active')
        : { data: [], error: null };
      if (assetError) throw assetError;
      const assetMap = new Map((assets ?? []).map((asset) => [String((asset as Dict).id), asset as Dict]));
      const dynamicIds: Record<string, string[]> = { placement: [], institution: [], organization: [], template: [] };
      for (const row of rows) {
        const key = String(row.slot_key);
        const match = /^(placement|institution|organization|template):(.+)$/i.exec(key);
        if (match) dynamicIds[match[1].toLowerCase()].push(match[2]);
      }
      const activeTargets = new Set<string>();
      const targetQueries = [
        ['placement', 'internship_listings', 'published'], ['institution', 'institutions', 'verified'],
        ['organization', 'organizations', 'verified'], ['template', 'templates', 'published'],
      ] as const;
      for (const [kind, table, status] of targetQueries) {
        const ids = [...new Set(dynamicIds[kind])];
        if (!ids.length) continue;
        const { data, error: targetError } = await service().from(table).select('id').in('id', ids).eq('status', status);
        if (targetError) throw targetError;
        for (const target of data ?? []) activeTargets.add(`${kind}:${String((target as Dict).id).toLowerCase()}`);
      }
      const images: Dict = {};
      for (const row of rows) {
        const key = String(row.slot_key);
        const match = /^(placement|institution|organization|template):(.+)$/i.exec(key);
        if (match && !activeTargets.has(`${match[1].toLowerCase()}:${match[2].toLowerCase()}`)) continue;
        const asset = assetMap.get(String(row.media_asset_id));
        if (!asset || ['profile', 'evidence'].includes(String(asset.category))) continue;
        images[key] = { src: await signedDownloadUrl(r2Config(), String(asset.object_key), String(asset.content_type), 3600), altText: String(row.alt_text), contentType: String(asset.content_type), mediaKind: String(asset.media_kind ?? (String(asset.content_type).startsWith('video/') ? 'video' : 'image')), durationSeconds: asset.duration_seconds == null ? null : Number(asset.duration_seconds) };
      }
      const { data: mappings, error: mappingError } = await service().from('website_image_collection_mappings').select('slot_key,collection_id,auto_rotate,rotation_interval_ms').in('slot_key', keys).eq('active', true);
      if (mappingError) throw mappingError;
      const mappingRows = (mappings ?? []) as Dict[];
      const collectionIds = [...new Set(mappingRows.map((row) => String(row.collection_id)))];
      const { data: collections, error: collectionError } = collectionIds.length
        ? await service().from('media_collections').select('id,key,name,description,sort_order').in('id', collectionIds).eq('active', true)
        : { data: [], error: null };
      if (collectionError) throw collectionError;
      const activeCollections = new Map((collections ?? []).map((row) => [String((row as Dict).id), row as Dict]));
      const { data: members, error: memberError } = collectionIds.length
        ? await service().from('media_collection_assets').select('collection_id,media_asset_id,sort_order').in('collection_id', collectionIds).eq('active', true).order('sort_order')
        : { data: [], error: null };
      if (memberError) throw memberError;
      const memberRows = (members ?? []) as Dict[];
      const collectionAssetIds = [...new Set(memberRows.map((row) => String(row.media_asset_id)))];
      const { data: collectionAssets, error: collectionAssetError } = collectionAssetIds.length
        ? await service().from('media_assets').select('id,object_key,content_type,media_kind,duration_seconds,category,alt_text').in('id', collectionAssetIds).eq('status', 'published').eq('is_public', true).is('deleted_at', null).eq('storage_state', 'active')
        : { data: [], error: null };
      if (collectionAssetError) throw collectionAssetError;
      const collectionAssetMap = new Map((collectionAssets ?? []).map((asset) => [String((asset as Dict).id), asset as Dict]));
      const collectionsBySlot: Dict = {};
      for (const mapping of mappingRows) {
        const collection = activeCollections.get(String(mapping.collection_id));
        if (!collection) continue;
        const items: Dict[] = [];
        for (const member of memberRows.filter((candidate) => String(candidate.collection_id) === String(mapping.collection_id))) {
          const asset = collectionAssetMap.get(String(member.media_asset_id));
          if (!asset || ['profile', 'evidence'].includes(String(asset.category))) continue;
          items.push({ src: await signedDownloadUrl(r2Config(), String(asset.object_key), String(asset.content_type), 3600), altText: String(asset.alt_text ?? ''), contentType: String(asset.content_type), mediaKind: String(asset.media_kind ?? (String(asset.content_type).startsWith('video/') ? 'video' : 'image')), durationSeconds: asset.duration_seconds == null ? null : Number(asset.duration_seconds), sortOrder: Number(member.sort_order) });
        }
        if (items.length) collectionsBySlot[String(mapping.slot_key)] = { key: String(collection.key), name: String(collection.name), description: collection.description == null ? null : String(collection.description), autoRotate: mapping.auto_rotate === true, rotationIntervalMs: Number(mapping.rotation_interval_ms), items };
      }
      return { images, collections: collectionsBySlot };
    }
    case 'getPublicOrganizations': {
      // Resolve the directory projection server-side. The public view remains
      // available for direct public listing reads, but this endpoint must not
      // depend on the caller's base-table grants/RLS state for its verified
      // directory rows or placement counts.
      let query = service().from('organizations').select('id,name,type,industry,town,region,address,website,description').eq('status', 'verified').order('name').limit(300);
      const q = payload.q ? text(payload.q, 'Search', 100).replace(/[^\p{L}\p{N}\s-]/gu, ' ').trim() : '';
      if (q) query = query.or(`name.ilike.%${q}%,town.ilike.%${q}%,region.ilike.%${q}%,industry.ilike.%${q}%`);
      if (payload.region) query = query.eq('region', enumValue(payload.region, 'Region', [...REGIONS]));
      const { data, error } = await query; if (error) throw error;
      const rows = (data ?? []) as Dict[]; const ids = rows.map((row) => String(row.id));
      const listings = ids.length ? await service().from('internship_listings').select('organization_id').in('organization_id', ids).eq('status', 'published') : { data: [], error: null };
      if (listings.error) throw listings.error; const counts = new Map<string, number>(); for (const row of (listings.data ?? []) as Dict[]) counts.set(String(row.organization_id), (counts.get(String(row.organization_id)) ?? 0) + 1);
      const media = ids.length ? await service().from('organization_media').select('organization_id,kind,object_key,content_type').in('organization_id', ids).eq('active', true) : { data: [], error: null }; if (media.error) throw media.error;
      const images = new Map<string, Dict>(); for (const row of (media.data ?? []) as Dict[]) { const key = `${row.organization_id}:${row.kind}Url`; images.set(key, await signedDownloadUrl(r2Config(), String(row.object_key), String(row.content_type), 300)); }
      return { records: rows.map((row) => ({ ...asDict(camel(row)), verified: true, placementCount: counts.get(String(row.id)) ?? 0, logoUrl: images.get(`${row.id}:logoUrl`) })) };
    }
    case 'getPublicOrganizationDetail': {
      const id = uuid(payload.id, 'Organisation ID'); const pub = service();
      const { data, error } = await pub.from('public_organizations').select('*').eq('id', id).maybeSingle(); if (error) throw error; if (!data) fail(404, 'NOT_FOUND', 'This organisation profile is not available.');
      const listings = await pub.from('public_internship_listings').select('*').eq('organization_id', id).order('published_at', { ascending: false }).limit(100); if (listings.error) throw listings.error;
      const media = await service().from('organization_media').select('kind,object_key,content_type').eq('organization_id', id).eq('active', true); if (media.error) throw media.error;
      const images: Dict = {}; for (const row of (media.data ?? []) as Dict[]) images[String(row.kind) + 'Url'] = await signedDownloadUrl(r2Config(), String(row.object_key), String(row.content_type), 300);
      return { organization: { ...asDict(camel(data)), ...images }, listings: (listings.data ?? []).map((row) => listingDto(row as Dict)) };
    }
    case 'getPublicInstitutionDetail': {
      const id = uuid(payload.id, 'Institution ID'); const pub = service();
      const { data, error } = await pub.from('public_institutions').select('*').eq('id', id).maybeSingle(); if (error) throw error; if (!data) fail(404, 'NOT_FOUND', 'This institution profile is not available.');
      const listings = await pub.from('public_internship_listings').select('*').eq('institution_id', id).order('published_at', { ascending: false }).limit(100); if (listings.error && listings.error.code !== '42703') throw listings.error;
      const media = await service().from('institution_media').select('kind,object_key,content_type').eq('institution_id', id).eq('active', true); if (media.error) throw media.error;
      const images: Dict = {}; for (const row of (media.data ?? []) as Dict[]) images[String(row.kind) + 'Url'] = await signedDownloadUrl(r2Config(), String(row.object_key), String(row.content_type), 300);
      return { institution: { ...asDict(camel(data)), ...images }, listings: (listings.data ?? []).map((row) => listingDto(row as Dict)) };
    }
    case 'getPublicInstitutions': {
      const db = service();
      const [{ data, error }, { data: listings, error: listingsError }, { data: organizations, error: organizationsError }] = await Promise.all([
        db.from('institutions').select('id,name,type,industry,town,region,address,website,description').eq('status', 'verified').order('name').limit(300),
        db.from('internship_listings').select('institution_id,organization_id').not('institution_id', 'is', null).eq('status', 'published').limit(2000),
        db.from('organizations').select('id').eq('status', 'verified'),
      ]);
      if (error) throw error;
      if (listingsError) throw listingsError;
      if (organizationsError) throw organizationsError;
      const counts = new Map<string, number>();
      const verifiedOrganizationIds = new Set((organizations ?? []).map((row) => String((row as Dict).id)));
      for (const row of listings ?? []) { const institutionId = (row as Dict).institution_id; const organizationId = (row as Dict).organization_id; if (institutionId && verifiedOrganizationIds.has(String(organizationId))) counts.set(String(institutionId), (counts.get(String(institutionId)) ?? 0) + 1); }
      const ids = (data ?? []).map((row) => String((row as Dict).id)); const media = ids.length ? await service().from('institution_media').select('institution_id,kind,object_key,content_type').in('institution_id', ids).eq('active', true) : { data: [], error: null }; if (media.error) throw media.error; const logos = new Map<string, string>(); for (const row of (media.data ?? []) as Dict[]) if (row.kind === 'logo') logos.set(String(row.institution_id), await signedDownloadUrl(r2Config(), String(row.object_key), String(row.content_type), 300));
      return { records: (data ?? []).map((row) => ({ ...asDict(camel(row)), verified: true, placementCount: counts.get(String((row as Dict).id)) ?? 0, logoUrl: logos.get(String((row as Dict).id)) })) };
    }
    case 'getPublicInsights': {
      const now = Date.now();
      if (publicInsightsCache && publicInsightsCache.expiresAt > now) return publicInsightsCache.data;
      if (!publicInsightsInFlight) {
        publicInsightsInFlight = (async () => {
          const { data, error } = await client(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY')).from('public_internship_listings').select('id,slots_available,region,district,discipline,institution_name,published_at').limit(5000);
          if (error) throw error;
          const rows = (data ?? []) as Dict[];
          const counts = (key: string) => {
            const map = new Map<string, number>();
            for (const row of rows) { const label = String(row[key] ?? '').trim(); if (label) map.set(label, (map.get(label) ?? 0) + 1); }
            return [...map].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
          };
          const months = new Map<string, number>();
          for (const row of rows) { const date = new Date(String(row.published_at ?? '')); if (!Number.isNaN(date.getTime())) { const key = date.toISOString().slice(0, 7); months.set(key, (months.get(key) ?? 0) + 1); } }
          return { totals: { placements: rows.length, slots: rows.reduce((sum, row) => sum + Number(row.slots_available ?? 0), 0), regions: new Set(rows.map((row) => row.region)).size }, byRegion: counts('region'), byDistrict: counts('district'), byDiscipline: counts('discipline'), byInstitution: counts('institution_name'), trends: [...months].sort(([a], [b]) => a.localeCompare(b)).map(([label, count]) => ({ label, count })) };
        })().then((data) => { publicInsightsCache = { data, expiresAt: Date.now() + 5 * 60_000 }; return data; }).finally(() => { publicInsightsInFlight = null; });
      }
      return await publicInsightsInFlight;
    }
    case 'getPublicStudentDirectory': {
      // The projection view is the public boundary. Read it with the service
      // role so anonymous directory access does not depend on base-table
      // grants for public.profiles.
      let query = service().from('public_student_profiles').select('*').order('display_name').limit(200);
      if (payload.region) query = query.eq('region', enumValue(payload.region, 'Region', [...REGIONS]));
      const q = payload.q ? text(payload.q, 'Search', 100).replace(/[^\p{L}\p{N}\s-]/gu, ' ').trim() : '';
      if (q) query = query.or(`display_name.ilike.%${q}%,course.ilike.%${q}%,institution_name.ilike.%${q}%,town.ilike.%${q}%,skills_and_interests.ilike.%${q}%`);
      const { data, error } = await query;
      if (error) throw error;
      const rows = (data ?? []) as Dict[];
      const ids = rows.map((row) => String(row.id));
      const pictures = ids.length ? await service().from('profile_files').select('profile_id,object_key,content_type').eq('kind', 'profilePicture').eq('active', true).in('profile_id', ids) : { data: [], error: null };
      if (pictures.error) throw pictures.error;
      const visibilityRows = ids.length ? await service().from('profiles').select('id,directory_visibility').in('id', ids) : { data: [], error: null };
      if (visibilityRows.error) throw visibilityRows.error;
      const visibilityMap = new Map((visibilityRows.data ?? []).map((row) => [String((row as Dict).id), asDict((row as Dict).directory_visibility)]));
      const pictureMap = new Map((pictures.data ?? []).map((row) => [String((row as Dict).profile_id), row as Dict]));
      const records = await Promise.all(rows.map(async (row) => {
        const skills = String(row.skills_and_interests ?? '').split(/[;,\n]/).map((part) => part.trim()).filter(Boolean).slice(0, 20);
        const picture = visibilityMap.get(String(row.id))?.profilePicture !== false ? pictureMap.get(String(row.id)) : undefined;
        return { ...asDict(camel(row)), name: row.display_name, skills, profilePictureUrl: picture ? await signedDownloadUrl(r2Config(), String(picture.object_key), String(picture.content_type), 300) : null };
      }));
      return { records };
    }
    case 'getPublicStudentProfile': {
      const id = uuid(payload.id, 'Student ID');
      const { data, error } = await service().from('public_student_profiles').select('*').eq('id', id).maybeSingle();
      if (error) throw error;
      if (!data) fail(404, 'NOT_FOUND', 'This student profile is not publicly available.');
      const visibility = await service().from('profiles').select('directory_visibility').eq('id', id).maybeSingle();
      if (visibility.error) throw visibility.error;
      const picture = asDict(visibility.data?.directory_visibility).profilePicture === false ? { data: null, error: null } : await service().from('profile_files').select('object_key,content_type').eq('profile_id', id).eq('kind', 'profilePicture').eq('active', true).maybeSingle();
      if (picture.error) throw picture.error;
      const p = picture.data as Dict | null;
      return { profile: { ...asDict(camel(data)), name: (data as Dict).display_name, profilePictureUrl: p ? await signedDownloadUrl(r2Config(), String(p.object_key), String(p.content_type), 300) : null } };
    }
    case 'subscribeWeeklyPlacementEmail': {
      const address = email(payload.email); const subscriberName = text(payload.name ?? '', 'Name', 160, false) || null;
      const now = new Date(); const nowIso = now.toISOString();
      const { data: suppression, error: suppressionError } = await service().from('email_suppressions').select('id').eq('email', address).eq('active', true).limit(1).maybeSingle();
      if (suppressionError) throw suppressionError; if (suppression) return { confirmationRequired: true };
      const token = randomToken(32); const tokenHash = await sha256Hex(token); const unsubscribeToken = await deterministicUnsubscribeToken(address); const unsubscribeHash = await sha256Hex(unsubscribeToken);
      const { data: current, error: currentError } = await service().from('weekly_email_subscriptions').select('status,double_opt_in_status').eq('email', address).maybeSingle();
      if (currentError) throw currentError;
      if (!(current?.status === 'active' && current?.double_opt_in_status === 'confirmed')) {
        const subscription = await service().from('weekly_email_subscriptions').upsert({ email: address, subscriber_name: subscriberName, status: 'pending_confirmation', double_opt_in_status: 'pending_confirmation', consent_at: nowIso, consent_version: 'weekly-placement-signup-v2', source: 'website', confirmation_requested_at: nowIso, confirmation_expires_at: new Date(now.getTime() + 72 * 60 * 60 * 1000).toISOString(), confirmation_token_hash: tokenHash, unsubscribe_token_hash: unsubscribeHash, unsubscribed_at: null }, { onConflict: 'email' }).select('email').single();
        if (subscription.error) throw subscription.error;
        const events = await service().from('newsletter_subscription_events').insert([{ email: address, event_type: 'consent_given', source: 'website', consent_version: 'weekly-placement-signup-v2' }, { email: address, event_type: 'confirmation_requested', source: 'website', consent_version: 'weekly-placement-signup-v2' }]); if (events.error) throw events.error;
        const confirmationUrl = `${publicAppUrl()}/newsletter/confirm?email=${encodeURIComponent(address)}&token=${encodeURIComponent(token)}`;
        const greeting = subscriberName ? `Hello ${subscriberName},` : 'Hello,';
        const sent = await sendBrevoEmail({ to: [{ email: address, name: subscriberName ?? undefined }], subject: 'Confirm your InternshipNode newsletter subscription', textContent: `${greeting}\n\nConfirm your subscription to receive weekly placement updates: ${confirmationUrl}\n\nThis link expires in 72 hours.`, htmlContent: `<p>${escapeHtml(greeting)}</p><p>Confirm your subscription to receive weekly placement updates.</p><p><a href="${escapeHtml(confirmationUrl)}">Confirm subscription</a></p><p>This link expires in 72 hours.</p>`, tags: ['internshipnodes', 'newsletter', 'confirmation'] });
        if (!sent.accepted) fail(503, 'EMAIL_PROVIDER_UNAVAILABLE', 'We recorded the request but could not send the confirmation email. Please try again later.');
      }
      return { confirmationRequired: true };
    }
    case 'confirmWeeklyPlacementEmail': {
      const address = email(payload.email);
      const token = text(payload.token, 'Confirmation token', 256);
      if (!/^[A-Za-z0-9_-]{32,256}$/.test(token)) fail(400, 'INVALID_CONFIRMATION', 'This confirmation link is invalid or expired.');
      const tokenHash = await sha256Hex(token);
      const now = new Date().toISOString();
      const { data: suppression, error: suppressionError } = await service().from('email_suppressions').select('id').eq('email', address).eq('active', true).limit(1).maybeSingle();
      if (suppressionError) throw suppressionError;
      if (suppression) fail(400, 'INVALID_CONFIRMATION', 'This confirmation link is invalid or expired.');
      const { data: pending, error: pendingError } = await service().from('weekly_email_subscriptions').select('email,consent_version').eq('email', address).eq('status', 'pending_confirmation').eq('double_opt_in_status', 'pending_confirmation').eq('confirmation_token_hash', tokenHash).gt('confirmation_expires_at', now).maybeSingle();
      if (pendingError) throw pendingError;
      if (!pending) fail(400, 'INVALID_CONFIRMATION', 'This confirmation link is invalid or expired.');
      const confirmed = await service().from('weekly_email_subscriptions').update({ status: 'active', double_opt_in_status: 'confirmed', confirmed_at: now, confirmation_token_hash: null, confirmation_expires_at: null }).eq('email', address).eq('status', 'pending_confirmation').eq('double_opt_in_status', 'pending_confirmation').eq('confirmation_token_hash', tokenHash).gt('confirmation_expires_at', now).select('email').maybeSingle();
      if (confirmed.error) throw confirmed.error;
      if (!confirmed.data) fail(400, 'INVALID_CONFIRMATION', 'This confirmation link is invalid or expired.');
      const event = await service().from('newsletter_subscription_events').insert({ email: address, event_type: 'confirmed', source: 'double_opt_in', consent_version: pending.consent_version ?? null });
      if (event.error) throw event.error;
      return { confirmed: true };
    }
    case 'unsubscribeWeeklyPlacementEmail': {
      const address = email(payload.email);
      const token = text(payload.token, 'Unsubscribe token', 256);
      if (!/^[A-Za-z0-9_-]{32,256}$/.test(token)) return { unsubscribed: true };
      const tokenHash = await sha256Hex(token);
      const deterministicHash = await sha256Hex(await deterministicUnsubscribeToken(address));
      const { data: current, error: currentError } = await service().from('weekly_email_subscriptions').select('double_opt_in_status,consent_version').eq('email', address).in('unsubscribe_token_hash', [tokenHash, deterministicHash]).maybeSingle();
      if (currentError) throw currentError;
      if (!current) return { unsubscribed: true };
      const now = new Date().toISOString();
      const nextOptInStatus = current.double_opt_in_status === 'pending_confirmation' ? 'expired' : current.double_opt_in_status;
      const update = await service().from('weekly_email_subscriptions').update({ status: 'unsubscribed', double_opt_in_status: nextOptInStatus, unsubscribed_at: now, confirmation_token_hash: null, confirmation_expires_at: null, unsubscribe_token_hash: null }).eq('email', address).in('unsubscribe_token_hash', [tokenHash, deterministicHash]).select('email').maybeSingle();
      if (update.error) throw update.error;
      if (!update.data) return { unsubscribed: true };
      const event = await service().from('newsletter_subscription_events').insert({ email: address, event_type: 'unsubscribed', source: 'public_unsubscribe', consent_version: current.consent_version ?? null });
      if (event.error) throw event.error;
      return { unsubscribed: true };
    }
    case 'submitEnquiry': {
      const kind = enumValue(payload.kind, 'Enquiry type', ['contact', 'partnership', 'support', 'other']);
      const record = { kind, name: text(payload.name, 'Name', 160), email: email(payload.email), institution: text(payload.institution, 'Institution', 180, false) || null, town: text(payload.town, 'Town', 100, false) || null, interest: text(payload.interest, 'Interest', 200, false) || null, message: text(payload.message, 'Message', 5000) };
      const { data, error } = await client(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY')).from('enquiries').insert(record).select('id').single();
      if (error) throw error;
      return { id: data.id };
    }
    case 'submitContentReport': {
      const targetType = enumValue(payload.targetType, 'Content type', ['internship', 'organization', 'institution', 'content']);
      const record = { target_type: targetType, target_id: uuid(payload.targetId, 'Content ID'), reason: text(payload.reason, 'Reason', 160), details: text(payload.details, 'Details', 3000, false) || null, reporter_id: actor?.id ?? null, reporter_email: actor ? actor.email : (payload.email ? email(payload.email) : null) };
      const { data, error } = await client(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), actor ? requestToken(ctx) : undefined).from('content_reports').insert(record).select('id').single();
      if (error) throw error;
      return { id: data.id };
    }
    case 'getMyDashboard': {
      active();
      const applications = actor!.profile.role === 'student' ? await db!.from('applications').select('id,internship_id,status,submitted_at,reviewed_at,decision_note').eq('student_id', actor!.id).order('submitted_at', { ascending: false }).limit(100) : { data: [], error: null };
      if (applications.error) throw applications.error;
      const ids = [...new Set((applications.data ?? []).map((row) => String((row as Dict).internship_id)))];
      const listings = ids.length ? await db!.from('public_internship_listings').select('*').in('id', ids) : { data: [], error: null };
      if (listings.error) throw listings.error;
      const listById = new Map((listings.data ?? []).map((row) => [String((row as Dict).id), listingDto(row as Dict)]));
      const mappedApplications = (applications.data ?? []).map((row) => {
        const app = row as Dict; const listing = listById.get(String(app.internship_id));
        return { id: app.id, internshipId: app.internship_id, status: app.status, submittedAt: app.submitted_at, createdAt: app.submitted_at, reviewedAt: app.reviewed_at, decisionNote: app.decision_note, internshipTitle: listing?.title ?? '', host: listing?.host ?? '' };
      });
      let placementQuery = db!.from('placements').select('id,student_id,internship_id,supervisor_id,institution_id,start_date,end_date,status,assigned_at').order('assigned_at', { ascending: false }).limit(100);
      if (actor!.profile.role === 'student') placementQuery = placementQuery.eq('student_id', actor!.id);
      else if (actor!.profile.role === 'hostSupervisor') placementQuery = placementQuery.eq('supervisor_id', actor!.id);
      else if (actor!.profile.role === 'universityCoordinator') placementQuery = placementQuery.eq('institution_id', actor!.profile.institution_id);
      else placementQuery = placementQuery.limit(0);
      const [{ data: placementRows, error: placementError }, { data: notifications, error: notificationError }] = await Promise.all([
        placementQuery,
        db!.from('notifications').select('id,type,title,message,href,read_at,created_at').eq('recipient_id', actor!.id).order('created_at', { ascending: false }).limit(10),
      ]);
      if (placementError) throw placementError; if (notificationError) throw notificationError;
      const placed = (placementRows ?? []) as Dict[];
      const placedListingIds = [...new Set(placed.map((row) => String(row.internship_id)))];
      const { data: placedListings, error: placedListingError } = placedListingIds.length ? await service().from('internship_listings').select('id,title,role,organization_id').in('id', placedListingIds) : { data: [], error: null };
      if (placedListingError) throw placedListingError;
      const placedListingMap = new Map((placedListings ?? []).map((row) => [String((row as Dict).id), row as Dict]));
      const orgIds = [...new Set((placedListings ?? []).map((row) => String((row as Dict).organization_id)).filter(Boolean))];
      const { data: orgRows, error: orgError } = orgIds.length ? await service().from('organizations').select('id,name').in('id', orgIds) : { data: [], error: null };
      if (orgError) throw orgError;
      const orgMap = new Map((orgRows ?? []).map((row) => [String((row as Dict).id), (row as Dict).name]));
      const mappedPlacements = placed.map((row) => { const listing = placedListingMap.get(String(row.internship_id)) ?? {}; return { id: row.id, studentUid: row.student_id, supervisorUid: row.supervisor_id, institutionId: row.institution_id, internshipId: row.internship_id, internshipTitle: listing.title ?? listing.role ?? '', host: orgMap.get(String(listing.organization_id)) ?? '', status: row.status, startDate: row.start_date, endDate: row.end_date, createdAt: row.assigned_at }; });
      return { profile: profileDto(actor!.profile), applications: mappedApplications, placements: mappedPlacements, notifications: (notifications ?? []).map((row) => ({ ...asDict(camel(row)), read: Boolean((row as Dict).read_at) })) };
    }
    case 'getMyApplicationDetails': {
      active('student');
      const applicationId = uuid(payload.applicationId, 'Application ID');
      const { data: application, error } = await db!.from('applications').select('id,internship_id,status,submitted_at,reviewed_at,decision_note').eq('id', applicationId).eq('student_id', actor!.id).maybeSingle();
      if (error) throw error;
      if (!application) fail(404, 'NOT_FOUND', 'This application is not available.');
      const { data: listing, error: listingError } = await db!.from('public_internship_listings').select('*').eq('id', application.internship_id).maybeSingle();
      if (listingError) throw listingError;
      const placement = listing ? listingDto(listing as Dict) : null;
      return { application: { id: application.id, internshipId: application.internship_id, status: application.status, submittedAt: application.submitted_at, reviewedAt: application.reviewed_at, decisionNote: application.decision_note, placement } };
    }
    case 'getMySavedPlacements': {
      active('student');
      const { data: saved, error } = await db!.from('student_saved_placements').select('internship_id,created_at').eq('student_id', actor!.id).order('created_at', { ascending: false }).limit(200);
      if (error) throw error;
      const ids = (saved ?? []).map((row) => String(row.internship_id));
      const { data: listings, error: listingsError } = ids.length
        ? await db!.from('public_internship_listings').select('*').in('id', ids)
        : { data: [], error: null };
      if (listingsError) throw listingsError;
      const listingById = new Map((listings ?? []).map((row) => [String((row as Dict).id), listingDto(row as Dict)]));
      return { records: (saved ?? []).map((row) => ({ internshipId: row.internship_id, createdAt: row.created_at, listing: listingById.get(String(row.internship_id)) ?? null })) };
    }
    case 'saveMyPlacement': {
      active('student');
      const internshipId = uuid(payload.internshipId, 'Placement ID');
      const existing = await db!.from('student_saved_placements').select('internship_id').eq('student_id', actor!.id).eq('internship_id', internshipId).maybeSingle();
      if (existing.error) throw existing.error;
      if (existing.data) return { saved: true, internshipId };
      const { error } = await db!.from('student_saved_placements').insert({ internship_id: internshipId });
      if (error?.code === '23505') return { saved: true, internshipId };
      if (error) throw error;
      return { saved: true, internshipId };
    }
    case 'removeMySavedPlacement': {
      active('student');
      const internshipId = uuid(payload.internshipId, 'Placement ID');
      const { data, error } = await db!.from('student_saved_placements').delete().eq('student_id', actor!.id).eq('internship_id', internshipId).select('internship_id').maybeSingle();
      if (error) throw error;
      return { removed: Boolean(data), internshipId };
    }
    case 'getMyCvDocuments': {
      active('student');
      const { data, error } = await db!.from('student_cv_documents').select('id,title,status,created_at,updated_at').eq('student_id', actor!.id).order('updated_at', { ascending: false }).limit(200);
      if (error) throw error;
      return { documents: ((data ?? []) as Dict[]).map(cvDocumentDto) };
    }
    case 'getMyCvDocument': {
      active('student');
      const cvId = uuid(payload.cvId, 'CV document ID');
      const { data, error } = await db!.from('student_cv_documents').select('id,title,status,content,created_at,updated_at').eq('id', cvId).eq('student_id', actor!.id).maybeSingle();
      if (error) throw error;
      if (!data) fail(404, 'NOT_FOUND', 'This CV document is not available.');
      return { document: cvDocumentDetailDto(data as Dict) };
    }
    case 'createMyCvDocument': {
      active('student');
      const title = text(payload.title, 'CV name', 120);
      if (payload.includeProfileDetails !== undefined && typeof payload.includeProfileDetails !== 'boolean') fail(400, 'INVALID_INPUT', 'Profile-copy preference must be a boolean.');
      const content = starterCvContent(actor!.profile, actor!.email, payload.includeProfileDetails !== false);
      const { data, error } = await db!.from('student_cv_documents').insert({ title, content }).select('id,title,status,created_at,updated_at').single();
      if (error) throw error;
      return { document: cvDocumentDto(data as Dict) };
    }
    case 'updateMyCvDocumentContent': {
      active('student');
      const cvId = uuid(payload.cvId, 'CV document ID');
      const content = validatedCvContent(payload.content);
      const expectedUpdatedAt = payload.expectedUpdatedAt === undefined ? undefined : text(payload.expectedUpdatedAt, 'Expected CV update time', 80);
      let query = db!.from('student_cv_documents').update({ content }).eq('id', cvId).eq('student_id', actor!.id);
      if (expectedUpdatedAt) query = query.eq('updated_at', expectedUpdatedAt);
      const { data, error } = await query.select('id,title,status,content,created_at,updated_at').maybeSingle();
      if (error) throw error;
      if (!data && expectedUpdatedAt) fail(409, 'CV_REVISION_CONFLICT', 'This CV changed in another tab or device. Reload the latest version before saving again.');
      if (!data) fail(404, 'NOT_FOUND', 'This CV document is not available.');
      return { document: cvDocumentDetailDto(data as Dict) };
    }
    case 'renameMyCvDocument': {
      active('student');
      const cvId = uuid(payload.cvId, 'CV document ID');
      const title = text(payload.title, 'CV name', 120);
      const { data, error } = await db!.from('student_cv_documents').update({ title }).eq('id', cvId).eq('student_id', actor!.id).select('id,title,status,created_at,updated_at').maybeSingle();
      if (error) throw error;
      if (!data) fail(404, 'NOT_FOUND', 'This CV document is not available.');
      return { document: cvDocumentDto(data as Dict) };
    }
    case 'duplicateMyCvDocument': {
      active('student');
      const cvId = uuid(payload.cvId, 'CV document ID');
      const source = await db!.from('student_cv_documents').select('title,content').eq('id', cvId).eq('student_id', actor!.id).maybeSingle();
      if (source.error) throw source.error;
      if (!source.data) fail(404, 'NOT_FOUND', 'This CV document is not available.');
      const copySuffix = ' (copy)';
      const title = `${String(source.data.title).slice(0, 120 - copySuffix.length).trimEnd()}${copySuffix}`;
      const { data, error } = await db!.from('student_cv_documents').insert({ title, content: source.data.content }).select('id,title,status,created_at,updated_at').single();
      if (error) throw error;
      return { document: cvDocumentDto(data as Dict) };
    }
    case 'deleteMyCvDocument': {
      active('student');
      const cvId = uuid(payload.cvId, 'CV document ID');
      const { data, error } = await db!.from('student_cv_documents').delete().eq('id', cvId).eq('student_id', actor!.id).select('id').maybeSingle();
      if (error) throw error;
      if (!data) fail(404, 'NOT_FOUND', 'This CV document is not available.');
      return { deleted: true };
    }
    case 'submitApplication': {
      active('student');
      const internshipId = uuid(payload.internshipId, 'Placement ID');
      const { data, error } = await db!.rpc('apply_for_listing', { p_internship_id: internshipId });
      if (error) throw error;
      return { id: typeof data === 'string' ? data : asDict(data).id };
    }
    case 'withdrawApplication': {
      active('student');
      const applicationId = uuid(payload.applicationId, 'Application ID');
      const { error } = await db!.rpc('withdraw_application', { p_application_id: applicationId });
      if (error) throw error;
      return { id: applicationId, status: 'withdrawn' };
    }
    case 'getMyOrganizationProfile': {
      active('hostSupervisor'); const organizationId = actor!.profile.organization_id; if (!organizationId) fail(403, 'AFFILIATION_REQUIRED', 'Your account must be linked to an organisation.');
      const org = await service().from('organizations').select('id,name,type,industry,town,region,address,website,description,official_phone,contact_email,status,registration_number').eq('id', organizationId).maybeSingle(); if (org.error) throw org.error; if (!org.data) fail(404, 'NOT_FOUND', 'Your organisation profile is unavailable.');
      const media = await service().from('organization_media').select('kind,object_key,content_type').eq('organization_id', organizationId).eq('active', true); if (media.error) throw media.error;
      const images: Dict = {}; for (const row of (media.data ?? []) as Dict[]) images[String(row.kind) + 'Url'] = await signedDownloadUrl(r2Config(), String(row.object_key), String(row.content_type), 300);
      return { organization: { ...asDict(camel(org.data)), ...images } };
    }
    case 'updateMyOrganizationProfile': {
      active('hostSupervisor'); const organizationId = actor!.profile.organization_id; if (!organizationId) fail(403, 'AFFILIATION_REQUIRED', 'Your account must be linked to an organisation.');
      const values = object(payload.data, 'Organisation profile'); const allowed: Record<string, string> = { name: 'name', type: 'type', industry: 'industry', town: 'town', region: 'region', address: 'address', website: 'website', description: 'description', officialPhone: 'official_phone', contactEmail: 'contact_email' }; const patch: Dict = {};
      for (const [key, value] of Object.entries(values)) { if (!Object.hasOwn(allowed, key)) fail(400, 'INVALID_INPUT', `Organisation field ${key} is not editable.`); patch[allowed[key]] = value; }
      const lengths: Record<string, number> = { name: 180, type: 80, industry: 120, town: 100, region: 20, address: 300, website: 400, description: 3000, official_phone: 40, contact_email: 320 };
      for (const [column, max] of Object.entries(lengths)) if (Object.hasOwn(patch, column)) patch[column] = text(patch[column], column.replaceAll('_', ' '), max, column === 'name') || null;
      if (patch.region && !REGIONS.has(String(patch.region))) fail(400, 'INVALID_INPUT', 'Region is invalid.');
      if (patch.website && !/^https:\/\//i.test(String(patch.website))) fail(400, 'INVALID_INPUT', 'Organisation website must use HTTPS.');
      if (patch.contact_email) patch.contact_email = email(patch.contact_email, 'Contact email');
      const { data, error } = await service().from('organizations').update(patch).eq('id', organizationId).select('id,name,type,industry,town,region,address,website,description,official_phone,contact_email,status,registration_number').single(); if (error) throw error;
      await audit(ctx, 'organization_profile_updated', 'organization', organizationId, null, { fields: Object.keys(patch) }); return { organization: camel(data) };
    }
    case 'createOrganizationImageUpload': {
      active('hostSupervisor'); const organizationId = actor!.profile.organization_id; if (!organizationId) fail(403, 'AFFILIATION_REQUIRED', 'Your account must be linked to an organisation.'); const kind = enumValue(payload.kind, 'Image kind', ['logo', 'cover']); const file = fileValidation('profilePicture', payload.fileName, payload.contentType, payload.size); const key = `media/organizations/${organizationId}/${kind}/${crypto.randomUUID()}${file.extension}`; const uploadUrl = await signedUploadUrl(r2Config(), key, file.contentType); return { uploadUrl, path: key, kind, contentType: file.contentType, size: file.size, expiresIn: 300 };
    }
    case 'completeOrganizationImageUpload': {
      active('hostSupervisor'); const organizationId = actor!.profile.organization_id; if (!organizationId) fail(403, 'AFFILIATION_REQUIRED', 'Your account must be linked to an organisation.'); const kind = enumValue(payload.kind, 'Image kind', ['logo', 'cover']); const file = fileValidation('profilePicture', payload.fileName, payload.contentType, payload.size); const key = assertR2Key(payload.path, `media/organizations/${organizationId}/${kind}`, file.extension); await verifyUploadedObject(r2Config(), key, file, true); const current = await service().from('organization_media').select('id,object_key').eq('organization_id', organizationId).eq('kind', kind).eq('active', true).maybeSingle(); if (current.error) throw current.error; if (current.data) { await deleteObject(r2Config(), String((current.data as Dict).object_key)); await service().from('organization_media').update({ active: false }).eq('id', String((current.data as Dict).id)); } const { data, error } = await service().from('organization_media').insert({ organization_id: organizationId, kind, object_key: key, content_type: file.contentType, size_bytes: file.size, active: true }).select('id,kind').single(); if (error) throw error; await audit(ctx, 'organization_image_uploaded', 'organization', organizationId, null, { kind }); return { id: data.id, kind };
    }
    case 'removeOrganizationImage': {
      active('hostSupervisor'); const organizationId = actor!.profile.organization_id; if (!organizationId) fail(403, 'AFFILIATION_REQUIRED', 'Your account must be linked to an organisation.'); const kind = enumValue(payload.kind, 'Image kind', ['logo', 'cover']); const current = await service().from('organization_media').select('id,object_key').eq('organization_id', organizationId).eq('kind', kind).eq('active', true).maybeSingle(); if (current.error) throw current.error; if (!current.data) return { removed: false, kind }; await deleteObject(r2Config(), String((current.data as Dict).object_key)); const { error } = await service().from('organization_media').update({ active: false }).eq('id', String((current.data as Dict).id)); if (error) throw error; await audit(ctx, 'organization_image_removed', 'organization', organizationId, null, { kind }); return { removed: true, kind };
    }
    case 'getMyLogbookWorkspace': {
      active();
      const role = String(actor!.profile.role);
      if (!['student', 'hostSupervisor', 'universityCoordinator'].includes(role)) return { role: actor!.profile.role, placements: [], entries: [], dailyRecords: [], attendance: [], weeklyReports: [], affiliation: null };
      const workspaceDb = role === 'student' ? db! : service();
      let placementsQuery = workspaceDb.from('placements').select('*').order('assigned_at', { ascending: false }).limit(100);
      if (role === 'student') placementsQuery = placementsQuery.eq('student_id', actor!.id);
      else if (role === 'hostSupervisor') placementsQuery = placementsQuery.eq('supervisor_id', actor!.id);
      else {
        if (!actor!.profile.institution_id) fail(403, 'AFFILIATION_REQUIRED', 'Your account is not linked to an institution.');
        const institution = await service().from('institutions').select('id,name,status,town,region,contact_email').eq('id', actor!.profile.institution_id).maybeSingle();
        if (institution.error) throw institution.error;
        if (institution.data?.status !== 'verified') fail(403, 'AFFILIATION_REQUIRED', 'Coordinator access requires a verified institution.');
        placementsQuery = placementsQuery.eq('institution_id', actor!.profile.institution_id);
      }
      const { data: placementsData, error } = await placementsQuery;
      if (error) throw error;
      const placements = (placementsData ?? []) as Dict[];
      const placementIds = placements.map((row) => String(row.id));
      const studentIdsForScope = [...new Set(placements.map((row) => String(row.student_id)))];
      const [listingResult, studentResult, entriesResult, dailyResult, attendanceResult, reportResult] = await Promise.all([
        placementIds.length ? service().from('internship_listings').select('id,title,role').in('id', [...new Set(placements.map((row) => String(row.internship_id)))]) : Promise.resolve({ data: [], error: null }),
        role !== 'student' && placementIds.length ? service().from('profiles').select('id,display_name,course').in('id', studentIdsForScope) : Promise.resolve({ data: [], error: null }),
        placementIds.length ? workspaceDb.from('logbook_entries').select('id,placement_id,student_id,week,date_start,date_end,hours,topic,category,objectives,theory,tasks,tools_used,result,skills_acquired,challenges,lessons,notes,status,submitted_at,reviewed_by,review_note,reviewed_at,created_at,updated_at').in('placement_id', placementIds).order('week').limit(2000) : Promise.resolve({ data: [], error: null }),
        placementIds.length ? service().from('logbook_daily_records').select('*').in('placement_id', placementIds).order('activity_date', { ascending: false }).limit(5000) : Promise.resolve({ data: [], error: null }),
        placementIds.length ? service().from('logbook_attendance').select('*').in('placement_id', placementIds).order('attendance_date', { ascending: false }).limit(5000) : Promise.resolve({ data: [], error: null }),
        placementIds.length ? service().from('logbook_weekly_reports').select('*').in('placement_id', placementIds).order('week_start', { ascending: false }).limit(1000) : Promise.resolve({ data: [], error: null }),
      ]);
      if (listingResult.error) throw listingResult.error;
      if (studentResult.error) throw studentResult.error;
      if (entriesResult.error) throw entriesResult.error;
      if (dailyResult.error) throw dailyResult.error;
      if (attendanceResult.error) throw attendanceResult.error;
      if (reportResult.error) throw reportResult.error;
      const listingMap = new Map((listingResult.data ?? []).map((row) => [String((row as Dict).id), row as Dict]));
      const studentMap = new Map((studentResult.data ?? []).map((row) => [String((row as Dict).id), row as Dict]));
      const entryIds = (entriesResult.data ?? []).map((row) => String((row as Dict).id));
      const dailyIds = (dailyResult.data ?? []).map((row) => String((row as Dict).id));
      const studentIds = [...new Set(placements.map((row) => String(row.student_id)))];
      const [{ data: attachmentRows, error: attachmentError }, { data: dailyAttachmentRows, error: dailyAttachmentError }, { data: cvRows, error: cvError }] = await Promise.all([
        entryIds.length ? service().from('logbook_attachments').select('entry_id,original_name,content_type,size_bytes').eq('active', true).in('entry_id', entryIds).limit(2000) : Promise.resolve({ data: [], error: null }),
        dailyIds.length ? service().from('logbook_attachments').select('daily_record_id,original_name,content_type,size_bytes').eq('active', true).in('daily_record_id', dailyIds).limit(5000) : Promise.resolve({ data: [], error: null }),
        actor!.profile.role === 'hostSupervisor' && studentIds.length ? service().from('profile_files').select('profile_id,kind').eq('kind', 'cv').eq('active', true).in('profile_id', studentIds).limit(100) : Promise.resolve({ data: [], error: null }),
      ]);
      if (attachmentError) throw attachmentError;
      if (dailyAttachmentError) throw dailyAttachmentError;
      if (cvError) throw cvError;
      const { data: reviewRows, error: reviewError } = entryIds.length
        ? await service().from('logbook_reviews').select('id,entry_id,reviewer_id,decision,note,created_at').in('entry_id', entryIds).order('created_at', { ascending: false }).limit(5000)
        : { data: [], error: null };
      if (reviewError) throw reviewError;
      const reviewerIds = [...new Set(((reviewRows ?? []) as Dict[]).map((row) => String(row.reviewer_id)).filter(Boolean))];
      const { data: reviewerRows, error: reviewerError } = reviewerIds.length
        ? await service().from('profiles').select('id,display_name').in('id', reviewerIds)
        : { data: [], error: null };
      if (reviewerError) throw reviewerError;
      const reviewerNameById = new Map(((reviewerRows ?? []) as Dict[]).map((row) => [String(row.id), String(row.display_name ?? '')]));
      const reviewHistoryByEntry = new Map<string, Dict[]>();
      for (const review of (reviewRows ?? []) as Dict[]) {
        const entryId = String(review.entry_id);
        reviewHistoryByEntry.set(entryId, [...(reviewHistoryByEntry.get(entryId) ?? []), {
          id: review.id,
          decision: review.decision,
          note: review.note,
          reviewerUid: review.reviewer_id,
          reviewerName: reviewerNameById.get(String(review.reviewer_id)) || undefined,
          reviewedAt: review.created_at,
        }]);
      }
      const attachmentMap = new Map((attachmentRows ?? []).map((row) => [String((row as Dict).entry_id), row as Dict]));
      const dailyAttachmentMap = new Map((dailyAttachmentRows ?? []).map((row) => [String((row as Dict).daily_record_id), row as Dict]));
      const cvStudentIds = new Set((cvRows ?? []).map((row) => String((row as Dict).profile_id)));
      const resultPlacements = placements.map((p) => {
        const listing = listingMap.get(String(p.internship_id)) ?? {};
        const student = studentMap.get(String(p.student_id)) ?? {};
        return { id: p.id, studentUid: p.student_id, studentName: student.display_name ?? '', studentCourse: student.course ?? '', supervisorUid: p.supervisor_id, institutionId: p.institution_id, organizationId: p.organization_id, status: p.status, internshipTitle: listing.title ?? listing.role ?? '', startDate: p.start_date, endDate: p.end_date, studentCvAvailable: cvStudentIds.has(String(p.student_id)) };
      });
      const resultEntries = (entriesResult.data ?? []).map((row) => { const entry = row as Dict; const attachment = attachmentMap.get(String(entry.id)); return { ...asDict(camel(entry)), studentUid: entry.student_id, attachmentName: attachment?.original_name ?? undefined, attachmentContentType: attachment?.content_type ?? undefined, attachmentSize: attachment?.size_bytes ?? undefined, reviewHistory: reviewHistoryByEntry.get(String(entry.id)) ?? [] }; });
      const resultDailyRecords = (dailyResult.data ?? []).map((row) => { const daily = row as Dict; const attachment = dailyAttachmentMap.get(String(daily.id)); return { ...asDict(camel(row)), studentUid: daily.student_id, attachmentName: attachment?.original_name ?? undefined, attachmentContentType: attachment?.content_type ?? undefined, attachmentSize: attachment?.size_bytes ?? undefined }; });
      const resultAttendance = (attendanceResult.data ?? []).map((row) => ({ ...asDict(camel(row)), studentUid: (row as Dict).student_id }));
      const resultWeeklyReports = (reportResult.data ?? []).map((row) => ({ ...asDict(camel(row)), studentUid: (row as Dict).student_id }));
      let affiliation = null;
      if (actor!.profile.role === 'hostSupervisor' && actor!.profile.organization_id) {
        const org = await service().from('organizations').select('id,name,status,town,region,contact_email').eq('id', actor!.profile.organization_id).maybeSingle();
        if (org.error) throw org.error;
        affiliation = org.data ? camel(org.data) : null;
      }
      const configuration = placementIds.length ? await logbookConfiguration(ctx, placements[0]) : { requiredFields: ['activity_date', 'title', 'work_description', 'hours_spent'], activityCategories: ['orientation', 'technical', 'administrative', 'community', 'other'], targetHours: 160, minimumWeeklyHours: 0, maximumDailyHours: 24, evidenceRequired: false, approvalWorkflow: 'hostSupervisor' };
      return { role: actor!.profile.role, placements: resultPlacements, entries: resultEntries, dailyRecords: resultDailyRecords, attendance: resultAttendance, weeklyReports: resultWeeklyReports, configuration, affiliation, entriesMayBeTruncated: resultEntries.length >= 2000 };
    }
    case 'saveLogbookDraft':
    case 'submitLogbookEntry': {
      active('student');
      const placementId = uuid(payload.placementId, 'Placement ID');
      const placement = await activeStudentPlacement(ctx, placementId);
      const week = integer(payload.week, 'Week', 1, 104);
      const values = { date_start: parseDate(payload.dateStart, 'Start date'), date_end: parseDate(payload.dateEnd, 'End date'), hours: payload.hours === '' ? 0 : Number(payload.hours ?? 0), topic: text(payload.topic, 'Topic', 180), category: text(payload.category, 'Activity category', 100, false) || null, objectives: text(payload.objectives, 'Objectives', 5000, false) || null, theory: text(payload.theory, 'Theory', 5000, false) || null, tasks: text(payload.tasks, 'Tasks', 10000), tools_used: text(payload.toolsUsed, 'Tools used', 5000, false) || null, result: text(payload.result, 'Result', 5000, false) || null, skills_acquired: text(payload.skillsAcquired, 'Skills acquired', 5000, false) || null, challenges: text(payload.challenges, 'Challenges', 5000, false) || null, lessons: text(payload.lessons, 'Lessons', 5000, false) || null, notes: text(payload.notes, 'Notes', 5000, false) || null };
      if (!Number.isFinite(values.hours) || values.hours < 0 || values.hours > 168) fail(400, 'INVALID_INPUT', 'Hours must be between 0 and 168.');
      const submit = action === 'submitLogbookEntry';
      if (submit) {
        const configuration = await logbookConfiguration(ctx, placement);
        const required = Array.isArray(configuration.requiredFields) ? configuration.requiredFields as unknown[] : [];
        const requiredValues: Record<string, unknown> = { activity_date: values.date_start, title: values.topic, work_description: values.tasks, hours_spent: values.hours, category: values.category, objectives: values.objectives, tools_used: values.tools_used, skills_acquired: values.skills_acquired };
        for (const field of required) if (!requiredValues[String(field)]) fail(400, 'INVALID_INPUT', `The configured required field ${String(field)} is missing.`);
      }
      if (payload.entryId) {
        const entryId = uuid(payload.entryId, 'Entry ID');
        const patch = { ...values, week, status: submit ? 'pending' : undefined, submitted_at: submit ? new Date().toISOString() : undefined };
        Object.keys(patch).forEach((key) => patch[key as keyof typeof patch] === undefined && delete patch[key as keyof typeof patch]);
        const { data, error } = await db!.from('logbook_entries').update(patch).eq('id', entryId).eq('student_id', actor!.id).in('status', submit ? ['draft', 'returned'] : ['draft', 'returned']).select('id').maybeSingle();
        if (error) throw error;
        if (!data) return fail(409, 'INVALID_STATE', 'This logbook entry can no longer be edited.');
        return { id: data.id, status: submit ? 'pending' : 'draft' };
      }
      const { data, error } = await db!.from('logbook_entries').insert({ ...values, placement_id: placementId, student_id: actor!.id, week, status: submit ? 'pending' : 'draft', submitted_at: submit ? new Date().toISOString() : null }).select('id').single();
      if (error) throw error;
      return { id: data.id, status: submit ? 'pending' : 'draft' };
    }
    case 'reviewLogbookEntry': {
      active();
      const entryId = uuid(payload.entryId, 'Entry ID');
      const decision = enumValue(payload.decision, 'Decision', ['signed', 'returned']);
      if (actor!.profile.role === 'platformAdmin' && decision === 'signed') fail(403, 'FORBIDDEN', 'Administrators may return entries but cannot sign on behalf of a supervisor.');
      if (!['platformAdmin', 'hostSupervisor'].includes(String(actor!.profile.role))) fail(403, 'FORBIDDEN', 'Only the assigned supervisor or an administrator may review entries.');
      const entry = await getById(service(), 'logbook_entries', entryId);
      const placement = await getById(service(), 'placements', String(entry.placement_id));
      if (actor!.profile.role === 'hostSupervisor' && placement.supervisor_id !== actor!.id) fail(403, 'FORBIDDEN', 'This entry is outside your assigned placements.');
      if (entry.status !== 'pending') fail(409, 'INVALID_STATE', 'Only pending entries can be reviewed.');
      const note = text(payload.note, 'Review note', 2000, false) || null;
      const { data: reviewed, error } = await service().from('logbook_entries').update({ status: decision, reviewed_by: actor!.id, reviewed_at: new Date().toISOString(), review_note: note }).eq('id', entryId).eq('status', 'pending').select('id').maybeSingle();
      if (error) throw error;
      if (!reviewed) fail(409, 'INVALID_STATE', 'This entry was already reviewed. Reload the logbook and try again.');
      if (actor!.profile.role === 'hostSupervisor') {
        const review = await service().from('logbook_reviews').insert({ entry_id: entryId, reviewer_id: actor!.id, decision, note });
        if (review.error) throw review.error;
      }
      await audit(ctx, 'logbook_entry_reviewed', 'logbook_entry', entryId, { status: entry.status }, { status: decision, note });
      await notify(ctx, String(entry.student_id), `logbook_${decision}`, 'Logbook update', decision === 'signed' ? 'Your weekly logbook entry was signed.' : 'Your weekly logbook entry was returned with feedback.', '/logbook', `logbook:${entryId}:${decision}`);
      return { id: entryId, status: decision };
    }
    case 'saveLogbookDailyRecord':
    case 'submitLogbookDailyRecord': {
      active('student');
      const placementId = uuid(payload.placementId, 'Placement ID');
      await activeStudentPlacement(ctx, placementId);
      const activityDate = parseDate(payload.activityDate, 'Activity date', false)!;
      const category = text(payload.category, 'Activity category', 100);
      const title = text(payload.title, 'Activity title', 180);
      const workDescription = text(payload.workDescription, 'Work description', 10000);
      const hoursSpent = decimal(payload.hoursSpent, 'Hours spent', 0, 24);
      const values = {
        placement_id: placementId, student_id: actor!.id, activity_date: activityDate, category, title,
        objective: text(payload.objective, 'Objective', 5000, false) || null,
        work_description: workDescription,
        tools_used: text(payload.toolsUsed, 'Tools used', 5000, false) || null,
        outcomes: text(payload.outcomes, 'Outcomes', 5000, false) || null,
        skills_acquired: text(payload.skillsAcquired, 'Skills acquired', 5000, false) || null,
        challenges: text(payload.challenges, 'Challenges', 5000, false) || null,
        lessons_learned: text(payload.lessonsLearned, 'Lessons learned', 5000, false) || null,
        hours_spent: hoursSpent,
        status: action === 'submitLogbookDailyRecord' ? 'pending' : 'draft',
        submitted_at: action === 'submitLogbookDailyRecord' ? new Date().toISOString() : null,
      };
      if (payload.recordId) {
        const recordId = uuid(payload.recordId, 'Daily record ID');
        const { data, error } = await service().from('logbook_daily_records').update(values).eq('id', recordId).eq('student_id', actor!.id).in('status', ['draft', 'returned']).select('id,status').maybeSingle();
        if (error) throw error;
        if (!data) fail(409, 'INVALID_STATE', 'This daily record can no longer be edited.');
        return { id: data.id, status: data.status };
      }
      const { data, error } = await service().from('logbook_daily_records').insert(values).select('id,status').single();
      if (error) throw error;
      return { id: data.id, status: data.status };
    }
    case 'saveLogbookAttendance': {
      active('student');
      const placementId = uuid(payload.placementId, 'Placement ID');
      await activeStudentPlacement(ctx, placementId);
      const attendanceDate = parseDate(payload.attendanceDate, 'Attendance date', false)!;
      const status = enumValue(payload.status, 'Attendance status', ['present', 'absent', 'leave', 'holiday']);
      const checkIn = timeValue(payload.checkIn, 'Check-in time', status === 'present');
      const checkOut = timeValue(payload.checkOut, 'Check-out time', status === 'present');
      const breakMinutes = integer(payload.breakMinutes ?? 0, 'Break minutes', 0, 480);
      let hoursWorked = 0;
      if (status === 'present') {
        const start = Number(checkIn!.slice(0, 2)) * 60 + Number(checkIn!.slice(3));
        const end = Number(checkOut!.slice(0, 2)) * 60 + Number(checkOut!.slice(3));
        const minutes = end - start - breakMinutes;
        if (minutes <= 0 || minutes > 1440) fail(400, 'INVALID_INPUT', 'Check-out must be after check-in and the recorded work time must be positive.');
        hoursWorked = Math.round((minutes / 60) * 100) / 100;
      }
      const values = { placement_id: placementId, student_id: actor!.id, attendance_date: attendanceDate, status, check_in: checkIn, check_out: checkOut, break_minutes: breakMinutes, hours_worked: hoursWorked, absence_reason: text(payload.absenceReason, 'Absence reason', 1000, false) || null, notes: text(payload.notes, 'Attendance notes', 2000, false) || null };
      const attendanceId = payload.attendanceId ? uuid(payload.attendanceId, 'Attendance ID') : null;
      const query = attendanceId
        ? service().from('logbook_attendance').update(values).eq('id', attendanceId).eq('student_id', actor!.id)
        : service().from('logbook_attendance').upsert(values, { onConflict: 'placement_id,attendance_date' });
      const { data, error } = await query.select('id,status,hours_worked').single();
      if (error) throw error;
      return { id: data.id, status: data.status, hoursWorked: data.hours_worked };
    }
    case 'saveLogbookWeeklyReport':
    case 'submitLogbookWeeklyReport': {
      active('student');
      const placementId = uuid(payload.placementId, 'Placement ID');
      await activeStudentPlacement(ctx, placementId);
      const weekStart = parseDate(payload.weekStart, 'Week start', false)!;
      const weekEnd = parseDate(payload.weekEnd, 'Week end', false)!;
      if (Date.parse(weekEnd) < Date.parse(weekStart) || Date.parse(weekEnd) - Date.parse(weekStart) > 6 * 86400000) fail(400, 'INVALID_INPUT', 'A weekly report must cover one calendar week.');
      const values = {
        placement_id: placementId, student_id: actor!.id, week_start: weekStart, week_end: weekEnd,
        activities: text(payload.activities, 'Activities', 10000),
        achievements: text(payload.achievements, 'Achievements', 5000, false) || null,
        skills: text(payload.skills, 'Skills', 5000, false) || null,
        challenges: text(payload.challenges, 'Challenges', 5000, false) || null,
        reflections: text(payload.reflections, 'Reflections', 10000),
        total_hours: decimal(payload.totalHours, 'Total hours', 0, 168),
        upcoming_objectives: text(payload.upcomingObjectives, 'Upcoming objectives', 5000, false) || null,
        status: action === 'submitLogbookWeeklyReport' ? 'pending' : 'draft',
        submitted_at: action === 'submitLogbookWeeklyReport' ? new Date().toISOString() : null,
      };
      if (payload.reportId) {
        const reportId = uuid(payload.reportId, 'Weekly report ID');
        const { data, error } = await service().from('logbook_weekly_reports').update(values).eq('id', reportId).eq('student_id', actor!.id).in('status', ['draft', 'returned']).select('id,status').maybeSingle();
        if (error) throw error;
        if (!data) fail(409, 'INVALID_STATE', 'This weekly report can no longer be edited.');
        return { id: data.id, status: data.status };
      }
      const { data, error } = await service().from('logbook_weekly_reports').insert(values).select('id,status').single();
      if (error) throw error;
      return { id: data.id, status: data.status };
    }
    case 'reviewLogbookDailyRecord':
    case 'reviewLogbookWeeklyReport': {
      active('hostSupervisor', 'platformAdmin');
      const target = action === 'reviewLogbookDailyRecord' ? 'logbook_daily_records' : 'logbook_weekly_reports';
      const recordId = uuid(action === 'reviewLogbookDailyRecord' ? payload.recordId : payload.reportId, action === 'reviewLogbookDailyRecord' ? 'Daily record ID' : 'Weekly report ID');
      const decision = enumValue(payload.decision, 'Decision', ['approved', 'returned']);
      if (actor!.profile.role === 'platformAdmin' && decision === 'approved') fail(403, 'FORBIDDEN', 'Administrators may return records but cannot approve on behalf of a supervisor.');
      const record = await getById(service(), target, recordId);
      await reviewablePlacement(ctx, String(record.placement_id));
      if (record.status !== 'pending') fail(409, 'INVALID_STATE', 'Only pending records can be reviewed.');
      const note = text(payload.note, 'Review note', 2000, false) || null;
      const { data, error } = await service().from(target).update({ status: decision, reviewed_by: actor!.id, reviewed_at: new Date().toISOString(), review_note: note }).eq('id', recordId).eq('status', 'pending').select('id,status,student_id').maybeSingle();
      if (error) throw error;
      if (!data) fail(409, 'INVALID_STATE', 'This record was already reviewed. Reload the workspace and try again.');
      await audit(ctx, `${target}_reviewed`, target, recordId, { status: record.status }, { status: decision, note });
      await notify(ctx, String(data.student_id), `${target}_${decision}`, 'Logbook review update', decision === 'approved' ? 'Your logbook record was approved.' : 'Your logbook record was returned with feedback.', '/logbook');
      return { id: recordId, status: decision };
    }
    case 'getMySkills': {
      active('student');
      const { data, error } = await db!.from('student_skills').select('*').eq('student_id', actor!.id).order('updated_at', { ascending: false }).limit(200);
      if (error) throw error;
      const skillIds = (data ?? []).map((row) => String((row as Dict).id));
      const { data: endorsements, error: endorsementError } = skillIds.length ? await service().from('skill_endorsements').select('id,skill_id,note,created_at,supervisor_id').eq('student_id', actor!.id).in('skill_id', skillIds).limit(500) : { data: [], error: null };
      if (endorsementError) throw endorsementError;
      const { data: placements, error: placementError } = await db!.from('placements').select('id,internship_id,status').eq('student_id', actor!.id).eq('status', 'active').order('created_at', { ascending: false }).limit(20);
      if (placementError) throw placementError;
      const listingIds = [...new Set((placements ?? []).map((row) => String((row as Dict).internship_id)))];
      const { data: listings, error: listingError } = listingIds.length ? await service().from('internship_listings').select('id,title,role').in('id', listingIds).limit(20) : { data: [], error: null };
      if (listingError) throw listingError;
      const listingMap = new Map((listings ?? []).map((row) => [String((row as Dict).id), (row as Dict).title || (row as Dict).role || 'Internship placement']));
      return { records: (data ?? []).map((row) => ({ ...asDict(camel(row)), skillId: (row as Dict).id, endorsements: (endorsements ?? []).filter((endorsement) => String((endorsement as Dict).skill_id) === String((row as Dict).id)).map((endorsement) => camel(endorsement)) })), placements: (placements ?? []).map((row) => ({ id: (row as Dict).id, title: listingMap.get(String((row as Dict).internship_id)) ?? 'Internship placement' })) };
    }
    case 'saveMySkill': {
      active('student');
      const name = text(payload.name, 'Skill name', 160);
      const practicePercent = integer(payload.practicePercent, 'Practice score', 0, 100);
      const category = text(payload.category ?? 'Professional skills', 'Category', 80);
      const description = text(payload.description ?? '', 'How you applied this skill', 4000, false);
      const evidenceUrl = text(payload.evidenceUrl ?? '', 'Evidence link', 1000, false);
      if (evidenceUrl && !/^https:\/\/[^\s]+$/i.test(evidenceUrl)) fail(400, 'INVALID_INPUT', 'Evidence links must use HTTPS.');
      const patch = { name, category, description, evidence_url: evidenceUrl || null, practice_percent: practicePercent };
      const result = payload.skillUid
        ? await db!.from('student_skills').update(patch).eq('id', uuid(payload.skillUid, 'Skill ID')).eq('student_id', actor!.id).select('*').maybeSingle()
        : await db!.from('student_skills').insert({ ...patch, student_id: actor!.id, skill_key: crypto.randomUUID(), status: 'selfReported' }).select('*').single();
      const { data, error } = result;
      if (error) throw error;
      if (!data) fail(404, 'NOT_FOUND', 'This skill is not available in your portfolio.');
      return { skill: camel(data) };
    }
    case 'submitMySkill': {
      active('student');
      const skillId = uuid(payload.skillUid, 'Skill ID');
      const placementId = uuid(payload.placementId, 'Placement ID');
      const { data, error } = await db!.from('student_skills').update({ status: 'submittedForAssessment', submitted_placement_id: placementId }).eq('id', skillId).eq('student_id', actor!.id).in('status', ['selfReported', 'changesRequested']).select('id,status').maybeSingle();
      if (error) throw error;
      if (!data) fail(409, 'INVALID_STATE', 'This skill cannot be submitted in its current state or placement.');
      return { skill: camel(data) };
    }
    case 'deleteMySkill': {
      active('student');
      const skillId = uuid(payload.skillUid, 'Skill ID');
      const { data, error } = await db!.from('student_skills').delete().eq('id', skillId).eq('student_id', actor!.id).eq('status', 'selfReported').select('id').maybeSingle();
      if (error) throw error;
      if (!data) fail(409, 'INVALID_STATE', 'Only self-reported skills can be removed. Submitted or assessed skills are retained for review history.');
      return { id: data.id, removed: true };
    }
    case 'getMyAssessments': {
      active('student', 'hostSupervisor', 'universityCoordinator', 'platformAdmin');
      if (actor!.profile.role === 'universityCoordinator') {
        const institutionId = String(actor!.profile.institution_id ?? '');
        const affiliation = institutionId ? await service().from('institutions').select('status').eq('id', institutionId).maybeSingle() : { data: null, error: null };
        if (affiliation.error) throw affiliation.error; if (affiliation.data?.status !== 'verified') fail(403, 'AFFILIATION_REQUIRED', 'Coordinator access requires a verified institution.');
      }
      const { data, error } = await db!.from('assessments').select('*').order('due_date', { ascending: true }).limit(200);
      if (error) throw error;
      const rows = (data ?? []) as Dict[]; const placementIds = [...new Set(rows.map((row) => String(row.placement_id)))];
      const studentIds = [...new Set(rows.map((row) => String(row.student_id)))];
      const [{ data: placements, error: placementsError }, { data: students, error: studentsError }] = await Promise.all([
        placementIds.length ? service().from('placements').select('id,internship_id').in('id', placementIds) : { data: [], error: null },
        studentIds.length ? service().from('profiles').select('id,display_name').in('id', studentIds) : { data: [], error: null },
      ]);
      if (placementsError) throw placementsError; if (studentsError) throw studentsError;
      const listingIds = [...new Set((placements ?? []).map((row) => String((row as Dict).internship_id)))];
      const { data: listings, error: listingError } = listingIds.length ? await service().from('internship_listings').select('id,title,role').in('id', listingIds) : { data: [], error: null };
      if (listingError) throw listingError;
      const placementMap = new Map((placements ?? []).map((row) => [String((row as Dict).id), String((row as Dict).internship_id)]));
      const listingMap = new Map((listings ?? []).map((row) => [String((row as Dict).id), row as Dict]));
      const studentMap = new Map((students ?? []).map((row) => [String((row as Dict).id), String((row as Dict).display_name ?? '')]));
      return { records: rows.map((row) => { const listing = listingMap.get(placementMap.get(String(row.placement_id)) ?? '') ?? {}; return { ...asDict(camel(row)), studentName: studentMap.get(String(row.student_id)) ?? '', placementTitle: listing.title ?? listing.role ?? '', overdue: Boolean(row.due_date && new Date(String(row.due_date)) < new Date() && !['completed', 'signed'].includes(String(row.status))) }; }) };
    }
    case 'getMyStudentServiceRequests': {
      active('student');
      const { data, error } = await db!.from('student_service_requests').select('id,service_key,subject,status,created_at,updated_at').eq('student_id', actor!.id).order('updated_at', { ascending: false }).limit(100);
      if (error) throw error;
      return { records: (data ?? []).map((row) => camel(row)) };
    }
    case 'getAdminStudentServiceRequests': {
      active('platformAdmin');
      const { data, error } = await service().from('student_service_requests').select('id,student_id,service_key,subject,status,created_at,updated_at').order('updated_at', { ascending: false }).limit(100);
      if (error) throw error;
      const ids = [...new Set(((data ?? []) as Dict[]).map((row) => String(row.student_id)))];
      const profiles = ids.length ? await service().from('profiles').select('id,display_name').in('id', ids) : { data: [], error: null };
      if (profiles.error) throw profiles.error;
      const names = new Map(((profiles.data ?? []) as Dict[]).map((row) => [String(row.id), String(row.display_name ?? 'Student')]));
      return { records: ((data ?? []) as Dict[]).map((row) => ({ ...asDict(camel(row)), studentName: names.get(String(row.student_id)) ?? 'Student' })) };
    }
    case 'getStudentServiceRequest': {
      active();
      if (!['student', 'platformAdmin'].includes(String(actor!.profile.role))) fail(403, 'FORBIDDEN', 'This request is not available to your role.');
      const requestId = uuid(payload.requestId, 'Request ID');
      let query = db!.from('student_service_requests').select('id,student_id,service_key,subject,status,created_at,updated_at').eq('id', requestId);
      if (actor!.profile.role === 'student') query = query.eq('student_id', actor!.id);
      const { data, error } = await query.maybeSingle();
      if (error) throw error;
      if (!data) fail(404, 'NOT_FOUND', 'This request is not available.');
      const { data: messages, error: messagesError } = await db!.from('student_service_request_messages').select('id,request_id,sender_id,sender_role,body,created_at').eq('request_id', requestId).order('created_at', { ascending: true }).order('id', { ascending: true }).limit(500);
      if (messagesError) throw messagesError;
      let studentName: string | undefined;
      if (actor!.profile.role === 'platformAdmin') {
        const profileResult = await service().from('profiles').select('display_name').eq('id', String((data as Dict).student_id)).maybeSingle();
        if (profileResult.error) throw profileResult.error;
        studentName = String(profileResult.data?.display_name ?? 'Student');
      }
      return { request: { ...asDict(camel(data)), ...(studentName ? { studentName } : {}), messages: (messages ?? []).map((row) => camel(row)) } };
    }
    case 'createStudentServiceRequest': {
      active('student');
      const serviceKey = enumValue(payload.serviceKey, 'Service', ['career', 'coursework', 'research-proposal', 'dissertation', 'internship-report']);
      const subject = text(payload.subject, 'Subject', 140); const message = text(payload.message, 'Message', 4000);
      const { data, error } = await db!.rpc('create_student_service_request', { p_service_key: serviceKey, p_subject: subject, p_message: message });
      if (error) throw error; if (!data) throw new Error('The support request could not be created.');
      await audit(ctx, 'student_service_request_created', 'student_service_request', String(data), null, { serviceKey });
      return { id: String(data), status: 'open' };
    }
    case 'replyStudentServiceRequest': {
      active();
      if (!['student', 'platformAdmin'].includes(String(actor!.profile.role))) fail(403, 'FORBIDDEN', 'This request is not available to your role.');
      const requestId = uuid(payload.requestId, 'Request ID'); const message = text(payload.message, 'Message', 4000);
      const { data, error } = await db!.rpc('reply_student_service_request', { p_request_id: requestId, p_message: message });
      if (error?.code === 'P0002') fail(404, 'NOT_FOUND', 'This request is not available.');
      if (error?.code === '42501') fail(403, 'FORBIDDEN', 'This request is not available.');
      if (error) throw error;
      await audit(ctx, 'student_service_request_message_sent', 'student_service_request', requestId, null, { senderRole: actor!.profile.role });
      return { id: String(data), sent: true };
    }
    case 'updateStudentServiceRequestStatus': {
      active('platformAdmin');
      const requestId = uuid(payload.requestId, 'Request ID'); const status = enumValue(payload.status, 'Request status', ['open', 'in_progress', 'resolved', 'closed']);
      const { data, error } = await service().from('student_service_requests').update({ status }).eq('id', requestId).select('id,status').maybeSingle();
      if (error) throw error; if (!data) fail(404, 'NOT_FOUND', 'This request is not available.');
      await audit(ctx, 'student_service_request_status_updated', 'student_service_request', requestId, null, { status });
      return { id: requestId, status };
    }
    case 'getMyNotifications': {
      active();
      const { data, error } = await db!.from('notifications').select('id,type,title,message,href,read_at,created_at').eq('recipient_id', actor!.id).order('created_at', { ascending: false }).limit(100);
      if (error) throw error;
      return { records: (data ?? []).map((row) => ({ ...asDict(camel(row)), read: Boolean((row as Dict).read_at) })) };
    }
    case 'getMyNotificationPreferences': {
      active();
      const { data, error } = await db!.from('notification_preferences').select('in_app_enabled,email_enabled,event_preferences,quiet_hours_start,quiet_hours_end,updated_at').eq('profile_id', actor!.id).maybeSingle();
      if (error) throw error;
      return { preferences: data ? camel(data) : { inAppEnabled: true, emailEnabled: true, eventPreferences: {} } };
    }
    case 'updateMyNotificationPreferences': {
      active();
      const values = settingObject(payload.preferences ?? payload.values, 'Notification preferences', ['inAppEnabled', 'emailEnabled', 'eventPreferences', 'quietHoursStart', 'quietHoursEnd']);
      if (values.inAppEnabled !== undefined && typeof values.inAppEnabled !== 'boolean') fail(400, 'INVALID_INPUT', 'inAppEnabled must be boolean.');
      if (values.emailEnabled !== undefined && typeof values.emailEnabled !== 'boolean') fail(400, 'INVALID_INPUT', 'emailEnabled must be boolean.');
      const eventPreferences = values.eventPreferences === undefined ? {} : object(values.eventPreferences, 'Event preferences');
      for (const [key, value] of Object.entries(eventPreferences)) if (!/^[a-z][a-z0-9_.-]{1,79}$/.test(key) || typeof value !== 'boolean') fail(400, 'INVALID_INPUT', 'Event preferences must map event names to booleans.');
      const patch = { profile_id: actor!.id, in_app_enabled: values.inAppEnabled ?? true, email_enabled: values.emailEnabled ?? true, event_preferences: eventPreferences, quiet_hours_start: values.quietHoursStart ? timeValue(values.quietHoursStart, 'Quiet hours start') : null, quiet_hours_end: values.quietHoursEnd ? timeValue(values.quietHoursEnd, 'Quiet hours end') : null };
      const { data, error } = await service().from('notification_preferences').upsert(patch, { onConflict: 'profile_id' }).select('in_app_enabled,email_enabled,event_preferences,quiet_hours_start,quiet_hours_end,updated_at').single();
      if (error) throw error;
      await audit(ctx, 'notification_preferences_updated', 'profile', actor!.id, null, { in_app_enabled: patch.in_app_enabled, email_enabled: patch.email_enabled, event_types: Object.keys(eventPreferences) });
      return { preferences: camel(data) };
    }
    case 'getMyEmailPreferences': {
      active();
      const [{ data: categories, error: categoriesError }, { data: preferences, error: preferencesError }] = await Promise.all([
        db!.from('email_categories').select('category_key,display_name,description,category_type,eligible_roles,enabled').eq('enabled', true).eq('category_type', 'optional').order('category_key').limit(100),
        db!.from('email_preferences').select('category_key,subscribed,consent_at,consent_source,consent_version,unsubscribed_at,updated_at').eq('profile_id', actor!.id).limit(100),
      ]);
      if (categoriesError) throw categoriesError;
      if (preferencesError) throw preferencesError;
      const byCategory = new Map(((preferences ?? []) as Dict[]).map((row) => [String(row.category_key), row]));
      return { categories: ((categories ?? []) as Dict[]).map((row) => ({ ...asDict(camel(row)), preference: byCategory.has(String(row.category_key)) ? camel(byCategory.get(String(row.category_key))) : { subscribed: false } })) };
    }
    case 'updateMyEmailPreference': {
      active();
      const categoryKey = text(payload.categoryKey, 'Email category', 64);
      if (!/^[a-z][a-z0-9_.-]{1,63}$/.test(categoryKey)) fail(400, 'INVALID_INPUT', 'Email category is invalid.');
      if (typeof payload.subscribed !== 'boolean') fail(400, 'INVALID_INPUT', 'subscribed must be boolean.');
      const { data, error } = await db!.rpc('set_my_email_preference', {
        p_category_key: categoryKey,
        p_subscribed: payload.subscribed,
        p_consent_source: payload.subscribed ? 'account_settings' : null,
        p_consent_version: payload.subscribed ? 'email-preferences-v1' : null,
      });
      if (error?.code === '42501') fail(403, 'FORBIDDEN', 'This email category is not available to your account.');
      if (error) throw error;
      await audit(ctx, 'email_preference_updated', 'profile', actor!.id, null, { category_key: categoryKey, subscribed: payload.subscribed });
      return { preference: camel(data) };
    }
    case 'queueEmailTest': {
      mustAdmin();
      return runAdminSelfEmailVerification(ctx);
    }
    case 'verifyOwnEmailDelivery': {
      mustAdmin();
      return runAdminSelfEmailVerification(ctx);
    }
    case 'processEmailDeliveries': {
      mustAdmin();
      const limit = integer(payload.limit ?? 10, 'Delivery batch size', 1, 20);
      return await processEmailDeliveryBatch(ctx, limit);
    }
    case 'markNotificationRead': {
      active();
      const notificationId = uuid(payload.notificationId, 'Notification ID');
      const { data, error } = await db!.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', notificationId).eq('recipient_id', actor!.id).select('id').maybeSingle();
      if (error) throw error;
      if (!data) fail(404, 'NOT_FOUND', 'Notification not found.');
      return { id: notificationId, read: true };
    }
    case 'submitPlacementRequest': {
      active('hostSupervisor');
      if (!actor!.profile.organization_id) fail(403, 'AFFILIATION_REQUIRED', 'Your account must be linked to a host organisation.');
      const payloadRow = {
        organization_id: actor!.profile.organization_id, submitted_by: actor!.id, title_or_field: text(payload.titleOrField, 'Placement field', 180),
        interns_required: integer(payload.internsRequired, 'Interns required', 1, 1000), required_programs_skills: text(payload.requiredProgramsSkills, 'Programs or skills', 3000, false) || null,
        town: text(payload.town, 'Town', 100), region: enumValue(payload.region, 'Region', [...REGIONS]), duration_weeks: integer(payload.durationWeeks, 'Duration', 1, 104),
        expected_start_date: parseDate(payload.expectedStartDate, 'Expected start date'), application_deadline: parseDate(payload.applicationDeadline, 'Application deadline'),
        compensation: text(payload.compensation, 'Compensation', 500, false) || null, supervisor_name: text(payload.supervisorName, 'Supervisor name', 160),
        supervisor_email: email(payload.supervisorEmail, 'Supervisor email'), supervisor_phone: text(payload.supervisorPhone, 'Supervisor phone', 40, false) || null,
        additional_requirements: text(payload.additionalRequirements, 'Additional requirements', 3000, false) || null,
      };
      const requestId = payload.requestId ? uuid(payload.requestId, 'Request ID') : null;
      if (requestId) {
        const { data, error } = await db!.from('placement_requests').update({ ...payloadRow, status: 'pending', review_note: null, reviewed_by: null, reviewed_at: null }).eq('id', requestId).eq('submitted_by', actor!.id).in('status', ['pending', 'changesRequested']).select('id').maybeSingle();
        if (error) throw error;
        if (!data) return fail(409, 'INVALID_STATE', 'This request cannot be resubmitted.');
        return { id: data.id, status: 'pending' };
      }
      const { data, error } = await db!.from('placement_requests').insert(payloadRow).select('id').single();
      if (error) throw error;
      return { id: data.id, status: 'pending' };
    }
    case 'getMyPlacementRequests': {
      active('hostSupervisor');
      const { data, error } = await db!.from('placement_requests').select('*,organizations(name)').eq('organization_id', actor!.profile.organization_id).order('created_at', { ascending: false }).limit(100);
      if (error) throw error;
      return { records: (data ?? []).map((row) => ({ ...asDict(camel(row)), organizationName: asDict((row as Dict).organizations).name })) };
    }
    case 'getMyPublishedListings': {
      active('hostSupervisor');
      const { data, error } = await db!.from('internship_listings').select('*').eq('organization_id', actor!.profile.organization_id).eq('status', 'published').order('published_at', { ascending: false }).limit(100);
      if (error) throw error;
      return { listings: (data ?? []).map(listingDto) };
    }
    case 'createPlacementChangeRequest': {
      active('hostSupervisor');
      const listingId = uuid(payload.listingId, 'Listing ID');
      const changes = object(payload.changes, 'Proposed changes');
      const normalized: Dict = {};
      for (const [key, value] of Object.entries(changes)) {
        const column = LISTING_CHANGE_FIELDS[key];
        if (!column || ['slots_total', 'slots_available'].includes(column)) fail(400, 'INVALID_INPUT', `The field ${key} cannot be proposed through this workflow.`);
        if (column === 'region') normalized[column] = enumValue(value, key, [...REGIONS]);
        else if (column === 'duration_weeks') normalized[column] = value === null ? null : integer(value, key, 1, 104);
        else if (column === 'application_deadline') normalized[column] = parseCalendarDate(value, key, true, true);
        else if (['expected_start_date', 'expected_end_date'].includes(column)) normalized[column] = parseCalendarDate(value, key, true);
        else if (column === 'featured') fail(400, 'INVALID_INPUT', 'Featured status cannot be changed through host proposals.');
        else {
          const required = ['title', 'role', 'town', 'description'].includes(column);
          const max = column === 'description' || column === 'requirements' || column === 'application_instructions' ? 10000 : 1000;
          const normalizedText = text(value, key, max, required);
          if (['title', 'role', 'town'].includes(column) && normalizedText.length < 2 || column === 'description' && normalizedText.length < 10) fail(400, 'INVALID_INPUT', `${key} is too short.`);
          normalized[column] = normalizedText || null;
        }
      }
      if (!Object.keys(normalized).length || Object.keys(normalized).length > 30) fail(400, 'INVALID_INPUT', 'Provide between 1 and 30 supported changes.');
      if (normalized.expected_end_date && normalized.expected_start_date && String(normalized.expected_end_date) < String(normalized.expected_start_date)) fail(400, 'INVALID_INPUT', 'The end date cannot be before the start date.');
      const listing = await getById(db!, 'internship_listings', listingId, 'id,organization_id,status');
      if (listing.organization_id !== actor!.profile.organization_id || listing.status !== 'published') fail(403, 'FORBIDDEN', 'You may request changes only for a published listing in your organisation.');
      const { data, error } = await db!.from('placement_change_requests').insert({ listing_id: listingId, organization_id: actor!.profile.organization_id, submitted_by: actor!.id, changes: normalized, status: 'pending' }).select('id').single();
      if (error) throw error;
      return { id: data.id };
    }
    case 'getMyPlacementChangeRequests': {
      active('hostSupervisor');
      const { data, error } = await db!.from('placement_change_requests').select('*').eq('organization_id', actor!.profile.organization_id).order('created_at', { ascending: false }).limit(100);
      if (error) throw error;
      return { records: (data ?? []).map(camel) };
    }
    case 'createSkillEndorsement': {
      active('hostSupervisor');
      const hostOrg = await service().from('organizations').select('status').eq('id', actor!.profile.organization_id).maybeSingle();
      if (hostOrg.error) throw hostOrg.error; if (hostOrg.data?.status !== 'verified') fail(403, 'AFFILIATION_REQUIRED', 'Host access requires a verified organisation.');
      const placementId = uuid(payload.placementId, 'Placement ID'); const studentUid = uuid(payload.studentUid, 'Student ID'); const skillId = uuid(payload.skillId, 'Skill ID');
      const placement = await getById(service(), 'placements', placementId);
      if (placement.supervisor_id !== actor!.id || placement.student_id !== studentUid || !['active', 'completed'].includes(String(placement.status)) || placement.organization_id !== actor!.profile.organization_id) fail(403, 'FORBIDDEN', 'You may endorse skills only for students in your assigned placements.');
      const skill = await getById(service(), 'student_skills', skillId);
      if (skill.student_id !== studentUid || skill.submitted_placement_id !== placementId) fail(403, 'FORBIDDEN', 'This skill was not submitted for the assigned placement.');
      const note = text(payload.note, 'Endorsement note', 2000);
      const { data, error } = await service().rpc('host_review_student_skill', { p_actor: actor!.id, p_skill_id: skillId, p_placement_id: placementId, p_status: 'endorsed', p_note: note || null });
      if (error) throw error;
      return { id: skillId, status: 'endorsed', endorsementId: asDict(data).endorsementId };
    }
    case 'reviewStudentSkill': {
      active('hostSupervisor');
      const placementId = uuid(payload.placementId, 'Placement ID');
      const skillId = uuid(payload.skillId, 'Skill ID');
      const status = enumValue(payload.status, 'Assessment decision', ['assessed', 'changesRequested']);
      const note = text(payload.note ?? '', 'Feedback', 2000, status === 'changesRequested');
      const { data, error } = await service().rpc('host_review_student_skill', { p_actor: actor!.id, p_skill_id: skillId, p_placement_id: placementId, p_status: status, p_note: note || null });
      if (error) throw error;
      return { id: skillId, status };
    }
    case 'getMySkillWorkspace': {
      active('hostSupervisor');
      const hostOrg = await service().from('organizations').select('status').eq('id', actor!.profile.organization_id).maybeSingle();
      if (hostOrg.error) throw hostOrg.error; if (hostOrg.data?.status !== 'verified') fail(403, 'AFFILIATION_REQUIRED', 'Host access requires a verified organisation.');
      const { data: placements, error: placementError } = await service().from('placements').select('id,student_id,internship_id,organization_id').eq('supervisor_id', actor!.id).eq('organization_id', actor!.profile.organization_id).in('status', ['active', 'completed']).limit(500);
      if (placementError) throw placementError;
      const placementIds = (placements ?? []).map((row) => String((row as Dict).id));
      if (!placementIds.length) return { records: [] };
      const studentIds = [...new Set((placements ?? []).map((row) => String((row as Dict).student_id)))];
      const [{ data: skills, error }, { data: endorsements, error: endorsementError }, { data: students, error: studentError }, { data: listings, error: listingError }] = await Promise.all([
        service().from('student_skills').select('*').in('student_id', studentIds).in('submitted_placement_id', placementIds).eq('status', 'submittedForAssessment').limit(500),
        service().from('skill_endorsements').select('skill_id,placement_id').in('placement_id', placementIds).eq('supervisor_id', actor!.id).limit(1000),
        service().from('profiles').select('id,display_name').in('id', studentIds),
        service().from('internship_listings').select('id,title,role').in('id', [...new Set((placements ?? []).map((row) => String((row as Dict).internship_id)))]).limit(500),
      ]);
      if (error) throw error; if (endorsementError) throw endorsementError; if (studentError) throw studentError; if (listingError) throw listingError;
      const studentMap = new Map((students ?? []).map((row) => [String((row as Dict).id), (row as Dict).display_name]));
      const listingMap = new Map((listings ?? []).map((row) => [String((row as Dict).id), (row as Dict).title ?? (row as Dict).role ?? 'Internship placement']));
      return { records: (skills ?? []).flatMap((row) => {
        const skill = row as Dict; const studentId = String(skill.student_id);
        return (placements ?? []).filter((placement) => String((placement as Dict).student_id) === studentId && String((placement as Dict).id) === String(skill.submitted_placement_id)).map((placement) => ({ studentUid: studentId, studentName: studentMap.get(studentId), placementId: (placement as Dict).id, placementTitle: listingMap.get(String((placement as Dict).internship_id)) ?? 'Internship placement', skillId: skill.id, name: skill.name, category: skill.category, description: skill.description, evidenceUrl: skill.evidence_url, status: skill.status, practicePercent: skill.practice_percent, reviewFeedback: skill.review_feedback, endorsedForPlacement: (endorsements ?? []).some((e) => String((e as Dict).skill_id) === String(skill.id) && String((e as Dict).placement_id) === String((placement as Dict).id)) }));
      }) };
    }
    case 'getMyCoordinatorWorkspace': {
      active('universityCoordinator');
      const institutionId = String(actor!.profile.institution_id ?? '');
      if (!institutionId) fail(403, 'AFFILIATION_REQUIRED', 'Your account is not linked to an institution.');
      const { data: institution, error: institutionError } = await service().from('institutions').select('id,name,town,region,contact_email,status').eq('id', institutionId).maybeSingle();
      if (institutionError) throw institutionError;
      if (!institution || institution.status !== 'verified') fail(403, 'AFFILIATION_REQUIRED', 'Coordinator access requires a verified institution.');
      const pageSize = Math.min(integer(payload.pageSize ?? 20, 'Page size', 1, 50), 50);
      const offset = offsetFrom(payload.cursor);
      const filters = asDict(payload.filters);
      const status = filters.status ? enumValue(filters.status, 'Placement status', ['active', 'completed']) : '';
      const course = filters.course ? text(filters.course, 'Course filter', 120, false) : '';
      const overdueFilter = filters.overdue ? enumValue(filters.overdue, 'Overdue filter', ['any', 'yes', 'no', 'unknown']) : 'any';
      const from = filters.from ? parseDate(filters.from, 'From date', false)! : '';
      const to = filters.to ? parseDate(filters.to, 'To date', false)! : '';
      if (from && to && Date.parse(from) > Date.parse(to)) fail(400, 'INVALID_INPUT', 'The report start date must not be after the end date.');
      let query = service().from('placements').select('id,student_id,internship_id,organization_id,supervisor_id,institution_id,start_date,end_date,status,assigned_at').eq('institution_id', institutionId).order('assigned_at', { ascending: false }).range(offset, offset + pageSize - 1);
      if (status) query = query.eq('status', status);
      if (from) query = query.not('end_date', 'is', null).gte('end_date', from.slice(0, 10));
      if (to) query = query.not('start_date', 'is', null).lte('start_date', to.slice(0, 10));
      const { data, error } = await query;
      if (error) throw error;
      const placementRows = (data ?? []) as Dict[];
      const studentIds = [...new Set(placementRows.map((row) => String(row.student_id)))];
      const listingIds = [...new Set(placementRows.map((row) => String(row.internship_id)))];
      const [{ data: students, error: studentError }, { data: listings, error: listingError }, logPages, skillPages] = await Promise.all([
        studentIds.length ? service().from('profiles').select('id,display_name,course,study_year,region').in('id', studentIds) : Promise.resolve({ data: [], error: null }),
        listingIds.length ? service().from('internship_listings').select('id,title,role,organization_id,institution_id').in('id', listingIds) : Promise.resolve({ data: [], error: null }),
        Promise.all(placementRows.map((placement) => service().from('logbook_entries').select('id,placement_id,status,week,hours,topic,submitted_at,created_at').eq('placement_id', placement.id).order('week').limit(105))),
        Promise.all(studentIds.map((studentId) => service().from('student_skills').select('id,student_id,name,category,description,status,practice_percent,updated_at').eq('student_id', studentId).order('updated_at', { ascending: false }).limit(11))),
      ]);
      if (studentError) throw studentError; if (listingError) throw listingError;
      for (const result of logPages) if (result.error) throw result.error;
      for (const result of skillPages) if (result.error) throw result.error;
      const studentMap = new Map((students ?? []).map((row) => [String((row as Dict).id), row as Dict]));
      const listingMap = new Map((listings ?? []).map((row) => [String((row as Dict).id), row as Dict]));
      const logMap = new Map<string, Dict[]>();
      for (let i = 0; i < placementRows.length; i++) logMap.set(String(placementRows[i].id), ((logPages[i].data ?? []) as Dict[]));
      const skillsByStudent = new Map<string, Dict[]>();
      for (let i = 0; i < studentIds.length; i++) skillsByStudent.set(studentIds[i], (skillPages[i].data ?? []) as Dict[]);
      const skillIds = [...new Set([...skillsByStudent.values()].flat().map((skill) => String(skill.id)))];
      const placementIds = placementRows.map((placement) => String(placement.id));
      const { data: endorsements, error: endorsementError } = placementIds.length && skillIds.length
        ? await service().from('skill_endorsements').select('id,skill_id,placement_id,supervisor_id,note,created_at').in('placement_id', placementIds).in('skill_id', skillIds).order('created_at', { ascending: false }).limit(2000)
        : { data: [], error: null };
      if (endorsementError) throw endorsementError;
      const endorsementMap = new Map<string, Dict[]>();
      for (const item of (endorsements ?? []) as Dict[]) { const key = `${item.placement_id}:${item.skill_id}`; endorsementMap.set(key, [...(endorsementMap.get(key) ?? []), item]); }
      const now = Date.now();
      const summaries = placementRows.map((placement) => {
        const student = studentMap.get(String(placement.student_id)) ?? {};
        const listing = listingMap.get(String(placement.internship_id)) ?? {};
        const logs = logMap.get(String(placement.id)) ?? [];
        const statusCounts: Record<string, number> = { draft: 0, pending: 0, returned: 0, signed: 0, other: 0 };
        const weeksByStatus: Record<string, Set<number>> = { draft: new Set(), pending: new Set(), returned: new Set(), signed: new Set() };
        for (const entry of logs) { const key = ['draft', 'pending', 'returned', 'signed'].includes(String(entry.status)) ? String(entry.status) : 'other'; statusCounts[key] = (statusCounts[key] ?? 0) + 1; if (key !== 'other' && Number.isInteger(Number(entry.week))) weeksByStatus[key].add(Number(entry.week)); }
        const submitted = logs.filter((entry) => entry.submitted_at || entry.created_at).sort((a, b) => String(b.submitted_at ?? b.created_at).localeCompare(String(a.submitted_at ?? a.created_at)));
        const latest = submitted[0];
        const summaryComplete = logs.length < 105;
        let overdueState: 'overdue' | 'current' | 'unknown' = 'current'; let overdueDays: number | null = null;
        if (placement.status === 'active' && !summaryComplete) overdueState = 'unknown';
        else if (placement.status === 'active' && !placement.start_date) overdueState = 'unknown';
        else if (placement.status === 'active') {
          const elapsedDays = Math.floor((now - Date.parse(`${String(placement.start_date).slice(0, 10)}T00:00:00Z`)) / 86400000);
          if (!Number.isFinite(elapsedDays)) overdueState = 'unknown';
          else if (elapsedDays >= 7) {
            const expectedWeek = Math.min(104, Math.floor(elapsedDays / 7));
            const submittedWeeks = new Set(logs.filter((entry) => ['pending', 'returned', 'signed'].includes(String(entry.status))).map((entry) => Number(entry.week)));
            let missingWeek = 0; for (let week = 1; week <= expectedWeek; week++) if (!submittedWeeks.has(week)) { missingWeek = week; break; }
            if (missingWeek) { overdueState = 'overdue'; overdueDays = Math.max(0, elapsedDays - missingWeek * 7); }
          }
        }
        if (overdueFilter === 'yes' && overdueState !== 'overdue' || overdueFilter === 'no' && overdueState !== 'current' || overdueFilter === 'unknown' && overdueState !== 'unknown') return null;
        const allSkills = skillsByStudent.get(String(placement.student_id)) ?? [];
        const skills = allSkills.slice(0, 10).map((skill) => {
          const rows = endorsementMap.get(`${placement.id}:${skill.id}`) ?? [];
          return { id: skill.id, name: skill.name, category: skill.category, description: skill.description, status: skill.status, practicePercent: skill.practice_percent, endorsementCount: rows.length, endorsements: rows.slice(0, 10).map((item) => ({ id: item.id, supervisorUid: item.supervisor_id, note: item.note, createdAt: item.created_at })), mayBeTruncated: false, endorsementsMayBeTruncated: rows.length >= 10 };
        });
        return { id: placement.id, studentUid: placement.student_id, studentName: student.display_name ?? '', course: student.course ?? '', studyYear: student.study_year ?? '', studentRegion: student.region ?? '', supervisorUid: placement.supervisor_id, status: placement.status, internshipTitle: listing.title ?? listing.role ?? '', organizationId: listing.organization_id, organizationName: '', startDate: placement.start_date, endDate: placement.end_date, logbookEntries: logs.length, logbookStatusCounts: statusCounts, uniqueWeeksByStatus: Object.fromEntries(Object.entries(weeksByStatus).map(([key, values]) => [key, values.size])), totalHours: logs.reduce((sum, entry) => sum + Number(entry.hours ?? 0), 0), latestEntry: latest ? { id: latest.id, topic: latest.topic, week: latest.week, status: latest.status, submittedAt: latest.submitted_at ?? latest.created_at } : null, lastLogbookAt: latest?.submitted_at ?? latest?.created_at ?? null, overdue: overdueState === 'overdue', overdueState, overdueDays, logbookSummaryComplete: summaryComplete, logbookSummaryLimit: 104, skills, skillsMayBeTruncated: allSkills.length > 10, skillsSummaryLimit: 10 };
      }).filter((item): item is NonNullable<typeof item> => item !== null);
      const orgIds = [...new Set(placementRows.map((row) => String(listingMap.get(String(row.internship_id))?.organization_id ?? '')).filter(Boolean))];
      const { data: organizations, error: organizationError } = orgIds.length ? await service().from('organizations').select('id,name').in('id', orgIds) : { data: [], error: null };
      if (organizationError) throw organizationError;
      const orgMap = new Map((organizations ?? []).map((row) => [String((row as Dict).id), String((row as Dict).name ?? '')]));
      for (const item of summaries) item.organizationName = orgMap.get(String(item.organizationId)) ?? '';
      const filtered = course ? summaries.filter((item) => String(item.course ?? '').toLocaleLowerCase().includes(course.toLocaleLowerCase())) : summaries;
      const normalizedFilters = { status, course, overdue: overdueFilter, from, to };
      return { institution: camel(institution), placements: filtered, nextCursor: placementRows.length === pageSize ? String(offset + pageSize) : null, hasMore: placementRows.length === pageSize, scanned: placementRows.length, filters: normalizedFilters, limits: { pageSize, placementPageSize: pageSize, placementScanSize: pageSize, logbookSummaryEntries: 104, skillsSummary: 10, endorsementsPerSkill: 10 } };
    }
    case 'getMySupervisionWorkspace': {
			active('universityCoordinator', 'hostSupervisor', 'student');
			const role = String(actor!.profile.role);
			let placementQuery = service()
				.from('placements')
				.select(
					'id,student_id,institution_id,organization_id,supervisor_id,status,start_date,end_date,internship_id',
				)
				.in('status', ['active', 'completed'])
				.limit(500);
			if (role === 'universityCoordinator') {
				const institutionId = String(actor!.profile.institution_id ?? '');
				const institution = await service()
					.from('institutions')
					.select('id,name,status')
					.eq('id', institutionId)
					.maybeSingle();
				if (institution.error) throw institution.error;
				if (!institution.data || institution.data.status !== 'verified')
					fail(
						403,
						'AFFILIATION_REQUIRED',
						'Coordinator access requires a verified institution.',
					);
				placementQuery = placementQuery.eq('institution_id', institutionId);
			} else if (role === 'hostSupervisor') {
				const org = await service()
					.from('organizations')
					.select('status')
					.eq('id', actor!.profile.organization_id)
					.maybeSingle();
				if (org.error) throw org.error;
				if (org.data?.status !== 'verified')
					fail(
						403,
						'AFFILIATION_REQUIRED',
						'Supervisor access requires a verified organisation.',
					);
				placementQuery = placementQuery
					.eq('supervisor_id', actor!.id)
					.eq('organization_id', actor!.profile.organization_id);
			} else placementQuery = placementQuery.eq('student_id', actor!.id);
			const { data: placements, error: placementError } =
				await placementQuery.order('assigned_at', { ascending: false });
			if (placementError) throw placementError;
			const rows = (placements ?? []) as Dict[];
			const placementIds = rows.map((row) => String(row.id));
			if (!placementIds.length)
				return {
					placements: [],
					visits: [],
					competencies: [],
					assessments: [],
					metrics: {
						overdueVisits: 0,
						competencyGaps: 0,
						pendingAssessments: 0,
						missingHours: 0,
					},
				};
			const [visits, mappings, assessments] = await Promise.all([
				service()
					.from('coordinator_visits')
					.select('*')
					.in('placement_id', placementIds)
					.order('visit_at', { ascending: false })
					.limit(1000),
				service()
					.from('placement_competencies')
					.select('*,competencies(*,competency_frameworks(*))')
					.in('placement_id', placementIds)
					.limit(2000),
				service()
					.from('placement_assessments')
					.select('*,assessment_rubrics(name,assessment_period)')
					.in('placement_id', placementIds)
					.order('created_at', { ascending: false })
					.limit(1000),
			]);
			if (visits.error) throw visits.error;
			if (mappings.error) throw mappings.error;
			if (assessments.error) throw assessments.error;
			const studentIds = [
				...new Set(rows.map((row) => String(row.student_id))),
			];
			const [
				{ data: students, error: studentsError },
				{ data: listings, error: listingsError },
			] = await Promise.all([
				service()
					.from('profiles')
					.select('id,display_name,course')
					.in('id', studentIds),
				service()
					.from('internship_listings')
					.select('id,title,role')
					.in('id', [...new Set(rows.map((row) => String(row.internship_id)))]),
			]);
			if (studentsError) throw studentsError;
			if (listingsError) throw listingsError;
			const studentMap = new Map(
				(students ?? []).map((row) => [String((row as Dict).id), row as Dict]),
			);
			const listingMap = new Map(
				(listings ?? []).map((row) => [String((row as Dict).id), row as Dict]),
			);
			const mapped = rows.map((row) => ({
				...asDict(camel(row)),
				studentName: studentMap.get(String(row.student_id))?.display_name ?? '',
				course: studentMap.get(String(row.student_id))?.course ?? '',
				internshipTitle:
					listingMap.get(String(row.internship_id))?.title ??
					listingMap.get(String(row.internship_id))?.role ??
					'',
			}));
			const competencyRows = (mappings.data ?? []) as Dict[];
			const gapCount = competencyRows.filter((row) =>
				['not_started', 'needs_support'].includes(String(row.status)),
			).length;
			const now = Date.now();
			const overdueVisits = (visits.data ?? []).filter(
				(row) =>
					row.status === 'planned' &&
					row.visit_at &&
					Date.parse(String(row.visit_at)) < now,
			).length;
			return {
				placements: mapped,
				visits: (visits.data ?? []).map(camel),
				competencies: competencyRows.map(camel),
				assessments: (assessments.data ?? []).map(camel),
				metrics: {
					overdueVisits,
					competencyGaps: gapCount,
					pendingAssessments: (assessments.data ?? []).filter((row) =>
						['draft', 'submitted'].includes(String(row.status)),
					).length,
					missingHours: 0,
				},
			};
		}
		case 'saveSupervisionConfiguration': {
			active('universityCoordinator');
			const institutionId = String(actor!.profile.institution_id ?? '');
			const institution = await service()
				.from('institutions')
				.select('status')
				.eq('id', institutionId)
				.maybeSingle();
			if (institution.error) throw institution.error;
			if (institution.data?.status !== 'verified')
				fail(
					403,
					'AFFILIATION_REQUIRED',
					'Coordinator access requires a verified institution.',
				);
			const values = {
				institution_id: institutionId,
				programme_key:
					text(payload.programmeKey, 'Programme key', 180, false) || null,
				frequency_days: integer(
					payload.frequencyDays ?? 30,
					'Supervision frequency',
					1,
					365,
				),
				required_reports: Array.isArray(payload.requiredReports)
					? (payload.requiredReports as unknown[]).map((item) =>
							enumValue(item, 'Required report', [
								'daily',
								'weekly',
								'visit',
								'assessment',
							]),
						)
					: ['daily', 'weekly', 'visit'],
				approval_workflow: enumValue(
					payload.approvalWorkflow ?? 'hostAndCoordinator',
					'Approval workflow',
					['hostSupervisor', 'hostAndCoordinator'],
				),
				reporting_requirements: object(
					payload.reportingRequirements ?? {},
					'Reporting requirements',
				),
				active: true,
				created_by: actor!.id,
			};
			const existingConfiguration = await service()
				.from('supervision_configurations')
				.select('id')
				.eq('institution_id', institutionId)
				.eq('active', true)
				.eq('programme_key', values.programme_key ?? '')
				.maybeSingle();
			if (existingConfiguration.error) throw existingConfiguration.error;
			const result = existingConfiguration.data
				? await service()
						.from('supervision_configurations')
						.update(values)
						.eq('id', existingConfiguration.data.id)
						.select('*')
						.single()
				: await service()
						.from('supervision_configurations')
						.insert(values)
						.select('*')
						.single();
			if (result.error) throw result.error;
			await audit(
				ctx,
				'supervision_configuration_saved',
				'supervision_configuration',
				String(result.data.id),
				null,
				result.data,
			);
			return { record: camel(result.data) };
		}
		case 'saveCompetencyFramework': {
			active('universityCoordinator');
			const institutionId = String(actor!.profile.institution_id ?? '');
			const institution = await service()
				.from('institutions')
				.select('status')
				.eq('id', institutionId)
				.maybeSingle();
			if (institution.error) throw institution.error;
			if (institution.data?.status !== 'verified')
				fail(
					403,
					'AFFILIATION_REQUIRED',
					'Coordinator access requires a verified institution.',
				);
			const name = text(payload.name, 'Framework name', 180);
			const description =
				text(payload.description, 'Framework description', 5000, false) || null;
			const { data: framework, error } = await service()
				.from('competency_frameworks')
				.insert({
					institution_id: institutionId,
					programme_key:
						text(payload.programmeKey, 'Programme key', 180, false) || null,
					name,
					description,
					created_by: actor!.id,
				})
				.select('*')
				.single();
			if (error) throw error;
			const items = Array.isArray(payload.competencies)
				? (payload.competencies as unknown[])
				: [];
			if (items.length > 100)
				fail(
					400,
					'INVALID_INPUT',
					'A framework may contain at most 100 competencies.',
				);
			const records = items.map((item, index) => {
				const value = object(item, 'Competency');
				return {
					framework_id: framework.id,
					code: text(value.code ?? `C${index + 1}`, 'Competency code', 40),
					name: text(value.name, 'Competency name', 180),
					assessment_criteria: text(
						value.assessmentCriteria,
						'Assessment criteria',
						5000,
					),
					expected_proficiency: text(
						value.expectedProficiency ?? 'Developing',
						'Expected proficiency',
						80,
					),
					sort_order: index,
				};
			});
			if (records.length) {
				const result = await service().from('competencies').insert(records);
				if (result.error) throw result.error;
			}
			await audit(
				ctx,
				'competency_framework_saved',
				'competency_framework',
				String(framework.id),
				null,
				{ name, count: records.length },
			);
			return { id: framework.id, competencyCount: records.length };
		}
		case 'saveCompetencyAssessment': {
			active('hostSupervisor', 'universityCoordinator');
			const mappingId = uuid(
				payload.placementCompetencyId,
				'Placement competency ID',
			);
			const mapping = await getById(
				service(),
				'placement_competencies',
				mappingId,
			);
			const placement = await getById(
				service(),
				'placements',
				String(mapping.placement_id),
			);
			if (actor!.profile.role === 'hostSupervisor') {
				await reviewablePlacement(ctx, String(placement.id));
			} else {
				if (placement.institution_id !== actor!.profile.institution_id)
					fail(
						403,
						'FORBIDDEN',
						'This competency is outside your institution.',
					);
			}
			const status = enumValue(
				payload.status ?? 'submitted',
				'Assessment status',
				['draft', 'submitted', 'finalised'],
			);
			if (
				status === 'finalised' &&
				actor!.profile.role !== 'universityCoordinator'
			)
				fail(
					403,
					'FORBIDDEN',
					'Only a university assessor may finalise competency assessments.',
				);
			const existing = payload.id
				? await getById(
						service(),
						'competency_assessments',
						uuid(payload.id, 'Competency assessment ID'),
					)
				: null;
			if (existing?.status === 'finalised')
				fail(
					409,
					'FINALIZED_RECORD',
					'Finalised competency assessments cannot be changed.',
				);
			const values = {
				placement_competency_id: mappingId,
				assessor_id: actor!.id,
				assessor_role: actor!.profile.role,
				rating: decimal(payload.rating, 'Rating', 0, 100),
				evidence: text(payload.evidence, 'Evidence', 5000),
				comment: text(payload.comment, 'Comment', 3000, false) || null,
				status,
				submitted_at: status === 'draft' ? null : new Date().toISOString(),
				finalised_at: status === 'finalised' ? new Date().toISOString() : null,
			};
			const result = existing
				? await service()
						.from('competency_assessments')
						.update(values)
						.eq('id', existing.id)
						.eq('status', 'draft')
						.select('*')
						.maybeSingle()
				: await service()
						.from('competency_assessments')
						.insert(values)
						.select('*')
						.single();
			if (result.error) throw result.error;
			if (!result.data)
				fail(
					409,
					'FINALIZED_RECORD',
					'This competency assessment is no longer editable.',
				);
			await audit(
				ctx,
				'competency_assessment_saved',
				'competency_assessment',
				String(result.data.id),
				existing,
				result.data,
			);
			return { record: camel(result.data) };
		}
		case 'saveAssessmentRubric': {
			active('universityCoordinator');
			const institutionId = String(actor!.profile.institution_id ?? '');
			const institution = await service()
				.from('institutions')
				.select('status')
				.eq('id', institutionId)
				.maybeSingle();
			if (institution.error) throw institution.error;
			if (institution.data?.status !== 'verified')
				fail(
					403,
					'AFFILIATION_REQUIRED',
					'Coordinator access requires a verified institution.',
				);
			const criteria = Array.isArray(payload.criteria)
				? (payload.criteria as unknown[])
				: [];
			if (!criteria.length || criteria.length > 100)
				fail(
					400,
					'INVALID_INPUT',
					'A rubric must contain between 1 and 100 criteria.',
				);
			const weightTotal = criteria.reduce(
				(sum, item) => sum + Number(asDict(item).weight ?? 0),
				0,
			);
			if (Math.abs(weightTotal - 100) > 0.01)
				fail(400, 'INVALID_INPUT', 'Rubric weights must total exactly 100.');
			const { data: rubric, error } = await service()
				.from('assessment_rubrics')
				.insert({
					institution_id: institutionId,
					programme_key:
						text(payload.programmeKey, 'Programme key', 180, false) || null,
					name: text(payload.name, 'Rubric name', 180),
					assessment_period: text(
						payload.assessmentPeriod ?? 'placement',
						'Assessment period',
						80,
					),
					scoring_scale: object(
						payload.scoringScale ?? { min: 0, max: 100 },
						'Scoring scale',
					),
					recommendation_options: (Array.isArray(payload.recommendationOptions)
						? payload.recommendationOptions
						: ['pass', 'conditional', 'fail']
					).map((item) => text(item, 'Recommendation', 80)),
					created_by: actor!.id,
				})
				.select('*')
				.single();
			if (error) throw error;
			const records = criteria.map((item, index) => {
				const value = object(item, 'Criterion');
				return {
					rubric_id: rubric.id,
					name: text(value.name, 'Criterion name', 180),
					description: text(value.description, 'Criterion description', 5000),
					weight: decimal(value.weight, 'Criterion weight', 0.001, 100),
					max_score: decimal(
						value.maxScore ?? 100,
						'Maximum score',
						0.01,
						1000,
					),
					sort_order: index,
				};
			});
			const inserted = await service()
				.from('assessment_criteria')
				.insert(records);
			if (inserted.error) throw inserted.error;
			await audit(
				ctx,
				'assessment_rubric_saved',
				'assessment_rubric',
				String(rubric.id),
				null,
				{ name: rubric.name, criteria: records.length },
			);
			return { id: rubric.id, criteriaCount: records.length };
		}
		case 'savePlacementAssessment': {
			active('hostSupervisor', 'universityCoordinator');
			const placementId = uuid(payload.placementId, 'Placement ID');
			const placement = await getById(service(), 'placements', placementId);
			const rubricId = uuid(payload.rubricId, 'Rubric ID');
			const rubric = await getById(service(), 'assessment_rubrics', rubricId);
			if (rubric.institution_id !== placement.institution_id)
				fail(
					403,
					'FORBIDDEN',
					'This rubric is outside the placement institution.',
				);
			if (actor!.profile.role === 'hostSupervisor')
				await reviewablePlacement(ctx, placementId);
			else if (placement.institution_id !== actor!.profile.institution_id)
				fail(403, 'FORBIDDEN', 'This placement is outside your institution.');
			const status = enumValue(
				payload.status ?? 'submitted',
				'Assessment status',
				['draft', 'submitted', 'finalised'],
			);
			if (
				status === 'finalised' &&
				actor!.profile.role !== 'universityCoordinator'
			)
				fail(
					403,
					'FORBIDDEN',
					'Only a university assessor may finalise assessments.',
				);
			const existing = payload.id
				? await getById(
						service(),
						'placement_assessments',
						uuid(payload.id, 'Assessment ID'),
					)
				: null;
			if (existing?.status === 'finalised')
				fail(
					409,
					'FINALIZED_RECORD',
					'Finalised assessments cannot be changed.',
				);
			const criterionResult = await service()
				.from('assessment_criteria')
				.select('*')
				.eq('rubric_id', rubricId)
				.order('sort_order');
			if (criterionResult.error) throw criterionResult.error;
			const criterionRows = (criterionResult.data ?? []) as Dict[];
			const scores = Array.isArray(payload.scores)
				? (payload.scores as unknown[])
				: [];
			if (scores.length !== criterionRows.length)
				fail(
					400,
					'INVALID_INPUT',
					'Provide one score for every rubric criterion.',
				);
			const scoreMap = new Map(
				scores.map((item) => [String(asDict(item).criterionId), asDict(item)]),
			);
			let overall = 0;
			for (const criterion of criterionRows) {
				const score = scoreMap.get(String(criterion.id));
				if (!score)
					fail(400, 'INVALID_INPUT', 'A rubric criterion is missing.');
				const value = decimal(
					score.score,
					'Criterion score',
					0,
					Number(criterion.max_score),
				);
				overall +=
					(value / Number(criterion.max_score)) * Number(criterion.weight);
			}
			const values = {
				placement_id: placementId,
				rubric_id: rubricId,
				assessor_id: actor!.id,
				assessor_role: actor!.profile.role,
				assessment_period: text(
					payload.assessmentPeriod ?? rubric.assessment_period,
					'Assessment period',
					80,
				),
				status,
				overall_score: Math.round(overall * 100) / 100,
				final_recommendation:
					text(
						payload.finalRecommendation,
						'Final recommendation',
						120,
						false,
					) || null,
				comments:
					text(payload.comments, 'Assessment comments', 5000, false) || null,
				submitted_at: status === 'draft' ? null : new Date().toISOString(),
				finalised_at: status === 'finalised' ? new Date().toISOString() : null,
			};
			const result = existing
				? await service()
						.from('placement_assessments')
						.update(values)
						.eq('id', existing.id)
						.eq('status', 'draft')
						.select('*')
						.maybeSingle()
				: await service()
						.from('placement_assessments')
						.insert(values)
						.select('*')
						.single();
			if (result.error) throw result.error;
			if (!result.data)
				fail(409, 'FINALIZED_RECORD', 'This assessment is no longer editable.');
			await service()
				.from('placement_assessment_scores')
				.delete()
				.eq('assessment_id', result.data.id);
			const scoreRows = criterionRows.map((criterion) => {
				const score = scoreMap.get(String(criterion.id))!;
				return {
					assessment_id: result.data.id,
					criterion_id: criterion.id,
					score: decimal(
						score.score,
						'Criterion score',
						0,
						Number(criterion.max_score),
					),
					comment:
						text(score.comment, 'Criterion comment', 3000, false) || null,
				};
			});
			const inserted = await service()
				.from('placement_assessment_scores')
				.insert(scoreRows);
			if (inserted.error) throw inserted.error;
			await audit(
				ctx,
				'placement_assessment_saved',
				'placement_assessment',
				String(result.data.id),
				existing,
				{ ...result.data, scoreCount: scoreRows.length },
			);
			return { record: camel(result.data), overallScore: values.overall_score };
		}
		    case 'getMyCoordinatorVisits': {
      active('universityCoordinator');
      const institutionId = String(actor!.profile.institution_id ?? ''); const offset = offsetFrom(payload.cursor); const limit = 25;
      const { data: institution, error: institutionError } = await service().from('institutions').select('status').eq('id', institutionId).maybeSingle();
      if (institutionError) throw institutionError; if (institution?.status !== 'verified') fail(403, 'AFFILIATION_REQUIRED', 'Coordinator access requires a verified institution.');
      const { data, error } = await service().from('coordinator_visits').select('*').eq('institution_id', institutionId).order('visit_at', { ascending: false }).range(offset, offset + limit - 1);
      if (error) throw error;
      const visits = (data ?? []) as Dict[]; const placementIds = [...new Set(visits.map((visit) => String(visit.placement_id)))];
      const { data: placements, error: placementsError } = placementIds.length ? await service().from('placements').select('id,student_id,internship_id').in('id', placementIds).eq('institution_id', institutionId) : { data: [], error: null };
      if (placementsError) throw placementsError;
      const placementRows = (placements ?? []) as Dict[]; const studentIds = [...new Set(placementRows.map((row) => String(row.student_id)))]; const listingIds = [...new Set(placementRows.map((row) => String(row.internship_id)))];
      const [{ data: students, error: studentError }, { data: listings, error: listingError }] = await Promise.all([
        studentIds.length ? service().from('profiles').select('id,display_name,course').in('id', studentIds) : Promise.resolve({ data: [], error: null }),
        listingIds.length ? service().from('internship_listings').select('id,title,role').in('id', listingIds) : Promise.resolve({ data: [], error: null }),
      ]);
      if (studentError) throw studentError; if (listingError) throw listingError;
      const placementMap = new Map(placementRows.map((row) => [String(row.id), row])); const studentMap = new Map((students ?? []).map((row) => [String((row as Dict).id), row as Dict])); const listingMap = new Map((listings ?? []).map((row) => [String((row as Dict).id), row as Dict]));
      const mapped = visits.map((visit) => { const placement = placementMap.get(String(visit.placement_id)) ?? {}; const student = studentMap.get(String(placement.student_id)) ?? {}; const listing = listingMap.get(String(placement.internship_id)) ?? {}; return { ...asDict(camel(visit)), placementId: visit.placement_id, studentUid: placement.student_id ?? '', studentName: student.display_name ?? '', course: student.course ?? '', internshipTitle: listing.title ?? listing.role ?? '' }; });
      return { visits: mapped, nextCursor: visits.length === limit ? String(offset + limit) : null, hasMore: visits.length === limit, scanned: visits.length, limit };
    }
    case 'getMyCoordinatorPlacementDetails': {
      active('universityCoordinator');
      const placementId = uuid(payload.placementId, 'Placement ID'); const p = await getById(service(), 'placements', placementId);
      if (p.institution_id !== actor!.profile.institution_id) fail(403, 'FORBIDDEN', 'This placement is outside your institution.');
      const { data: institution, error: institutionError } = await service().from('institutions').select('status').eq('id', p.institution_id).maybeSingle();
      if (institutionError) throw institutionError; if (institution?.status !== 'verified') fail(403, 'AFFILIATION_REQUIRED', 'Coordinator access requires a verified institution.');
      const [{ data: student, error: studentError }, { data: listing, error: listingError }] = await Promise.all([
        service().from('profiles').select('display_name,course,study_year').eq('id', p.student_id).maybeSingle(),
        service().from('internship_listings').select('title,role').eq('id', p.internship_id).maybeSingle(),
      ]);
      if (studentError) throw studentError; if (listingError) throw listingError;
      const logOffset = offsetFrom(payload.logbookCursor); const skillOffset = offsetFrom(payload.skillCursor);
      const [logs, skills] = await Promise.all([
        payload.includeLogbooks === false ? Promise.resolve({ data: [], error: null }) : service().from('logbook_entries').select('id,placement_id,student_id,week,hours,topic,status,submitted_at,created_at').eq('placement_id', placementId).order('week').range(logOffset, logOffset + 24),
        payload.includeSkills === false ? Promise.resolve({ data: [], error: null }) : service().from('student_skills').select('id,student_id,name,category,description,status,practice_percent,updated_at').eq('student_id', p.student_id).order('updated_at', { ascending: false }).range(skillOffset, skillOffset + 9),
      ]);
      if (logs.error) throw logs.error; if (skills.error) throw skills.error;
      const skillsData = (skills.data ?? []) as Dict[]; const skillIds = skillsData.map((row) => String(row.id));
      const { data: endorsements, error: endorsementError } = skillIds.length ? await service().from('skill_endorsements').select('id,skill_id,supervisor_id,note,created_at').eq('placement_id', placementId).in('skill_id', skillIds).order('created_at', { ascending: false }).limit(250) : { data: [], error: null };
      if (endorsementError) throw endorsementError;
      const endorsementMap = new Map<string, Dict[]>(); for (const row of (endorsements ?? []) as Dict[]) endorsementMap.set(String(row.skill_id), [...(endorsementMap.get(String(row.skill_id)) ?? []), row]);
      const logRows = (logs.data ?? []) as Dict[]; const logHasMore = logRows.length === 25; const skillHasMore = skillsData.length === 10;
      return { placement: { id: placementId, studentUid: p.student_id, studentName: student?.display_name, studentCourse: student?.course, studentStudyYear: student?.study_year, internshipTitle: listing?.title ?? listing?.role, status: p.status, startDate: p.start_date, endDate: p.end_date }, logbooks: logRows.map((row) => ({ ...asDict(camel(row)), submittedAt: row.submitted_at ?? row.created_at })), skills: skillsData.map((row) => { const related = endorsementMap.get(String(row.id)) ?? []; return { ...asDict(camel(row)), skillId: row.id, endorsementCount: related.length, endorsements: related.slice(0, 10).map((entry) => ({ id: entry.id, supervisorUid: entry.supervisor_id, note: entry.note, createdAt: entry.created_at })), mayBeTruncated: false, endorsementsMayBeTruncated: related.length >= 10 }; }), nextLogbookCursor: logHasMore ? String(logOffset + 25) : null, hasMoreLogbooks: logHasMore, nextSkillCursor: skillHasMore ? String(skillOffset + 10) : null, hasMoreSkills: skillHasMore, limits: { logbooksPerPage: 25, skillsPerPage: 10, endorsementsPerSkill: 10 } };
    }
    case 'getMyCoordinatorSkillEndorsements': {
      active('universityCoordinator'); const placementId = uuid(payload.placementId, 'Placement ID'); const skillId = uuid(payload.skillId, 'Skill ID');
      const affiliation = await service().from('institutions').select('status').eq('id', actor!.profile.institution_id).maybeSingle();
      if (affiliation.error) throw affiliation.error; if (affiliation.data?.status !== 'verified') fail(403, 'AFFILIATION_REQUIRED', 'Coordinator access requires a verified institution.');
      const placement = await getById(service(), 'placements', placementId); if (placement.institution_id !== actor!.profile.institution_id) fail(403, 'FORBIDDEN', 'This placement is outside your institution.');
      const skill = await getById(service(), 'student_skills', skillId); if (skill.student_id !== placement.student_id) fail(404, 'NOT_FOUND', 'Skill is unavailable for this placement.');
      const offset = offsetFrom(payload.cursor); const { data, error } = await service().from('skill_endorsements').select('*').eq('placement_id', placementId).eq('skill_id', skillId).order('created_at', { ascending: false }).range(offset, offset + 24);
      if (error) throw error;
      const rows = (data ?? []) as Dict[];
      return { endorsements: rows.map((row) => ({ ...asDict(camel(row)), supervisorUid: row.supervisor_id })), nextCursor: rows.length === 25 ? String(offset + 25) : null, hasMore: rows.length === 25 };
    }
    case 'saveCoordinatorVisit': {
      active('universityCoordinator'); const placementId = uuid(payload.placementId, 'Placement ID'); const placement = await getById(service(), 'placements', placementId);
      const affiliation = await service().from('institutions').select('status').eq('id', actor!.profile.institution_id).maybeSingle();
      if (affiliation.error) throw affiliation.error; if (affiliation.data?.status !== 'verified') fail(403, 'AFFILIATION_REQUIRED', 'Coordinator access requires a verified institution.');
      if (placement.institution_id !== actor!.profile.institution_id) fail(403, 'FORBIDDEN', 'This placement is outside your institution.');
      const visitAt = parseDate(payload.visitAt, 'Visit date', false)!;
      const visitStatus = enumValue(payload.status ?? 'planned', 'Visit status', ['planned', 'completed', 'cancelled']);
      const notes = text(payload.notes, 'Visit notes', 3000, false) || null;
      if (visitStatus === 'completed' && !notes) fail(400, 'INVALID_INPUT', 'Completed visits require notes.');
      const { data, error } = await service().from('coordinator_visits').insert({ placement_id: placementId, institution_id: actor!.profile.institution_id, coordinator_id: actor!.id, visit_at: visitAt, purpose: text(payload.purpose, 'Visit purpose', 1000), notes, status: visitStatus, meeting_method: enumValue(payload.meetingMethod ?? 'physical', 'Meeting method', ['physical', 'virtual']), location: text(payload.location, 'Location or meeting link', 500, false) || null, participants: text(payload.participants, 'Participants', 2000, false) || null, discussion_notes: text(payload.discussionNotes, 'Discussion notes', 5000, false) || null, observations: text(payload.observations, 'Observations', 5000, false) || null, student_progress: text(payload.studentProgress, 'Student progress', 5000, false) || null, challenges_identified: text(payload.challengesIdentified, 'Challenges identified', 5000, false) || null, recommendations: text(payload.recommendations, 'Recommendations', 5000, false) || null, follow_up_actions: text(payload.followUpActions, 'Follow-up actions', 5000, false) || null, responsible_person: text(payload.responsiblePerson, 'Responsible person', 180, false) || null, follow_up_date: parseDate(payload.followUpDate, 'Follow-up date') }).select('id').single();
      if (error) throw error; await audit(ctx, 'supervision_visit_saved', 'coordinator_visit', String(data.id), null, { placementId, meetingMethod: payload.meetingMethod ?? 'physical', visitStatus }); return { id: data.id };
    }
    case 'getMySupportConversations': {
      active('hostSupervisor'); const { data, error } = await db!.from('support_conversations').select('*').eq('host_id', actor!.id).order('updated_at', { ascending: false }).limit(100);
      if (error) throw error; return { conversations: (data ?? []).map((row) => ({ ...asDict(camel(row)), hostUid: (row as Dict).host_id })) };
    }
    case 'getSupportConversation': {
      active('hostSupervisor', 'platformAdmin'); const conversationId = uuid(payload.id, 'Conversation ID');
      const conversation = await getById(db!, 'support_conversations', conversationId);
      if (actor!.profile.role === 'hostSupervisor' && conversation.host_id !== actor!.id) fail(403, 'FORBIDDEN', 'This conversation is not available to your account.');
      const { data, error } = await service().from('support_messages').select('id,conversation_id,sender_id,sender_role,message,created_at').eq('conversation_id', conversationId).order('created_at').limit(300);
      if (error) throw error;
      let internalNotes: Dict[] = [];
      if (actor!.profile.role === 'platformAdmin') {
        const notes = await service().from('support_internal_notes').select('id,conversation_id,author_id,note,created_at').eq('conversation_id', conversationId).order('created_at').limit(300);
        if (notes.error) throw notes.error;
        const noteRows = (notes.data ?? []) as Dict[];
        const authorIds = [...new Set(noteRows.map((row) => String(row.author_id)))];
        const authors = authorIds.length ? await service().from('profiles').select('id,display_name').in('id', authorIds) : { data: [], error: null };
        if (authors.error) throw authors.error;
        const authorNames = new Map(((authors.data ?? []) as Dict[]).map((row) => [String(row.id), String(row.display_name ?? '')]));
        internalNotes = noteRows.map((row) => ({ ...asDict(camel(row)), authorName: authorNames.get(String(row.author_id)) ?? '' }));
      }
      let activityHistory: Dict[] = [];
      if (actor!.profile.role === 'platformAdmin') {
        const history = await service().from('audit_logs').select('id,actor_id,action,target_type,target_id,before_data,after_data,created_at').eq('target_type', 'support_conversation').eq('target_id', conversationId).order('created_at', { ascending: false }).limit(100);
        if (history.error) throw history.error;
        const historyRows = (history.data ?? []) as Dict[];
        const historyActorIds = [...new Set(historyRows.map((row) => String(row.actor_id ?? '')).filter(Boolean))];
        const historyActors = historyActorIds.length ? await service().from('profiles').select('id,display_name').in('id', historyActorIds) : { data: [], error: null };
        if (historyActors.error) throw historyActors.error;
        const historyActorNames = new Map(((historyActors.data ?? []) as Dict[]).map((row) => [String(row.id), String(row.display_name ?? '')]));
        const safeSummary = (value: unknown) => {
          const source = asDict(value);
          return Object.fromEntries(['status', 'priority', 'assigneeId', 'escalated', 'changedFields', 'characterCount'].filter((key) => key in source).map((key) => [key, source[key]]));
        };
        activityHistory = historyRows.map((row) => ({ id: row.id, action: row.action, actorName: historyActorNames.get(String(row.actor_id ?? '')) ?? (row.actor_id ? 'Former account' : 'System'), before: safeSummary(row.before_data), after: safeSummary(row.after_data), createdAt: row.created_at }));
      }
      return { messages: (data ?? []).map(camel), internalNotes, activityHistory };
    }
    case 'createHostSupportConversation': {
      active('hostSupervisor'); const subject = text(payload.subject, 'Subject', 240); const message = text(payload.message, 'Message', 5000);
      const { data: conversation, error } = await db!.from('support_conversations').insert({ host_id: actor!.id, subject, status: 'open' }).select('id').single();
      if (error) throw error;
      const inserted = await db!.from('support_messages').insert({ conversation_id: conversation.id, sender_id: actor!.id, sender_role: 'hostSupervisor', message });
      if (inserted.error) throw inserted.error; return { id: conversation.id };
    }
    case 'replySupportConversation': {
      active('hostSupervisor', 'platformAdmin'); const conversationId = uuid(payload.id, 'Conversation ID'); const message = text(payload.message, 'Message', 5000);
      const { data, error } = await service().rpc('post_support_ticket_message', { p_actor_id: actor!.id, p_conversation_id: conversationId, p_message: message });
      if (error) throw error;
      return asDict(camel(data));
    }
    case 'adminUpdateSupportTicket': {
      mustAdmin(); const conversationId = uuid(payload.id, 'Conversation ID'); const input = object(payload.updates, 'Ticket updates');
      const updates: Dict = {};
      for (const key of Object.keys(input)) if (!['status', 'priority', 'assigneeId', 'escalated'].includes(key)) fail(400, 'INVALID_INPUT', 'This support ticket field is not supported.');
      if ('status' in input) updates.status = enumValue(input.status, 'Ticket status', ['open', 'inProgress', 'waitingForHost', 'waitingForAdmin', 'resolved', 'closed']);
      if ('priority' in input) updates.priority = enumValue(input.priority, 'Ticket priority', ['low', 'normal', 'high', 'urgent']);
      if ('assigneeId' in input) updates.assigneeId = input.assigneeId === null ? null : uuid(input.assigneeId, 'Assignee ID');
      if ('escalated' in input) { if (typeof input.escalated !== 'boolean') fail(400, 'INVALID_INPUT', 'Escalation must be true or false.'); updates.escalated = input.escalated; }
      if (!Object.keys(updates).length) fail(400, 'INVALID_INPUT', 'Provide at least one supported ticket update.');
      const { data, error } = await service().rpc('admin_update_support_ticket', { p_actor_id: actor!.id, p_conversation_id: conversationId, p_updates: updates });
      if (error) throw error;
      return { ticket: camel(data) };
    }
    case 'adminAddSupportInternalNote': {
      mustAdmin(); const conversationId = uuid(payload.id, 'Conversation ID'); const note = text(payload.note, 'Internal note', 5000);
      const { data, error } = await service().rpc('admin_add_support_internal_note', { p_actor_id: actor!.id, p_conversation_id: conversationId, p_note: note });
      if (error) throw error;
      return asDict(camel(data));
    }
    case 'adminSetIntegrationEndpointStatus': {
      mustAdmin(); const endpointId = uuid(payload.id, 'Endpoint ID'); const status = enumValue(payload.status, 'Endpoint status', ['active', 'paused', 'revoked']);
      const { data, error } = await service().rpc('admin_set_integration_endpoint_status', { p_actor_id: actor!.id, p_endpoint_id: endpointId, p_status: status });
      if (error) throw error;
      return asDict(camel(data));
    }
    case 'getMyInstitutionProfile': {
      mustInstitutionManager(); const institutionId = institutionScope();
      const institution = await service().from('institutions').select('id,name,type,industry,town,region,address,website,description,contact_email,official_email,official_phone,status,verification_note,accreditation_details').eq('id', institutionId).maybeSingle(); if (institution.error) throw institution.error; if (!institution.data) fail(404, 'NOT_FOUND', 'Your institution profile is unavailable.');
      const media = await service().from('institution_media').select('kind,object_key,content_type').eq('institution_id', institutionId).eq('active', true); if (media.error) throw media.error; const images: Dict = {}; for (const row of (media.data ?? []) as Dict[]) images[String(row.kind) + 'Url'] = await signedDownloadUrl(r2Config(), String(row.object_key), String(row.content_type), 300);
      return { institution: { ...asDict(camel(institution.data)), ...images } };
    }
    case 'updateMyInstitutionProfile': {
      mustInstitutionManager(); const institutionId = institutionScope(); const values = object(payload.data, 'Institution profile'); const isAdmin = actor!.profile.role === 'institutionAdmin' || actor!.profile.role === 'platformAdmin'; const allowed = new Set(['description', 'address', 'website', 'contactEmail', 'officialEmail', 'officialPhone', ...(isAdmin ? ['name', 'type', 'industry', 'town', 'region', 'accreditationDetails'] : [])]); const patch: Dict = {}; const columns: Record<string, string> = { name: 'name', type: 'type', industry: 'industry', town: 'town', region: 'region', address: 'address', website: 'website', description: 'description', contactEmail: 'contact_email', officialEmail: 'official_email', officialPhone: 'official_phone', accreditationDetails: 'accreditation_details' };
      for (const [key, value] of Object.entries(values)) { if (!allowed.has(key)) fail(400, 'INVALID_INPUT', `Institution field ${key} is not editable for this role.`); patch[columns[key]] = value; }
      const lengths: Record<string, number> = { name: 180, type: 80, industry: 120, town: 100, region: 20, address: 300, website: 400, description: 3000, contact_email: 320, official_email: 320, official_phone: 40, accreditation_details: 2000 }; for (const [column, max] of Object.entries(lengths)) if (Object.hasOwn(patch, column)) patch[column] = text(patch[column], column.replaceAll('_', ' '), max, column === 'name') || null;
      if (patch.region && !REGIONS.has(String(patch.region))) fail(400, 'INVALID_INPUT', 'Region is invalid.'); if (patch.website && !/^https:\/\//i.test(String(patch.website))) fail(400, 'INVALID_INPUT', 'Institution website must use HTTPS.'); for (const column of ['contact_email', 'official_email']) if (patch[column]) patch[column] = email(patch[column], column.replaceAll('_', ' '));
      const { data, error } = await service().from('institutions').update(patch).eq('id', institutionId).select('id,name,type,industry,town,region,address,website,description,contact_email,official_email,official_phone,status,accreditation_details').single(); if (error) throw error; await audit(ctx, 'institution_profile_updated', 'institution', institutionId, null, { fields: Object.keys(patch) }); return { institution: camel(data) };
    }
    case 'createInstitutionImageUpload': {
      mustInstitutionManager(); const institutionId = institutionScope(); const kind = enumValue(payload.kind, 'Image kind', ['logo', 'cover']); const file = fileValidation('profilePicture', payload.fileName, payload.contentType, payload.size); const key = `media/institutions/${institutionId}/${kind}/${crypto.randomUUID()}${file.extension}`; return { uploadUrl: await signedUploadUrl(r2Config(), key, file.contentType), path: key, kind, contentType: file.contentType, size: file.size, expiresIn: 300 };
    }
    case 'completeInstitutionImageUpload': {
      mustInstitutionManager(); const institutionId = institutionScope(); const kind = enumValue(payload.kind, 'Image kind', ['logo', 'cover']); const file = fileValidation('profilePicture', payload.fileName, payload.contentType, payload.size); const key = assertR2Key(payload.path, `media/institutions/${institutionId}/${kind}`, file.extension); await verifyUploadedObject(r2Config(), key, file, true); const current = await service().from('institution_media').select('id,object_key').eq('institution_id', institutionId).eq('kind', kind).eq('active', true).maybeSingle(); if (current.error) throw current.error; if (current.data) { await deleteObject(r2Config(), String((current.data as Dict).object_key)); await service().from('institution_media').update({ active: false }).eq('id', String((current.data as Dict).id)); } const { data, error } = await service().from('institution_media').insert({ institution_id: institutionId, kind, object_key: key, content_type: file.contentType, size_bytes: file.size, active: true }).select('id,kind').single(); if (error) throw error; await audit(ctx, 'institution_image_uploaded', 'institution', institutionId, null, { kind }); return { id: data.id, kind };
    }
    case 'removeInstitutionImage': {
      mustInstitutionManager(); const institutionId = institutionScope(); const kind = enumValue(payload.kind, 'Image kind', ['logo', 'cover']); const current = await service().from('institution_media').select('id,object_key').eq('institution_id', institutionId).eq('kind', kind).eq('active', true).maybeSingle(); if (current.error) throw current.error; if (!current.data) return { removed: false, kind }; await deleteObject(r2Config(), String((current.data as Dict).object_key)); const { error } = await service().from('institution_media').update({ active: false }).eq('id', String((current.data as Dict).id)); if (error) throw error; await audit(ctx, 'institution_image_removed', 'institution', institutionId, null, { kind }); return { removed: true, kind };
    }
    case 'getInstitutionConfiguration': {
      mustInstitutionManager();
      const institutionId = institutionScope();
      const programmeKey = payload.programmeKey ? text(payload.programmeKey, 'Programme key', 120) : null;
      const [{ data: programmes, error: programmeError }, { data: versions, error: versionError }, { data: templates, error: templateError }, { data: reports, error: reportError }] = await Promise.all([
        service().from('institution_programmes').select('*').eq('institution_id', institutionId).order('name'),
        service().from('institution_configuration_versions').select('*').eq('institution_id', institutionId).eq('status', 'active').order('version', { ascending: false }),
        service().from('logbook_template_versions').select('*').eq('institution_id', institutionId).eq('status', 'active').order('version', { ascending: false }),
        service().from('report_template_versions').select('*').eq('institution_id', institutionId).eq('status', 'active').order('report_type').order('version', { ascending: false }),
      ]);
      if (programmeError) throw programmeError; if (versionError) throw versionError; if (templateError) throw templateError; if (reportError) throw reportError;
      const scoped = (rows: unknown[]) => programmeKey ? rows.filter((row) => String((row as Dict).programme_key ?? '') === programmeKey || !(row as Dict).programme_key) : rows;
      return { programmes: (programmes ?? []).map(camel), configurations: scoped((versions ?? []) as unknown[]).map(camel), logbookTemplates: scoped((templates ?? []) as unknown[]).map(camel), reportTemplates: scoped((reports ?? []) as unknown[]).map(camel) };
    }
    case 'saveInstitutionConfiguration': {
      mustInstitutionManager();
      const institutionId = institutionScope();
      const data = object(payload.data, 'Institution configuration');
      const programmeKey = data.programmeKey ? text(data.programmeKey, 'Programme key', 120) : null;
      const requiredHours = decimal(data.requiredInternshipHours ?? 160, 'Required internship hours', 0, 10000);
      const weeklyFrequency = integer(data.weeklyReportingFrequency ?? 1, 'Weekly reporting frequency', 1, 52);
      const supervisionFrequency = integer(data.supervisionFrequencyDays ?? 30, 'Supervision frequency', 1, 365);
      const attendanceRule = enumValue(data.attendanceRule ?? 'daily', 'Attendance rule', ['daily', 'weekly', 'flexible']);
      const approvalWorkflow = enumValue(data.approvalWorkflow ?? 'hostSupervisor', 'Approval workflow', ['hostSupervisor', 'hostAndCoordinator']);
      const requiredFields = Array.isArray(data.requiredStudentInformation) ? data.requiredStudentInformation.map((value, index) => text(value, `Required student field ${index + 1}`, 80)) : [];
      const activityCategories = Array.isArray(data.activityCategories) ? data.activityCategories.map((value, index) => text(value, `Activity category ${index + 1}`, 100)) : [];
      if (!activityCategories.length) fail(400, 'INVALID_INPUT', 'At least one activity category is required.');
      if (new Set(activityCategories).size !== activityCategories.length) fail(400, 'INVALID_INPUT', 'Activity categories must be unique.');
      const configuration = { programmeKey, requiredInternshipHours: requiredHours, weeklyReportingFrequency: weeklyFrequency, supervisionFrequencyDays: supervisionFrequency, attendanceRule, approvalWorkflow, requiredStudentInformation: requiredFields, dailyEntryFields: Array.isArray(data.dailyEntryFields) ? data.dailyEntryFields : [], mandatoryFields: Array.isArray(data.mandatoryFields) ? data.mandatoryFields : [], activityCategories, evidenceRequirements: asDict(data.evidenceRequirements), reportFormats: Array.isArray(data.reportFormats) ? data.reportFormats : ['print', 'csv'] };
      if (JSON.stringify(configuration).length > 50000) fail(400, 'INVALID_INPUT', 'The configuration is too large.');
      let latestQuery = service().from('institution_configuration_versions').select('version').eq('institution_id', institutionId);
      latestQuery = programmeKey ? latestQuery.eq('programme_key', programmeKey) : latestQuery.is('programme_key', null);
      const latest = await latestQuery.order('version', { ascending: false }).limit(1).maybeSingle();
      if (latest.error) throw latest.error;
      const version = Number(latest.data?.version ?? 0) + 1;
      if (latest.data) { let retireQuery = service().from('institution_configuration_versions').update({ status: 'retired', effective_to: new Date().toISOString().slice(0, 10) }).eq('institution_id', institutionId).eq('status', 'active'); retireQuery = programmeKey ? retireQuery.eq('programme_key', programmeKey) : retireQuery.is('programme_key', null); const retired = await retireQuery; if (retired.error) throw retired.error; }
      const result = await service().from('institution_configuration_versions').insert({ institution_id: institutionId, programme_key: programmeKey, version, status: 'active', effective_from: new Date().toISOString().slice(0, 10), configuration, validation_summary: { valid: true, checkedAt: new Date().toISOString() }, created_by: actor!.id, published_by: actor!.id, published_at: new Date().toISOString() }).select('*').single();
      if (result.error) throw result.error;
      await audit(ctx, 'institution_configuration_published', 'institution_configuration_version', String((result.data as Dict).id), latest.data, { version, programmeKey, configuration });
      return { version: camel(result.data), historicalRecordsPreserved: true };
    }
    case 'previewInstitutionConfiguration': {
      mustInstitutionManager();
      const data = object(payload.data, 'Institution configuration preview');
      const requiredHours = decimal(data.requiredInternshipHours ?? 160, 'Required internship hours', 0, 10000);
      const weeklyFrequency = integer(data.weeklyReportingFrequency ?? 1, 'Weekly reporting frequency', 1, 52);
      const supervisionFrequency = integer(data.supervisionFrequencyDays ?? 30, 'Supervision frequency', 1, 365);
      const categories = Array.isArray(data.activityCategories) ? data.activityCategories.map((value, index) => text(value, `Activity category ${index + 1}`, 100)) : [];
      return { valid: categories.length > 0, warnings: [requiredHours === 0 ? 'Required hours are zero.' : '', weeklyFrequency > 4 ? 'Weekly reporting is less frequent than monthly.' : '', supervisionFrequency > 90 ? 'Supervision visits are more than 90 days apart.' : ''].filter(Boolean), normalized: { requiredInternshipHours: requiredHours, weeklyReportingFrequency: weeklyFrequency, supervisionFrequencyDays: supervisionFrequency, activityCategories: categories } };
    }
    case 'getInstitutionAnalytics': {
      mustInstitutionManager();
      const institutionId = institutionScope(); const filters = asDict(payload.filters);
      const programmeKey = filters.programmeKey ? text(filters.programmeKey, 'Programme key', 120) : ''; const status = filters.placementStatus ? enumValue(filters.placementStatus, 'Placement status', ['active', 'completed', 'cancelled', 'archived']) : '';
      const placementRows = await fetchAllPages((start, end) => {
        let query = service().from('placements').select('id,student_id,internship_id,organization_id,institution_id,status,start_date,end_date').eq('institution_id', institutionId);
        if (programmeKey) query = query.eq('programme_key', programmeKey); if (status) query = query.eq('status', status);
        return query.order('id', { ascending: true }).range(start, end);
      });
      const placementIds = placementRows.map((row) => String(row.id)); const studentIds = [...new Set(placementRows.map((row) => String(row.student_id)))];
      const fetchPlacementRows = async (table: string, columns: string, orderBy = 'id') => {
        const results: Dict[] = [];
        for (const placementGroup of chunks(placementIds, 200)) {
          results.push(...await fetchAllPages((start, end) => service().from(table).select(columns).in('placement_id', placementGroup).order(orderBy, { ascending: false }).order('id', { ascending: false }).range(start, end)));
        }
        return results;
      };
      const [dailyRows, attendanceRows, weeklyRows, visitRows, assessmentRows, competencyRows] = await Promise.all([
        fetchPlacementRows('logbook_daily_records', 'id,placement_id,status,hours_spent,student_id'),
        fetchPlacementRows('logbook_attendance', 'id,placement_id,status,hours_worked'),
        fetchPlacementRows('logbook_weekly_reports', 'id,placement_id,status,total_hours'),
        fetchPlacementRows('coordinator_visits', 'id,placement_id,status,visit_at,follow_up_date'),
        fetchPlacementRows('placement_assessments', 'id,placement_id,status,overall_score,assessor_role'),
        fetchPlacementRows('placement_competencies', 'id,placement_id,status'),
      ]);
      const count = (items: Dict[], key: string, value: string) => items.filter((item) => String(item[key]) === value).length;
      const scoreRows = assessmentRows.filter((item) => item.overall_score !== null && item.overall_score !== undefined); const averageScore = scoreRows.length ? Math.round(scoreRows.reduce((sum, item) => sum + Number(item.overall_score), 0) / scoreRows.length * 100) / 100 : null;
      const attendanceHours = new Map<string, number>();
      for (const row of attendanceRows) attendanceHours.set(String(row.placement_id), (attendanceHours.get(String(row.placement_id)) ?? 0) + Number(row.hours_worked ?? 0));
      const weeklyHours = new Map<string, number>();
      for (const row of weeklyRows) weeklyHours.set(String(row.placement_id), (weeklyHours.get(String(row.placement_id)) ?? 0) + Number(row.total_hours ?? 0));
      const hours = placementIds.reduce((sum, id) => sum + (attendanceHours.has(id) ? attendanceHours.get(id)! : weeklyHours.get(id) ?? 0), 0);
      const studentByPlacement = new Map(placementRows.map((row) => [String(row.id), String(row.student_id)]));
      const interventionStudentIds = new Set([
        ...dailyRows.filter((row) => row.status === 'returned').map((row) => String(row.student_id)),
        ...competencyRows.filter((row) => row.status === 'needs_support').map((row) => studentByPlacement.get(String(row.placement_id)) ?? '').filter(Boolean),
      ]);
      return { scope: { institutionId, programmeKey, placementStatus: status || null }, metrics: { placements: placementRows.length, activePlacements: count(placementRows, 'status', 'active'), completedPlacements: count(placementRows, 'status', 'completed'), students: studentIds.length, dailyRecords: dailyRows.length, pendingDailyRecords: count(dailyRows, 'status', 'pending'), approvedDailyRecords: count(dailyRows, 'status', 'approved'), weeklyReports: weeklyRows.length, pendingWeeklyReports: count(weeklyRows, 'status', 'pending'), attendanceDays: attendanceRows.length, accumulatedHours: Math.round(hours * 100) / 100, supervisionVisits: visitRows.length, completedVisits: count(visitRows, 'status', 'completed'), pendingAssessments: count(assessmentRows, 'status', 'submitted'), finalisedAssessments: count(assessmentRows, 'status', 'finalised'), averageAssessmentScore: averageScore, competencyGaps: count(competencyRows, 'status', 'needs_support'), interventionCandidates: interventionStudentIds.size }, completeness: { complete: true, rowCounts: { placements: placementRows.length, dailyRecords: dailyRows.length, attendanceDays: attendanceRows.length, weeklyReports: weeklyRows.length, visits: visitRows.length, assessments: assessmentRows.length, competencies: competencyRows.length } }, filters: { programmeKey, placementStatus: status || null }, generatedAt: new Date().toISOString() };
    }
    case 'generateInstitutionReport': {
      mustInstitutionManager();
      const institutionId = institutionScope(); const reportType = enumValue(payload.reportType ?? 'institutionSummary', 'Report type', ['studentLogbook', 'weeklyProgress', 'monthlyProgress', 'supervisorEvaluation', 'universitySupervision', 'competency', 'finalAssessment', 'institutionSummary']); const format = enumValue(payload.format ?? 'json', 'Report format', ['csv', 'json', 'print']); const filters = asDict(payload.filters); const programmeKey = filters.programmeKey ? text(filters.programmeKey, 'Programme key', 120) : '';
      const rows = await fetchAllPages((start, end) => {
        let query = service().from('placements').select('id,student_id,internship_id,organization_id,status,start_date,end_date').eq('institution_id', institutionId);
        if (programmeKey) query = query.eq('programme_key', programmeKey);
        return query.order('id', { ascending: true }).range(start, end);
      });
      const ids = rows.map((row) => String(row.id));
      const fetchReportRows = async (table: string, columns: string, orderBy = 'id') => {
        const results: Dict[] = [];
        for (const placementGroup of chunks(ids, 200)) {
          results.push(...await fetchAllPages((start, end) => service().from(table).select(columns).in('placement_id', placementGroup).order(orderBy, { ascending: false }).order('id', { ascending: false }).range(start, end)));
        }
        return results;
      };
      const [entries, assessments, visits] = await Promise.all([
        fetchReportRows('logbook_daily_records', 'id,placement_id,student_id,activity_date,category,title,hours_spent,status', 'activity_date'),
        fetchReportRows('placement_assessments', 'id,placement_id,assessor_id,assessor_role,assessment_period,status,overall_score,final_recommendation,comments'),
        fetchReportRows('coordinator_visits', 'id,placement_id,visit_at,meeting_method,status,purpose,follow_up_date', 'visit_at'),
      ]);
      const templateQuery = await service().from('report_template_versions').select('version,name,template,branding').eq('institution_id', institutionId).eq('report_type', reportType).eq('status', 'active').order('version', { ascending: false }).limit(1).maybeSingle(); if (templateQuery.error) throw templateQuery.error;
      const rowCounts = { placements: rows.length, dailyRecords: entries.length, assessments: assessments.length, visits: visits.length };
      const totalRows = Object.values(rowCounts).reduce((sum, value) => sum + value, 0);
      const report = { reportType, format, institutionId, programmeKey: programmeKey || null, generatedAt: new Date().toISOString(), template: templateQuery.data ? camel(templateQuery.data) : null, placements: rows.map(camel), dailyRecords: entries.map(camel), assessments: assessments.map(camel), visits: visits.map(camel), rowCounts, completeness: { complete: true, totalRows }, historicalValuesPreserved: true };
      const csvCell = (value: unknown) => {
        const raw = typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value ?? '');
        const safe = /^[\s]*[=+@-]/.test(raw) ? `'${raw}` : raw;
        return `"${safe.replace(/"/g, '""')}"`;
      };
      const csvRows = format === 'csv' ? [
        ...rows.map((row) => ({ recordType: 'placement', ...asDict(camel(row)) })),
        ...entries.map((row) => ({ recordType: 'dailyRecord', ...asDict(camel(row)) })),
        ...assessments.map((row) => ({ recordType: 'assessment', ...asDict(camel(row)) })),
        ...visits.map((row) => ({ recordType: 'visit', ...asDict(camel(row)) })),
      ] : [];
      const csvFields = ['recordType', ...new Set(csvRows.flatMap((row) => Object.keys(row).filter((key) => !['recordType'].includes(key))))];
      const csv = format === 'csv' ? [csvFields.map(csvCell).join(','), ...csvRows.map((row) => csvFields.map((key) => csvCell(row[key])).join(','))].join('\r\n') : null;
      const saved = await service().from('report_exports').insert({ institution_id: institutionId, programme_key: programmeKey || null, report_type: reportType, format, filters, row_count: totalRows, created_by: actor!.id }).select('id,created_at,row_count').single(); if (saved.error) throw saved.error;
      await audit(ctx, 'institution_report_generated', 'report_export', String((saved.data as Dict).id), null, { reportType, format, filters, rowCounts, totalRows, templateVersion: templateQuery.data?.version ?? null }); return { export: camel(saved.data), report, csv };
    }
    case 'getInstitutionGovernance': {
      mustInstitutionManager(); const institutionId = institutionScope(); const limit = Math.min(integer(payload.limit ?? 100, 'Audit limit', 1, 200), 200); let query = service().from('audit_logs').select('*').order('created_at', { ascending: false }).limit(limit); query = query.eq('institution_id', institutionId); const { data, error } = await query; if (error) throw error; return { entries: (data ?? []).map(camel), scope: institutionId, generatedAt: new Date().toISOString() };
    }
    case 'sendOneOffEmail': {
      mustAdmin();
      const recipientEmail = email(payload.recipientEmail, 'Recipient email');
      if (Array.isArray(payload.recipients) || payload.cc !== undefined || payload.bcc !== undefined) fail(400, 'INVALID_INPUT', 'One-off email accepts exactly one recipient and does not support CC or BCC.');
      const subject = text(payload.subject, 'Subject', 180);
      if (/[\r\n]/.test(subject)) fail(400, 'INVALID_INPUT', 'Subject must be a single line.');
      const message = oneOffMessage(payload.message);
      const idempotencyKey = oneOffIdempotencyKey(payload.idempotencyKey);
      const db = service();
      const existing = await db.from('email_one_off_messages').select('id,status,recipient_mask,requested_at,safe_failure_message,failure_code').eq('idempotency_key', idempotencyKey).maybeSingle();
      if (existing.error) throw existing.error;
      const replayResult = (row: Dict) => {
        const persistedStatus = String(row.status);
        return { idempotent: true, accepted: ['sent', 'delivered'].includes(persistedStatus), pendingReconciliation: persistedStatus === 'sending', activity: camel(row) };
      };
      if (existing.data) return replayResult(existing.data as Dict);
      const pendingForRecipient = await db.from('email_one_off_messages').select('id').eq('recipient_email', recipientEmail).eq('status', 'sending').limit(1).maybeSingle();
      if (pendingForRecipient.error) throw pendingForRecipient.error;
      if (pendingForRecipient.data) fail(409, 'OUTCOME_UNCERTAIN', 'A previous message to this address still has an uncertain provider outcome. Review its masked activity and provider records before starting another send.');
      const suppression = await db.from('email_suppressions').select('id').eq('email', recipientEmail).eq('active', true).limit(1).maybeSingle();
      if (suppression.error) throw suppression.error;
      if (suppression.data) fail(409, 'SUPPRESSED', 'This recipient is suppressed and cannot receive administrator email.');
      const recent = await db.from('email_one_off_messages').select('id', { count: 'exact', head: true }).eq('requested_by', actor!.id).gte('requested_at', new Date(Date.now() - 60_000).toISOString());
      if (recent.error) throw recent.error;
      if ((recent.count ?? 0) >= 5) fail(429, 'RATE_LIMITED', 'You have reached the one-off email limit. Please wait a minute and try again.');
      let finalSubject = subject;
      let finalMessage = message;
      let templateId: string | null = null;
      if (payload.templateId) {
        templateId = uuid(payload.templateId, 'Template ID');
        const template = await db.from('email_templates').select('id,subject,metadata,status').eq('id', templateId).maybeSingle();
        if (template.error) throw template.error;
        if (!template.data || template.data.status !== 'active') fail(409, 'INVALID_STATE', 'The selected template is not active.');
        const metadata = asDict(template.data.metadata);
        finalSubject = String(template.data.subject).replaceAll('{{message}}', message).replaceAll('{{title}}', subject).trim();
        finalMessage = String(metadata.textBody ?? message).replaceAll('{{message}}', message).replaceAll('{{title}}', subject);
      }
      const inserted = await db.from('email_one_off_messages').insert({ idempotency_key: idempotencyKey, recipient_email: recipientEmail, recipient_mask: maskEmailAddress(recipientEmail), subject: finalSubject, message_body: finalMessage, template_id: templateId, status: 'sending', requested_by: actor!.id }).select('id,status,recipient_mask,requested_at').single();
      if (inserted.error) {
        if (inserted.error.code !== '23505') throw inserted.error;
        const raced = await db.from('email_one_off_messages').select('id,status,recipient_mask,requested_at,safe_failure_message,failure_code').eq('idempotency_key', idempotencyKey).maybeSingle();
        if (raced.error) throw raced.error;
        if (!raced.data) throw inserted.error;
        return replayResult(raced.data as Dict);
      }
      const activityId = String((inserted.data as Dict).id);
      let providerRequestStarted = false;
      try {
        const rendered = renderNotificationEmail({ id: activityId, template_key: 'one_off', subject: finalSubject }, { title: finalSubject, message: finalMessage });
        providerRequestStarted = true;
        const result = await sendBrevoEmail({ to: [{ email: recipientEmail }], subject: rendered.subject, htmlContent: rendered.htmlContent, textContent: rendered.textContent, tags: ['internshipnodes', 'one-off'] });
        if (result.accepted) {
          const saved = await db.from('email_one_off_messages').update({ status: 'sent', sent_at: new Date().toISOString(), provider_message_id: result.providerMessageId, failure_code: null, safe_failure_message: null }).eq('id', activityId).eq('status', 'sending').select('id,status,recipient_mask,requested_at,sent_at,safe_failure_message').maybeSingle();
          if (saved.error || !saved.data) {
            return { idempotent: false, accepted: true, pendingReconciliation: true, activity: { id: activityId, status: 'sending', recipientMask: maskEmailAddress(recipientEmail), safeFailureMessage: 'The provider accepted the request, but its activity record is still reconciling. Do not create a new send.' } };
          }
          try { await audit(ctx, 'email_one_off_sent', 'email_one_off_message', activityId, null, { status: 'sent', recipient: maskEmailAddress(recipientEmail), provider_message_id: result.providerMessageId }); } catch { /* Provider acceptance is durable; an audit error must not downgrade it. */ }
          if (result.providerMessageId) { try { await reconcilePendingBrevoEventsForMessage(db, result.providerMessageId); } catch { /* The provider event remains pending for later reconciliation. */ } }
          return { idempotent: false, accepted: true, pendingReconciliation: false, activity: camel(saved.data) };
        }
        const failure = { status: 'failed', failure_code: result.code, safe_failure_message: result.transient ? 'The provider is temporarily unavailable. Check delivery activity before creating a new message to avoid duplicates.' : 'The provider rejected this message. Review the recipient and content, then try again.' };
        const saved = await db.from('email_one_off_messages').update(failure).eq('id', activityId).select('id,status,recipient_mask,requested_at,failure_code,safe_failure_message').single();
        if (saved.error) return { idempotent: false, accepted: false, pendingReconciliation: true, activity: { id: activityId, status: 'sending', recipientMask: maskEmailAddress(recipientEmail), safeFailureMessage: 'The provider response could not be recorded. Check activity before creating another send.' } };
        try { await audit(ctx, 'email_one_off_failed', 'email_one_off_message', activityId, null, { status: 'failed', failure_code: result.code, recipient: maskEmailAddress(recipientEmail) }); } catch { /* Keep the known provider rejection status. */ }
        return { idempotent: false, accepted: false, pendingReconciliation: false, activity: camel(saved.data) };
      } catch (cause) {
        if (providerRequestStarted) {
          const safeMessage = 'The provider outcome could not be confirmed. This request will not be resent automatically; check its activity and provider records before retrying.';
          try { await db.from('email_one_off_messages').update({ failure_code: 'provider_outcome_unknown', safe_failure_message: safeMessage }).eq('id', activityId).eq('status', 'sending'); } catch { /* Keep the durable sending state if even reconciliation metadata cannot be written. */ }
          return { idempotent: false, accepted: false, pendingReconciliation: true, activity: { id: activityId, status: 'sending', recipientMask: maskEmailAddress(recipientEmail), safeFailureMessage: safeMessage } };
        }
        await db.from('email_one_off_messages').update({ status: 'failed', failure_code: 'application_error', safe_failure_message: 'The message could not be sent. No provider response or message content is exposed.' }).eq('id', activityId).eq('status', 'sending');
        if (cause instanceof ApiError) throw cause;
        return { idempotent: false, accepted: false, pendingReconciliation: false, activity: { id: activityId, status: 'failed', recipientMask: maskEmailAddress(recipientEmail), safeFailureMessage: 'The message could not be sent. No provider response or message content is exposed.' } };
      }
    }
    case 'listEmailActivity': {
      mustAdmin();
      const pageSize = Math.min(integer(payload.pageSize ?? 25, 'Page size', 1, 50), 50);
      const page = integer(payload.page ?? 1, 'Page', 1, Math.ceil(10000 / pageSize));
      const from = (page - 1) * pageSize;
      const allowed = ['', 'queued', 'sending', 'processing', 'sent', 'delivered', 'failed', 'suppressed'];
      const status = payload.status ? enumValue(payload.status, 'Status filter', allowed.slice(1)) : '';
      const candidateLimit = Math.min(from + pageSize, 5000);
      let oneOffQuery = service().from('email_one_off_messages').select('id,recipient_mask,subject,status,failure_code,safe_failure_message,requested_at,sent_at,delivered_at', { count: 'exact' }).order('requested_at', { ascending: false }).limit(candidateLimit);
      let deliveryQuery = service().from('notification_deliveries').select('id,recipient_id,newsletter_subscription_email,email_campaign_id,email_template_key,email_category_key,status,failure_code,queued_at,last_attempt_at,processing_started_at,delivered_at', { count: 'exact' }).eq('channel', 'email').order('queued_at', { ascending: false }).limit(candidateLimit);
      if (status) { oneOffQuery = oneOffQuery.eq('status', status); deliveryQuery = deliveryQuery.eq('status', status); }
      const [oneOffResult, deliveryResult] = await Promise.all([oneOffQuery, deliveryQuery]);
      if (oneOffResult.error || deliveryResult.error) throw oneOffResult.error ?? deliveryResult.error;
      const deliveries = deliveryResult.data ?? [];
      const recipientIds = [...new Set(deliveries.map((row) => row.recipient_id).filter(Boolean).map(String))];
      const campaignIds = [...new Set(deliveries.map((row) => row.email_campaign_id).filter(Boolean).map(String))];
      const [profileResult, campaignResult] = await Promise.all([
        recipientIds.length ? service().from('profiles').select('id,email').in('id', recipientIds) : Promise.resolve({ data: [], error: null }),
        campaignIds.length ? service().from('email_campaigns').select('id,display_name').in('id', campaignIds) : Promise.resolve({ data: [], error: null }),
      ]);
      if (profileResult.error || campaignResult.error) throw profileResult.error ?? campaignResult.error;
      const profileEmails = new Map((profileResult.data ?? []).map((row) => [String(row.id), String(row.email ?? '')]));
      const campaignNames = new Map((campaignResult.data ?? []).map((row) => [String(row.id), String(row.display_name)]));
      const safeFailure = (code: unknown) => ({ missing_template: 'Automation setup needs attention.', invalid_recipient: 'The recipient address could not be validated.', active_suppression: 'The recipient is suppressed.', not_confirmed: 'The newsletter address is not confirmed.', provider_network_error: 'The email provider could not be reached.', provider_rejected: 'The provider did not accept the message.' }[String(code ?? '')] ?? 'Delivery was not completed. Review the safe delivery status in Advanced delivery operations.');
      const oneOffRecords = (oneOffResult.data ?? []).map((row) => ({ ...camel(row), source: 'one_off', label: 'One-off email', timestamp: row.requested_at, recipientMask: row.recipient_mask, safeFailureMessage: row.safe_failure_message ?? (row.status === 'failed' ? safeFailure(row.failure_code) : null), staleProcessing: row.status === 'sending' && Date.now() - Date.parse(String(row.requested_at)) >= 15 * 60 * 1000 }));
      const deliveryRecords = deliveries.map((row) => {
        const address = row.newsletter_subscription_email ? String(row.newsletter_subscription_email) : profileEmails.get(String(row.recipient_id ?? '')) ?? '';
        return {
          id: `delivery:${row.id}`, status: row.status, source: row.email_campaign_id ? 'campaign' : 'automated',
          label: row.email_campaign_id ? campaignNames.get(String(row.email_campaign_id)) ?? 'Email campaign' : row.email_template_key ?? row.email_category_key ?? 'Automated email',
          recipientMask: address ? maskEmailAddress(address) : 'Recipient unavailable', failureCode: row.failure_code,
          safeFailureMessage: ['failed', 'suppressed'].includes(String(row.status)) ? safeFailure(row.failure_code) : null,
          timestamp: row.queued_at, requestedAt: row.queued_at, lastAttemptAt: row.last_attempt_at, processingStartedAt: row.processing_started_at,
          staleProcessing: row.status === 'processing' && Date.now() - Date.parse(String(row.processing_started_at ?? row.last_attempt_at ?? row.queued_at)) >= 15 * 60 * 1000,
          deliveredAt: row.delivered_at,
        };
      });
      const records = [...oneOffRecords, ...deliveryRecords].sort((a, b) => Date.parse(String(b.timestamp ?? '')) - Date.parse(String(a.timestamp ?? '')));
      const exactTotal = (oneOffResult.count ?? 0) + (deliveryResult.count ?? 0);
      const total = Math.min(oneOffResult.count ?? 0, 5000) + Math.min(deliveryResult.count ?? 0, 5000);
      const visibleRecords = records.slice(from, from + pageSize);
      return { records: visibleRecords, total, totalAvailable: exactTotal, page, pageSize, hasMore: from + visibleRecords.length < total, windowLimited: exactTotal > total };
    }
    case 'getEmailProviderStatus': {
      mustAdmin();
      const provider = await getBrevoDiagnostics();
      return { status: provider.configured && provider.apiReachability === 'reachable' ? 'connected' : 'needs_attention', senderEmail: provider.senderEmail, lastCheckedAt: new Date().toISOString() };
    }
    case 'listAutomatedEmailTemplates': {
      mustAdmin();
      const result = await service().from('email_templates').select('id,template_key,version,category_key,locale,display_name,subject,status,updated_at').order('template_key').order('version', { ascending: false }).limit(200);
      if (result.error) throw result.error;
      return { templates: (result.data ?? []).map(camel) };
    }
    case 'getEmailAutomationHealth': {
      mustAdmin();
      const [events, settings] = await Promise.all([
        getEmailAutomationMatrix(service()),
        service().from('automation_settings').select('event_key,status,max_runs_per_hour,dedupe_window_hours').limit(500),
      ]);
      if (settings.error) throw settings.error;
      const overrides = new Map((settings.data ?? []).map((row) => [String(row.event_key), row]));
      const merged = events.map((event) => {
        const override = overrides.get(String(event.eventKey));
        if (!override) return event;
        return { ...event, status: override.status === 'paused' ? 'paused' : event.status, enabled: override.status === 'paused' ? false : event.enabled, maxRunsPerHour: override.max_runs_per_hour, dedupeWindowHours: override.dedupe_window_hours };
      });
      return { events: merged, generatedAt: new Date().toISOString() };
    }
    case 'validateEmailAutomationSetup': {
      mustAdmin();
      const [events, diagnostics] = await Promise.all([getEmailAutomationMatrix(service()), getBrevoDiagnostics()]);
      const providerStatus = diagnostics.configured && diagnostics.apiReachability === 'reachable' ? 'connected' : 'needs_attention';
      const failed = events.filter((event) => ['needs_template', 'missing_variables', 'disabled'].includes(String(event.status)));
      const external = events.filter((event) => event.status === 'externally_managed');
      return {
        dryRun: true, emailsSent: 0, checkedAt: new Date().toISOString(),
        summary: { totalEvents: events.length, passed: events.length - failed.length - external.length, needsAttention: failed.length, externallyManaged: external.length },
        provider: { status: providerStatus, senderEmail: diagnostics.senderEmail ?? null },
        checks: events,
        queuePath: { status: 'configured', description: 'Existing notification delivery ledger and service-only worker' },
        recipientRules: { status: 'configured', description: 'Role, consent, confirmation, suppression, and address checks are applied before delivery' },
      };
    }
    case 'previewEmailTemplate': {
      mustAdmin();
      const templateId = uuid(payload.id, 'Template ID');
      const result = await service().from('email_templates').select('template_key,version,subject,metadata,status').eq('id', templateId).maybeSingle();
      if (result.error) throw result.error;
      if (!result.data) fail(404, 'NOT_FOUND', 'Email template not found.');
      const sampleTitle = text(payload.sampleTitle ?? 'Sample email title', 'Sample title', 180);
      const sampleMessage = text(payload.sampleMessage ?? 'This is sample content. No email will be sent.', 'Sample message', 4000);
      const metadata = asDict(result.data.metadata);
      const bodyText = String(metadata.textBody ?? sampleMessage).replaceAll('{{title}}', sampleTitle).replaceAll('{{message}}', sampleMessage);
      const subject = String(result.data.subject).replaceAll('{{title}}', sampleTitle).replaceAll('{{message}}', sampleMessage);
      return { previewOnly: true, emailsSent: 0, templateKey: result.data.template_key, version: result.data.version, status: result.data.status, subject, bodyText };
    }
    case 'getEmailAdminDashboard': {
      mustAdmin();
      const count = async (status: string) => {
        const { count: total, error } = await service().from('notification_deliveries').select('id', { count: 'exact', head: true }).eq('channel', 'email').eq('status', status);
        if (error) throw error;
        return total ?? 0;
      };
      const [queued, processing, sent, delivered, failed, suppressed] = await Promise.all([
        count('queued'), count('processing'), count('sent'), count('delivered'), count('failed'), count('suppressed'),
      ]);
      return { generatedAt: new Date().toISOString(), totalSent: sent + delivered, delivered, failed, pending: queued + processing, suppressed };
    }
    case 'getEmailDeliveryDiagnostics': {
      mustAdmin();
      const statuses = ['queued', 'processing', 'sent', 'delivered', 'failed', 'suppressed'];
      const counts = await Promise.all(statuses.map(async (status) => {
        const { count, error } = await service().from('notification_deliveries').select('id', { count: 'exact', head: true }).eq('channel', 'email').eq('status', status);
        if (error) throw error;
        return [status, count ?? 0] as const;
      }));
      return { generatedAt: new Date().toISOString(), provider: await getBrevoDiagnostics(), deliveryCounts: Object.fromEntries(counts) };
    }
    case 'listEmailAdminRecords': {
      mustAdmin();
      const kind = enumValue(payload.kind, 'Record type', ['newsletter', 'account', 'delivery']);
      const search = text(payload.search ?? '', 'Search', 120, false).replace(/[%,()]/g, ' ').trim();
      const statusFilter = payload.status ? enumValue(payload.status, 'Status filter', ['pending_confirmation', 'active', 'unsubscribed', 'suppressed', 'subscribed', 'not_subscribed', 'queued', 'processing', 'sent', 'delivered', 'failed']) : '';
      const allowedFilters: Record<string, string[]> = { newsletter: ['pending_confirmation', 'active', 'unsubscribed', 'suppressed'], account: ['subscribed', 'not_subscribed'], delivery: ['queued', 'processing', 'sent', 'delivered', 'failed', 'suppressed'] };
      if (statusFilter && !allowedFilters[kind].includes(statusFilter)) fail(400, 'INVALID_INPUT', 'This status filter is not available for the selected record type.');
      const page = integer(payload.page ?? 1, 'Page', 1, 100000);
      const pageSize = integer(payload.pageSize ?? 25, 'Page size', 1, 50);
      const from = (page - 1) * pageSize;
      if (kind === 'newsletter') {
        let query = service().from('weekly_email_subscriptions').select('email,status,double_opt_in_status,consent_at,consent_version,confirmed_at,unsubscribed_at,created_at,updated_at', { count: 'exact' }).order('created_at', { ascending: false }).range(from, from + pageSize - 1);
        if (search) query = query.ilike('email', `%${search}%`);
        if (['pending_confirmation', 'active', 'unsubscribed', 'suppressed'].includes(statusFilter)) query = query.eq('status', statusFilter);
        const { data, count, error } = await query;
        if (error) throw error;
        const subscriberEmails = (data ?? []).map((row) => row.email).filter(Boolean);
        const suppressions = subscriberEmails.length ? await service().from('email_suppressions').select('email,reason,source,active,suppressed_at').in('email', subscriberEmails).eq('active', true).limit(pageSize) : { data: [], error: null };
        if (suppressions.error) throw suppressions.error;
        return { kind, records: (data ?? []).map((row) => ({ ...camel(row), suppression: camel((suppressions.data ?? []).find((item) => item.email === row.email) ?? null) })), total: count ?? 0, page, pageSize };
      }
      if (kind === 'account') {
        let query = service().from('email_preferences').select('profile_id,category_key,subscribed,consent_at,consent_source,consent_version,unsubscribed_at,updated_at', { count: 'exact' }).order('updated_at', { ascending: false }).range(from, from + pageSize - 1);
        if (statusFilter === 'subscribed') query = query.eq('subscribed', true);
        if (statusFilter === 'not_subscribed') query = query.eq('subscribed', false);
        if (search) {
          if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(search)) return { kind, records: [], total: 0, page, pageSize };
          query = query.eq('profile_id', search);
        }
        const { data, count, error } = await query;
        if (error) throw error;
        return { kind, records: (data ?? []).map(camel), total: count ?? 0, page, pageSize };
      }
      let query = service().from('notification_deliveries').select('id,notification_id,recipient_id,newsletter_subscription_email,email_category_key,email_template_id,email_campaign_id,status,attempt_count,provider_message_id,failure_code,last_error,queued_at,last_attempt_at,delivered_at,next_attempt_at,updated_at', { count: 'exact' }).eq('channel', 'email').order('queued_at', { ascending: false }).range(from, from + pageSize - 1);
      if (search) query = search.includes('@') ? query.ilike('newsletter_subscription_email', `%${search}%`) : query.ilike('provider_message_id', `%${search}%`);
      if (['queued', 'processing', 'sent', 'delivered', 'failed', 'suppressed'].includes(statusFilter)) query = query.eq('status', statusFilter);
      const { data, count, error } = await query;
      if (error) throw error;
      return { kind, records: (data ?? []).map(camel), total: count ?? 0, page, pageSize };
    }
    case 'requestEmailDeliveryRetry': {
      mustAdmin();
      const deliveryId = uuid(payload.deliveryId, 'Delivery ID');
      const existing = await service().from('notification_deliveries').select('id,status,attempt_count,newsletter_subscription_email,recipient_id').eq('id', deliveryId).eq('channel', 'email').maybeSingle();
      if (existing.error) throw existing.error;
      if (!existing.data) fail(404, 'NOT_FOUND', 'Email delivery record not found.');
      if (existing.data.status !== 'failed' || Number(existing.data.attempt_count) >= 5) fail(409, 'INVALID_STATE', 'Only failed email deliveries below the five-attempt limit can be retried.');
      let recipientEmail = existing.data.newsletter_subscription_email as string | null;
      if (!recipientEmail && existing.data.recipient_id) {
        const authResult = await service().auth.admin.getUserById(String(existing.data.recipient_id));
        recipientEmail = authResult.data.user?.email ?? null;
      }
      if (!recipientEmail) fail(409, 'INVALID_STATE', 'The original recipient address is unavailable; no replacement address can be supplied.');
      const { data: suppression, error: suppressionError } = await service().from('email_suppressions').select('id').eq('email', recipientEmail.toLowerCase()).eq('active', true).limit(1).maybeSingle();
      if (suppressionError) throw suppressionError;
      if (suppression) fail(409, 'SUPPRESSED', 'This recipient is suppressed and cannot be retried.');
      const retry = await service().rpc('request_email_delivery_retry_atomic', { p_delivery_id: deliveryId, p_actor_id: actor!.id });
      if (retry.error) throw retry.error;
      const data = asDict(retry.data);
      await audit(ctx, 'email_delivery_retry_requested', 'notification_delivery', deliveryId, { status: 'failed' }, { status: 'queued', attempt_count: data.attempt_count });
      return { delivery: camel(data), queued: true };
    }
    case 'resolveStaleEmailDelivery': {
      mustAdmin();
      if (payload.confirmProviderDidNotAccept !== true) fail(400, 'CONFIRMATION_REQUIRED', 'Confirm that provider logs show this delivery was not accepted before recovery.');
      const deliveryId = uuid(payload.deliveryId, 'Delivery ID');
      const existing = await service().from('notification_deliveries').select('id,status,attempt_count,processing_started_at,last_attempt_at,queued_at,email_campaign_id').eq('id', deliveryId).eq('channel', 'email').maybeSingle();
      if (existing.error) throw existing.error;
      if (!existing.data || existing.data.status !== 'processing') fail(409, 'INVALID_STATE', 'Only a currently processing delivery can be reviewed.');
      const startedAt = String(existing.data.processing_started_at ?? existing.data.last_attempt_at ?? existing.data.queued_at ?? '');
      if (!startedAt || !Number.isFinite(Date.parse(startedAt)) || Date.now() - Date.parse(startedAt) < 15 * 60 * 1000) fail(409, 'NOT_STALE', 'This delivery has not been processing long enough for manual recovery.');
      let update = service().from('notification_deliveries').update({ status: 'failed', processing_started_at: null, processing_lease_id: null, next_attempt_at: null, failure_code: 'stale_processing_manual_review', last_error: 'Administrator confirmed provider did not accept this stale delivery; retry only after provider verification.', updated_at: new Date().toISOString() }).eq('id', deliveryId).eq('channel', 'email').eq('status', 'processing');
      if (existing.data.processing_started_at) update = update.eq('processing_started_at', existing.data.processing_started_at);
      else update = update.is('processing_started_at', null).eq('last_attempt_at', existing.data.last_attempt_at);
      const { data, error } = await update.select('id,status,attempt_count,failure_code,updated_at').maybeSingle();
      if (error) throw error;
      if (!data) fail(409, 'INVALID_STATE', 'The delivery state changed before recovery. Refresh and review it again.');
      if (existing.data.email_campaign_id) await finalizeEmailCampaignIfSettled(service(), String(existing.data.email_campaign_id));
      await audit(ctx, 'email_stale_delivery_reconciled', 'notification_delivery', deliveryId, { status: 'processing' }, { status: 'failed', attempt_count: data.attempt_count, provider_not_accepted_confirmed: true });
      return { delivery: camel(data), requiresProviderVerificationBeforeRetry: true };
    }
    case 'resolveStaleOneOffEmail': {
      mustAdmin();
      if (payload.confirmProviderDidNotAccept !== true) fail(400, 'CONFIRMATION_REQUIRED', 'Confirm that provider logs show this one-off message was not accepted before recovery.');
      const messageId = uuid(payload.id, 'One-off email ID');
      const existing = await service().from('email_one_off_messages').select('id,status,recipient_mask,requested_at').eq('id', messageId).maybeSingle();
      if (existing.error) throw existing.error;
      if (!existing.data || existing.data.status !== 'sending') fail(409, 'INVALID_STATE', 'Only an uncertain one-off request can be reconciled.');
      const requestedAt = String(existing.data.requested_at ?? '');
      if (!requestedAt || !Number.isFinite(Date.parse(requestedAt)) || Date.now() - Date.parse(requestedAt) < 15 * 60 * 1000) fail(409, 'NOT_STALE', 'This one-off request has not been pending long enough for manual recovery.');
      const safeMessage = 'Administrator confirmed provider logs show no acceptance. A new send remains a separate action.';
      const resolved = await service().from('email_one_off_messages').update({ status: 'failed', failure_code: 'stale_processing_manual_review', safe_failure_message: safeMessage }).eq('id', messageId).eq('status', 'sending').eq('requested_at', requestedAt).select('id,status,recipient_mask,requested_at,failure_code,safe_failure_message').maybeSingle();
      if (resolved.error) throw resolved.error;
      if (!resolved.data) fail(409, 'INVALID_STATE', 'The one-off request changed during review. Refresh and inspect it again.');
      await audit(ctx, 'email_one_off_stale_reconciled', 'email_one_off_message', messageId, { status: 'sending' }, { status: 'failed', recipient: existing.data.recipient_mask, provider_not_accepted_confirmed: true });
      return { activity: camel(resolved.data), requiresProviderVerificationBeforeRetry: true };
    }
    case 'manageEmailSubscriber': {
      mustAdmin();
      const address = email(payload.email, 'Subscriber email');
      const decision = enumValue(payload.decision, 'Subscriber action', ['unsubscribe', 'suppress', 'clear_manual_suppression']);
      const { data: subscription, error: subscriptionError } = await service().from('weekly_email_subscriptions').select('email,status').eq('email', address).maybeSingle();
      if (subscriptionError) throw subscriptionError;
      if (!subscription) fail(404, 'NOT_FOUND', 'Newsletter subscriber not found.');
      const now = new Date().toISOString();
      if (decision === 'unsubscribe') {
        const { error } = await service().from('weekly_email_subscriptions').update({ status: 'unsubscribed', unsubscribed_at: now, confirmation_token_hash: null, confirmation_expires_at: null, unsubscribe_token_hash: null }).eq('email', address);
        if (error) throw error;
        const { error: eventError } = await service().from('newsletter_subscription_events').insert({ email: address, event_type: 'unsubscribed', source: 'admin', details: { actor_id: actor!.id } });
        if (eventError) throw eventError;
      } else if (decision === 'suppress') {
        const { data: current, error } = await service().from('email_suppressions').select('id').eq('email', address).eq('active', true).maybeSingle();
        if (error) throw error;
        if (current) fail(409, 'ALREADY_SUPPRESSED', 'This subscriber already has an active suppression.');
        const reason = enumValue(payload.reason ?? 'manual', 'Suppression reason', ['manual', 'abuse', 'other']);
        const { error: insertError } = await service().from('email_suppressions').insert({ email: address, subscription_email: address, reason, source: 'admin', created_by: actor!.id, notes: text(payload.notes ?? '', 'Suppression notes', 1000, false) || null });
        if (insertError) throw insertError;
        const { error: updateError } = await service().from('weekly_email_subscriptions').update({ status: 'suppressed' }).eq('email', address);
        if (updateError) throw updateError;
        const { error: eventError } = await service().from('newsletter_subscription_events').insert({ email: address, event_type: 'suppressed', source: 'admin', details: { reason } });
        if (eventError) throw eventError;
      } else {
        const { data, error } = await service().from('email_suppressions').update({ active: false, cleared_at: now, cleared_by: actor!.id }).eq('email', address).eq('active', true).eq('source', 'admin').eq('reason', 'manual').select('id').maybeSingle();
        if (error) throw error;
        if (!data) fail(409, 'INVALID_STATE', 'Only an active administrator-created manual suppression can be cleared here.');
        const { error: eventError } = await service().from('newsletter_subscription_events').insert({ email: address, event_type: 'suppression_cleared', source: 'admin', details: { actor_id: actor!.id } });
        if (eventError) throw eventError;
      }
      await audit(ctx, `email_subscriber_${decision}`, 'weekly_email_subscription', address, { status: subscription.status }, { decision });
      return { email: address, decision };
    }
    case 'reviewEmailCampaign': {
      mustAdmin();
      const campaignId = uuid(payload.id, 'Campaign ID');
      const decision = enumValue(payload.decision, 'Announcement decision', ['submit', 'approve', 'publish', 'return', 'cancel']);
      const { data: campaign, error } = await service().from('email_campaigns').select('id,campaign_key,display_name,status,created_by,metadata,approved_by,approved_at,updated_at').eq('id', campaignId).maybeSingle();
      if (error) throw error;
      if (!campaign) fail(404, 'NOT_FOUND', 'Announcement not found.');
      const metadata = asDict(campaign.metadata);
      const current = campaign.status === 'approved' && campaign.approved_by ? (String(metadata.reviewState ?? '') === 'published' ? 'published' : 'approved') : String(metadata.reviewState ?? 'draft');
      const target = ({ submit: 'pending_approval', approve: 'approved', publish: 'published', return: 'draft', cancel: 'cancelled' } as Record<string, string>)[decision];
      const nextStatus = ({ submit: 'draft', approve: 'approved', publish: 'approved', return: 'draft', cancel: 'cancelled' } as Record<string, string>)[decision];
      const allowed: Record<string, string[]> = { submit: ['draft'], approve: ['pending_approval'], publish: ['approved'], return: ['pending_approval'], cancel: ['draft', 'pending_approval', 'approved'] };
      if (decision === 'cancel' && campaign.status === 'sending') fail(409, 'CAMPAIGN_ALREADY_SENDING', 'Delivery has started; this campaign can no longer be cancelled safely.');
      if (!allowed[decision].includes(current)) fail(409, 'INVALID_STATE', 'This announcement is not in a state that allows that action.');
      const now = new Date().toISOString();
      const nextMetadata = { ...metadata, reviewState: target, [`${decision}By`]: actor!.id, [`${decision}At`]: now };
      const saved = await service().from('email_campaigns').update({ metadata: nextMetadata, status: nextStatus, updated_by: actor!.id, ...(decision === 'approve' ? { approved_by: actor!.id, approved_at: now } : {}), ...(decision === 'return' || decision === 'cancel' ? { approved_by: null, approved_at: null, launched_by: null, launched_at: null, completed_at: null } : {}) }).eq('id', campaignId).eq('status', campaign.status).eq('updated_at', campaign.updated_at).select('id,campaign_key,display_name,status,metadata,approved_by,approved_at,updated_at').maybeSingle();
      if (saved.error) throw saved.error;
      if (!saved.data) fail(409, 'INVALID_STATE', 'The announcement changed during review. Refresh before taking another action.');
      await audit(ctx, `email_announcement_${decision}`, 'email_campaign', campaignId, { review_state: current }, { review_state: target });
      return { campaign: camel(saved.data), deliveryStarted: false };
    }
    case 'reconcileEmailCampaignState': {
      mustAdmin(); const campaignId = uuid(payload.id, 'Campaign ID');
      const current = await service().from('email_campaigns').select('id,status,metadata,approved_by,approved_at,updated_at').eq('id', campaignId).maybeSingle();
      if (current.error) throw current.error;
      if (!current.data) fail(404, 'NOT_FOUND', 'Campaign not found.');
      const metadata = asDict(current.data.metadata);
      if (current.data.status !== 'draft' || !['approved', 'published'].includes(String(metadata.reviewState ?? ''))) fail(409, 'INVALID_STATE', 'Only an approval-state mismatch can be reconciled.');
      const hasApprovalEvidence = Boolean(current.data.approved_by && current.data.approved_at);
      const nextMetadata = hasApprovalEvidence ? metadata : { ...metadata, reviewState: 'pending_approval', reconciledAt: new Date().toISOString() };
      const saved = await service().from('email_campaigns').update({ status: hasApprovalEvidence ? 'approved' : 'draft', metadata: nextMetadata, approved_by: hasApprovalEvidence ? current.data.approved_by : null, approved_at: hasApprovalEvidence ? current.data.approved_at : null, updated_by: actor!.id }).eq('id', campaignId).eq('status', 'draft').eq('updated_at', current.data.updated_at).select('id,status,metadata,approved_by,approved_at,updated_at').maybeSingle();
      if (saved.error) throw saved.error;
      if (!saved.data) fail(409, 'INVALID_STATE', 'The campaign changed during reconciliation. Refresh before trying again.');
      await audit(ctx, 'email_campaign_state_reconciled', 'email_campaign', campaignId, { status: 'draft', review_state: metadata.reviewState }, { status: saved.data.status, review_state: nextMetadata.reviewState });
      return { campaign: camel(saved.data), reconciled: true, requiresApproval: !hasApprovalEvidence };
    }
    case 'previewEmailCampaign': {
      mustAdmin(); const campaignId = uuid(payload.id, 'Campaign ID');
      const campaignResult = await service().from('email_campaigns').select('id,campaign_key,display_name,status,category_key,target_roles,include_newsletter_subscribers,template_id,metadata').eq('id', campaignId).maybeSingle();
      if (campaignResult.error) throw campaignResult.error;
      if (!campaignResult.data) fail(404, 'NOT_FOUND', 'Campaign not found.');
      if (campaignResult.data.status === 'cancelled') fail(409, 'INVALID_STATE', 'Cancelled campaigns cannot be previewed for launch.');
      const category = await service().from('email_categories').select('enabled,category_type').eq('category_key', campaignResult.data.category_key).maybeSingle();
      if (category.error) throw category.error;
      if (!category.data?.enabled || category.data.category_type !== 'optional') fail(409, 'INVALID_STATE', 'Campaign category is unavailable.');
      const template = campaignResult.data.template_id ? await service().from('email_templates').select('id,template_key,status,subject,metadata').eq('id', campaignResult.data.template_id).maybeSingle() : { data: null, error: null };
      if (template.error) throw template.error;
      if (!template.data || template.data.status !== 'active') fail(409, 'INVALID_STATE', 'An active template is required before campaign preview.');
      const rows = await emailCampaignAudienceRows(service(), campaignResult.data, campaignId);
      const metadata = asDict(campaignResult.data.metadata);
      const sampleTitle = String(metadata.subject ?? campaignResult.data.display_name);
      const sampleMessage = String(metadata.textBody ?? metadata.body ?? '');
      const rendered = renderCampaignEmail(template.data as Dict, sampleTitle, sampleMessage, 'there', null, false);
      return {
        previewOnly: true, emailsSent: 0, campaignId, recipientCount: rows.length,
        audience: { accountRecipients: rows.filter((row) => row.recipient_id).length, confirmedNewsletterRecipients: rows.filter((row) => row.newsletter_subscription_email).length },
        subject: rendered.subject,
        bodyText: rendered.bodyText,
        campaign: { name: campaignResult.data.display_name, status: campaignResult.data.status, category: campaignResult.data.category_key },
      };
    }
    case 'launchEmailCampaign': {
      mustAdmin(); const campaignId = uuid(payload.id, 'Campaign ID');
      const existing = await service().from('email_campaigns').select('id,campaign_key,status,category_key,target_roles,include_newsletter_subscribers,template_id,metadata,created_by,approved_by,scheduled_at').eq('id', campaignId).maybeSingle(); if (existing.error) throw existing.error; if (!existing.data) fail(404, 'NOT_FOUND', 'Campaign not found.');
      if (!['approved', 'scheduled'].includes(String(existing.data.status))) fail(409, 'INVALID_STATE', 'Only approved or scheduled campaigns can be launched.');
      const existingMetadata = asDict(existing.data.metadata);
      if (!['approved', 'published'].includes(String(existingMetadata.reviewState ?? '')) || !existing.data.approved_by) fail(403, 'APPROVAL_REQUIRED', 'A campaign requires administrator approval before launch.');
      if (existing.data.scheduled_at && Date.parse(String(existing.data.scheduled_at)) > Date.now()) fail(409, 'NOT_DUE', 'This campaign is scheduled for a future time.');
      const category = await service().from('email_categories').select('category_type,enabled').eq('category_key', existing.data.category_key).maybeSingle(); if (category.error) throw category.error; if (!category.data?.enabled || category.data.category_type !== 'optional') fail(409, 'INVALID_STATE', 'Campaign category is unavailable.');
      const template = existing.data.template_id ? await service().from('email_templates').select('id,status').eq('id', existing.data.template_id).maybeSingle() : { data: null, error: null }; if (template.error) throw template.error; if (!template.data || template.data.status !== 'active') fail(409, 'INVALID_STATE', 'An active template is required before launch.');
      const expectedRecipientCount = integer(payload.expectedRecipientCount, 'Expected recipient count', 0, 5000);
      const rows = await emailCampaignAudienceRows(service(), existing.data, campaignId);
      if (rows.length !== expectedRecipientCount) fail(409, 'AUDIENCE_CHANGED', 'The eligible audience changed since preview. Review the updated recipient count and confirm again.');
      const launched = await service().rpc('launch_email_campaign_with_deliveries', { p_campaign_id: campaignId, p_actor_id: actor!.id, p_deliveries: rows });
      if (launched.error) throw launched.error;
      const launchedCampaign = asDict(launched.data);
      const status = String(launchedCampaign.status ?? 'sending');
      const recipientCount = Number(launchedCampaign.recipient_count ?? rows.length);
      await audit(ctx, 'email_campaign_launched', 'email_campaign', campaignId, { status: existing.data.status }, { status, recipientCount });
      return { campaign: { id: campaignId, status }, recipientCount, idempotent: false };
    }
    case 'getEmailCampaignAnalytics': {
      mustAdmin(); const campaignId = uuid(payload.id, 'Campaign ID'); const result = await service().from('notification_deliveries').select('status', { count: 'exact' }).eq('email_campaign_id', campaignId).limit(5000); if (result.error) throw result.error; const counts: Record<string, number> = {}; for (const row of result.data ?? []) counts[String(row.status)] = (counts[String(row.status)] ?? 0) + 1; return { campaignId, counts, total: result.count ?? 0 };
    }
    case 'brevoWebhook': {
      const eventId = text(payload.eventId, 'Provider event ID', 240); const event = enumValue(payload.event, 'Provider event', ['delivered', 'hard_bounce', 'soft_bounce', 'spam', 'blocked', 'invalid']); const address = payload.email ? email(payload.email) : ''; const messageId = text(payload.messageId ?? '', 'Provider message ID', 240, false); const signed = `${eventId}:${event}:${address}:${messageId}`; const secret = env('BREVO_WEBHOOK_SECRET', false); if (!secret || !ctx.webhookSignature || (await hmacHex(secret, signed)) !== ctx.webhookSignature) fail(401, 'INVALID_WEBHOOK', 'Provider webhook signature is invalid.');
      const eventPayload = { provider: 'brevo', provider_event_id: eventId, event_type: event, email: address || null, provider_message_id: messageId || null, payload: { event, email: address || null, messageId: messageId || null } };
      const inserted = await service().from('email_provider_events').insert(eventPayload).select('id,processed_at').maybeSingle();
      if (inserted.error && inserted.error.code !== '23505') throw inserted.error;
      if (inserted.error?.code === '23505') {
        const existing = await service().from('email_provider_events').select('id,processed_at').eq('provider', 'brevo').eq('provider_event_id', eventId).maybeSingle();
        if (existing.error) throw existing.error;
        if (existing.data?.processed_at) return { accepted: true, duplicate: true };
      }
      if (address && ['hard_bounce', 'spam', 'blocked', 'invalid'].includes(event)) {
        const current = await service().from('email_suppressions').select('id').eq('email', address).eq('active', true).limit(1).maybeSingle();
        if (current.error) throw current.error;
        if (!current.data) {
          const suppression = await service().from('email_suppressions').insert({ email: address, reason: event === 'spam' ? 'spam_complaint' : 'hard_bounce', source: 'provider' }).select('id').maybeSingle();
          if (suppression.error && suppression.error.code !== '23505') throw suppression.error;
          if (suppression.error?.code === '23505') {
            const raced = await service().from('email_suppressions').select('id').eq('email', address).eq('active', true).limit(1).maybeSingle();
            if (raced.error || !raced.data) throw raced.error ?? new Error('Provider suppression could not be recorded.');
          }
        }
      }
      if (messageId) {
        const reconciled = await reconcilePendingBrevoEventsForMessage(service(), messageId);
        if (!reconciled) return { accepted: true, duplicate: false, pendingReconciliation: true };
      } else {
        const processed = await service().from('email_provider_events').update({ processed_at: new Date().toISOString() }).eq('provider', 'brevo').eq('provider_event_id', eventId).is('processed_at', null);
        if (processed.error) throw processed.error;
      }
      return { accepted: true, duplicate: false };
    }
    case 'getEmailSystemConfiguration': {
      mustAdmin();
      const [{ data: categories, error: categoriesError }, { data: templates, error: templatesError }, { data: campaigns, error: campaignsError }] = await Promise.all([
        service().from('email_categories').select('category_key,display_name,description,category_type,eligible_roles,enabled,created_at,updated_at').order('category_key').limit(100),
        service().from('email_templates').select('id,template_key,version,category_key,locale,display_name,subject,provider_key,provider_template_id,status,metadata,created_by,created_at,updated_at').order('template_key').order('version', { ascending: false }).limit(200),
        service().from('email_campaigns').select('id,campaign_key,display_name,category_key,template_id,target_roles,include_newsletter_subscribers,status,scheduled_at,metadata,created_by,approved_by,approved_at,launched_by,launched_at,completed_at,updated_by,created_at,updated_at').order('created_at', { ascending: false }).limit(200),
      ]);
      if (categoriesError) throw categoriesError;
      if (templatesError) throw templatesError;
      if (campaignsError) throw campaignsError;
      return { categories: (categories ?? []).map(camel), templates: (templates ?? []).map(camel), campaigns: (campaigns ?? []).map(camel) };
    }
    case 'upsertEmailCategory': {
      mustAdmin();
      const categoryKey = text(payload.categoryKey, 'Category key', 64);
      if (!/^[a-z][a-z0-9_.-]{1,63}$/.test(categoryKey)) fail(400, 'INVALID_INPUT', 'Category key is invalid.');
      const displayName = text(payload.displayName, 'Category name', 120);
      const description = text(payload.description ?? '', 'Category description', 1000, false);
      if (payload.categoryType !== undefined && payload.categoryType !== 'optional') fail(400, 'INVALID_INPUT', 'Mandatory transactional and security categories cannot be changed through optional-category configuration.');
      const eligibleRoles = emailRoleList(payload.eligibleRoles, 'Eligible roles', false);
      const enabled = payload.enabled === undefined ? true : payload.enabled;
      if (typeof enabled !== 'boolean') fail(400, 'INVALID_INPUT', 'enabled must be boolean.');
      const existing = await service().from('email_categories').select('category_type').eq('category_key', categoryKey).maybeSingle();
      if (existing.error) throw existing.error;
      if (existing.data && existing.data.category_type !== 'optional') fail(400, 'INVALID_INPUT', 'Mandatory transactional and security categories are immutable through this action.');
      const saved = await service().from('email_categories').upsert({
        category_key: categoryKey, display_name: displayName, description, category_type: 'optional',
        eligible_roles: eligibleRoles, enabled, updated_by: actor!.id,
        ...(!existing.data ? { created_by: actor!.id } : {}),
      }, { onConflict: 'category_key' }).select('category_key,display_name,description,category_type,eligible_roles,enabled,updated_at').single();
      if (saved.error) throw saved.error;
      await audit(ctx, 'email_category_updated', 'email_category', categoryKey, null, { eligible_roles: eligibleRoles, enabled });
      return { category: camel(saved.data) };
    }
    case 'upsertEmailTemplate': {
      mustAdmin();
      const templateKey = text(payload.templateKey, 'Template key', 64);
      if (!/^[a-z][a-z0-9_.-]{1,63}$/.test(templateKey)) fail(400, 'INVALID_INPUT', 'Template key is invalid.');
      const version = integer(payload.version, 'Template version', 1, 10000);
      const categoryKey = text(payload.categoryKey, 'Category key', 64);
      const category = await service().from('email_categories').select('category_type').eq('category_key', categoryKey).maybeSingle();
      if (category.error) throw category.error;
      if (!category.data) fail(404, 'NOT_FOUND', 'Email category not found.');
      const existing = await service().from('email_templates').select('id').eq('template_key', templateKey).eq('version', version).maybeSingle();
      if (existing.error) throw existing.error;
      if (existing.data) fail(409, 'TEMPLATE_VERSION_IMMUTABLE', 'This template version already exists. Create a new version to change content; use the status controls to activate or archive it.');
      const providerKey = text(payload.providerKey ?? '', 'Provider key', 40, false).toLowerCase() || null;
      if (providerKey && !/^[a-z][a-z0-9_.-]{1,39}$/.test(providerKey)) fail(400, 'INVALID_INPUT', 'Provider key is invalid.');
      const providerTemplateId = text(payload.providerTemplateId ?? '', 'Provider template ID', 160, false) || null;
      const status = enumValue(payload.status ?? 'draft', 'Template status', ['draft', 'active', 'archived']);
      const saved = await service().from('email_templates').upsert({
        template_key: templateKey, version, category_key: categoryKey,
        locale: text(payload.locale ?? 'en', 'Template locale', 12),
        display_name: text(payload.displayName, 'Template name', 160),
        subject: text(payload.subject, 'Email subject', 180), provider_key: providerKey,
        provider_template_id: providerTemplateId, status, metadata: emailMetadata(payload.metadata, 'Template metadata'),
        created_by: actor!.id,
      }, { onConflict: 'template_key,version' }).select('id,template_key,version,category_key,locale,display_name,subject,provider_key,provider_template_id,status,metadata,created_by,created_at,updated_at').single();
      if (saved.error) throw saved.error;
      await audit(ctx, 'email_template_metadata_updated', 'email_template', String((saved.data as Dict).id), null, { template_key: templateKey, version, category_key: categoryKey });
      return { template: camel(saved.data) };
    }
    case 'setEmailTemplateStatus': {
      mustAdmin();
      const templateId = uuid(payload.id, 'Template ID');
      const status = enumValue(payload.status, 'Template status', ['draft', 'active', 'archived']);
      const { data: template, error } = await service().from('email_templates').select('id,template_key,version,status').eq('id', templateId).maybeSingle();
      if (error) throw error;
      if (!template) fail(404, 'NOT_FOUND', 'Email template not found.');
      if (status === 'active') {
        const { error: deactivateError } = await service().from('email_templates').update({ status: 'draft' }).eq('template_key', template.template_key).eq('status', 'active').neq('id', templateId);
        if (deactivateError) throw deactivateError;
      }
      const { data, error: updateError } = await service().from('email_templates').update({ status }).eq('id', templateId).select('id,template_key,version,status,updated_at').single();
      if (updateError) throw updateError;
      await audit(ctx, 'email_template_status_changed', 'email_template', templateId, { status: template.status }, { status });
      return { template: camel(data) };
    }
    case 'upsertEmailCampaign': {
      mustAdmin();
      const campaignKey = text(payload.campaignKey, 'Campaign key', 64);
      if (!/^[a-z][a-z0-9_.-]{1,63}$/.test(campaignKey)) fail(400, 'INVALID_INPUT', 'Campaign key is invalid.');
      const categoryKey = text(payload.categoryKey, 'Category key', 64);
      const category = await service().from('email_categories').select('category_type,eligible_roles,enabled').eq('category_key', categoryKey).maybeSingle();
      if (category.error) throw category.error;
      if (!category.data || category.data.category_type !== 'optional') fail(400, 'INVALID_INPUT', 'Campaigns must use an optional email category.');
      if (!category.data.enabled) fail(400, 'INVALID_INPUT', 'Campaigns cannot use a disabled email category.');
      const targetRoles = emailRoleList(payload.targetRoles, 'Target roles');
      const eligibleRoles = category.data.eligible_roles as string[];
      if (targetRoles.some((role) => !eligibleRoles.includes(role))) fail(400, 'INVALID_INPUT', 'Campaign target roles must be eligible for the selected email category.');
      const includeNewsletterSubscribers = payload.includeNewsletterSubscribers ?? false;
      if (typeof includeNewsletterSubscribers !== 'boolean') fail(400, 'INVALID_INPUT', 'includeNewsletterSubscribers must be boolean.');
      if (includeNewsletterSubscribers && categoryKey !== 'weekly_placement_updates') fail(400, 'INVALID_INPUT', 'Confirmed weekly newsletter consent may only be used for weekly placement updates.');
      if (targetRoles.length === 0 && !includeNewsletterSubscribers) fail(400, 'INVALID_INPUT', 'Campaign metadata must identify at least one eligible audience.');
      const status = enumValue(payload.status ?? 'draft', 'Campaign status', ['draft', 'scheduled', 'cancelled']);
      let scheduledAt: string | null = null;
      if (payload.scheduledAt !== undefined && payload.scheduledAt !== null && payload.scheduledAt !== '') {
        const scheduledInput = text(payload.scheduledAt, 'Scheduled time', 40);
        const instant = new Date(scheduledInput);
        if (Number.isNaN(instant.getTime())) fail(400, 'INVALID_INPUT', 'Scheduled time must be a valid timestamp.');
        scheduledAt = instant.toISOString();
      }
      if (status === 'scheduled' && !scheduledAt) fail(400, 'INVALID_INPUT', 'Scheduled campaigns require a scheduled time.');
      const templateId = payload.templateId ? uuid(payload.templateId, 'Template ID') : null;
      if (templateId) {
        const template = await service().from('email_templates').select('category_key,status').eq('id', templateId).maybeSingle();
        if (template.error) throw template.error;
        if (!template.data || template.data.category_key !== categoryKey || template.data.status === 'archived') fail(400, 'INVALID_INPUT', 'The selected template is not available for this campaign category.');
      }
      const campaignId = payload.id ? uuid(payload.id, 'Campaign ID') : null;
      let creatorId = actor!.id;
      let priorCampaignMetadata: Dict = {};
      let campaignUpdatedAt: string | null = null;
      if (campaignId) {
        const existing = await service().from('email_campaigns').select('created_by,metadata,updated_at').eq('id', campaignId).maybeSingle();
        if (existing.error) throw existing.error;
        if (!existing.data) fail(404, 'NOT_FOUND', 'Campaign not found.');
        if (String(asDict(existing.data.metadata).reviewState ?? 'draft') !== 'draft') fail(409, 'INVALID_STATE', 'Announcements cannot be edited after submission for review. Return them to draft first.');
        creatorId = String(existing.data.created_by);
        priorCampaignMetadata = asDict(existing.data.metadata);
        campaignUpdatedAt = String(existing.data.updated_at);
      }
      const campaignMetadata = emailMetadata(payload.metadata, 'Campaign metadata');
      const reviewKeys = ['reviewState', 'submitBy', 'submitAt', 'approveBy', 'approveAt', 'publishBy', 'publishAt', 'returnBy', 'returnAt', 'cancelBy', 'cancelAt'];
      for (const key of reviewKeys) delete campaignMetadata[key];
      if (campaignId) {
        for (const key of reviewKeys) if (priorCampaignMetadata[key] !== undefined) campaignMetadata[key] = priorCampaignMetadata[key];
      } else campaignMetadata.reviewState = 'draft';
      const values = {
        campaign_key: campaignKey, display_name: text(payload.displayName, 'Campaign name', 160),
        category_key: categoryKey, template_id: templateId, target_roles: targetRoles,
        include_newsletter_subscribers: includeNewsletterSubscribers, status, scheduled_at: scheduledAt,
        metadata: campaignMetadata, created_by: creatorId, updated_by: actor!.id,
      };
      const saved = campaignId
        ? await service().from('email_campaigns').update(values).eq('id', campaignId).eq('updated_at', campaignUpdatedAt).select('id,campaign_key,display_name,category_key,template_id,target_roles,include_newsletter_subscribers,status,scheduled_at,metadata,created_by,updated_by,created_at,updated_at').maybeSingle()
        : await service().from('email_campaigns').insert(values).select('id,campaign_key,display_name,category_key,template_id,target_roles,include_newsletter_subscribers,status,scheduled_at,metadata,created_by,updated_by,created_at,updated_at').single();
      if (saved.error) throw saved.error;
      if (campaignId && !saved.data) fail(409, 'INVALID_STATE', 'The announcement changed while being edited. Refresh before saving again.');
      await audit(ctx, 'email_campaign_metadata_updated', 'email_campaign', String((saved.data as Dict).id), null, { campaign_key: campaignKey, category_key: categoryKey, status });
      return { campaign: camel(saved.data) };
    }
    case 'getAdminOperationalHealth': {
      mustAdmin();
      const startedAt = Date.now();
      const now = new Date().toISOString();
      const staleBefore = new Date(Date.now() - 15 * 60_000).toISOString();
      const exactCount = async (table: string, status: string, staleColumn?: string) => {
        let query = service().from(table).select('id', { count: 'exact', head: true }).eq('status', status);
        if (staleColumn) query = query.lt(staleColumn, staleBefore);
        const { count, error } = await query;
        if (error) return fail(503, 'HEALTH_UNAVAILABLE', 'Operations health data is temporarily unavailable.');
        return count ?? 0;
      };
      const [notificationQueued, notificationFailed, notificationStale, integrationQueued, integrationFailed, integrationDue,
        integrationStale, exchangeQueued, exchangeRunning, exchangeFailed, exchangeStaleQueued, exchangeStaleRunning] = await Promise.all([
        exactCount('notification_deliveries', 'queued'), exactCount('notification_deliveries', 'failed'), exactCount('notification_deliveries', 'queued', 'created_at'),
        exactCount('integration_deliveries', 'queued'), exactCount('integration_deliveries', 'failed'),
        (async () => { const { count, error } = await service().from('integration_deliveries').select('id', { count: 'exact', head: true }).eq('status', 'failed').not('next_attempt_at', 'is', null).lte('next_attempt_at', now); if (error) return fail(503, 'HEALTH_UNAVAILABLE', 'Operations health data is temporarily unavailable.'); return count ?? 0; })(),
        exactCount('integration_deliveries', 'queued', 'created_at'), exactCount('data_exchange_jobs', 'queued'),
        exactCount('data_exchange_jobs', 'running'), exactCount('data_exchange_jobs', 'failed'),
        exactCount('data_exchange_jobs', 'queued', 'created_at'), exactCount('data_exchange_jobs', 'running', 'updated_at'),
      ]);
      return {
        generatedAt: now, database: 'healthy', queryDurationMs: Date.now() - startedAt, staleThresholdMinutes: 15,
        notifications: { queued: notificationQueued, failed: notificationFailed, staleQueued: notificationStale },
        integrations: { queued: integrationQueued, failed: integrationFailed, dueRetries: integrationDue, staleQueued: integrationStale },
        dataExchange: { queued: exchangeQueued, running: exchangeRunning, failed: exchangeFailed, staleQueued: exchangeStaleQueued, staleRunning: exchangeStaleRunning },
      };
    }
    case 'listMediaAssets': {
      mustAdmin();
      const search = text(payload.search, 'Search', 120, false).toLocaleLowerCase().replace(/[%_,()]/g, ' ').trim();
      const category = payload.category ? enumValue(payload.category, 'Category', ['hero', 'banner', 'logo', 'cover', 'gallery', 'thumbnail', 'profile', 'evidence', 'content', 'other']) : null;
      const pageSize = Math.min(integer(payload.pageSize ?? 24, 'Page size', 1, 100), 100);
      const cursor = payload.cursor ? text(payload.cursor, 'Pagination cursor', 500) : '';
      let cursorCreatedAt = '';
      let cursorId = '';
      if (cursor) {
        const separator = cursor.lastIndexOf('|');
        if (separator <= 0) fail(400, 'INVALID_INPUT', 'Pagination cursor is invalid.');
        cursorCreatedAt = parseDate(cursor.slice(0, separator), 'Pagination cursor', false)!;
        cursorId = uuid(cursor.slice(separator + 1), 'Pagination cursor');
      }
      const applyMediaVisibility = (query: any) => query.or('deleted_at.is.null,storage_state.eq.delete_pending').neq('storage_state', 'deleted');
      const applyMediaFilters = (query: any) => {
        query = applyMediaVisibility(query);
        if (category) query = query.eq('category', category);
        if (payload.status) query = query.eq('status', enumValue(payload.status, 'Status', ['draft', 'published', 'archived']));
        if (search) query = query.or(`original_name.ilike.%${search}%,alt_text.ilike.%${search}%,caption.ilike.%${search}%,folder.ilike.%${search}%,category.ilike.%${search}%`);
        return query;
      };
      const db = service();
      const [{ count: total, error: totalError }, { count: filteredTotal, error: countError }, pageResult] = await Promise.all([
        applyMediaVisibility(db.from('media_assets').select('id', { count: 'exact', head: true })),
        applyMediaFilters(db.from('media_assets').select('id', { count: 'exact', head: true })),
        (async () => {
          let query = applyMediaFilters(db.from('media_assets').select('id,original_name,content_type,size_bytes,width_px,height_px,duration_seconds,category,folder,caption,alt_text,status,storage_state,created_at'));
          if (cursorCreatedAt) query = query.or(`created_at.lt.${cursorCreatedAt},and(created_at.eq.${cursorCreatedAt},id.lt.${cursorId})`);
          return query.order('created_at', { ascending: false }).order('id', { ascending: false }).limit(pageSize);
        })(),
      ]);
      if (totalError) throw totalError;
      if (countError) throw countError;
      if (pageResult.error) throw pageResult.error;
      const rows = (pageResult.data ?? []) as Dict[];
      const last = rows.at(-1);
      return { assets: rows.map(camel), nextCursor: last ? `${last.created_at}|${last.id}` : null, pageSize, total: total ?? 0, filteredTotal: filteredTotal ?? 0, scanned: rows.length, ordering: 'created_at.desc,id.desc' };
    }
    case 'listIncompleteMediaUploads': {
      mustAdmin();
      const offset = offsetFrom(payload.cursor);
      const { data, error } = await service().from('media_upload_intents')
        .select('id,original_name,content_type,size_bytes,status,signed_expires_at,expires_at,created_at')
        .in('status', ['pending', 'cleanup_pending', 'failed', 'expired'])
        .order('created_at', { ascending: false }).order('id', { ascending: true }).range(offset, offset + 99);
      if (error) throw error;
      const uploads = data ?? [];
      return { uploads: uploads.map(camel), nextCursor: uploads.length === 100 ? String(offset + 100) : null };
    }
    case 'listOrphanedMediaObjects': {
      mustAdmin();
      const token = text(payload.continuationToken, 'Storage continuation token', 4096, false) || undefined;
      let page: Awaited<ReturnType<typeof listMediaR2Objects>>;
      try { page = await listMediaR2Objects(r2Config(), token, 100); }
      catch { return fail(503, 'MEDIA_RECONCILIATION_UNAVAILABLE', 'R2 media listing failed. Check the server-side bucket and list permissions, then retry reconciliation.'); }
      const now = Date.now();
      const oldCandidates = page.objects.filter((object) => isManagedMediaObjectKey(object.key)
        && Boolean(object.lastModified)
        && now - Date.parse(String(object.lastModified)) >= MEDIA_ORPHAN_GRACE_MS);
      const keys = oldCandidates.map((object) => object.key);
      const [assetResult, intentResult] = keys.length ? await Promise.all([
        service().from('media_assets').select('id,object_key,storage_state').in('object_key', keys),
        service().from('media_upload_intents').select('id,object_key,status').in('object_key', keys),
      ]) : [{ data: [], error: null }, { data: [], error: null }];
      if (assetResult.error || intentResult.error) return fail(503, 'MEDIA_RECONCILIATION_UNAVAILABLE', 'Database cross-check failed. No objects were changed; retry reconciliation.');
      const assetsByKey = new Map((assetResult.data ?? []).map((row) => [String((row as Dict).object_key), row as Dict]));
      const intentsByKey = new Map((intentResult.data ?? []).map((row) => [String((row as Dict).object_key), row as Dict]));
      const objects = [] as Dict[];
      let protectedCount = 0;
      let recentCount = 0;
      for (const object of page.objects) {
        const asset = assetsByKey.get(object.key);
        const intent = intentsByKey.get(object.key);
        const classification = classifyMediaObject(object, { assetState: asset?.storage_state as string | undefined, intentStatus: intent?.status as string | undefined }, now);
        if (classification === 'deleted_asset' || classification === 'delete_pending_asset') {
          objects.push({ objectKey: object.key, sizeBytes: object.size, lastModified: object.lastModified, kind: 'asset_cleanup', assetId: asset?.id });
        } else if (classification === 'orphan') {
          objects.push({ objectKey: object.key, sizeBytes: object.size, lastModified: object.lastModified, kind: 'orphan_object' });
        } else if (classification !== 'unmanaged' && classification !== 'recent') {
          protectedCount += 1;
        } else if (classification === 'recent') {
          recentCount += 1;
        }
      }
      return { objects, scanned: page.objects.length, protectedCount, recentCount, nextContinuationToken: page.nextContinuationToken };
    }
    case 'createMediaUpload': {
      mustAdmin();
      const file = mediaFileValidation(payload.fileName, payload.contentType, payload.size);
      const assetId = crypto.randomUUID();
      const key = objectKey('media', actor!.id, assetId, file.extension);
      const config = r2Config();
      const replaceAssetId = payload.replaceAssetId ? uuid(payload.replaceAssetId, 'Replacement asset ID') : null;
      if (replaceAssetId) {
        const prior = await service().from('media_assets').select('id').eq('id', replaceAssetId).is('deleted_at', null).eq('storage_state', 'active').maybeSingle();
        if (prior.error) throw prior.error;
        if (!prior.data) fail(404, 'NOT_FOUND', 'The asset selected for replacement is no longer available.');
      }
      const signedExpiresAt = new Date(Date.now() + MEDIA_UPLOAD_URL_TTL_SECONDS * 1_000).toISOString();
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60_000).toISOString();
      const inserted = await service().from('media_upload_intents').insert({
        id: assetId, object_key: key, uploaded_by: actor!.id, original_name: file.fileName,
        content_type: file.contentType, size_bytes: file.size, replace_asset_id: replaceAssetId,
        status: 'pending', signed_expires_at: signedExpiresAt, expires_at: expiresAt,
      });
      if (inserted.error) throw inserted.error;
      try {
        const uploadUrl = await signedUploadUrl(config, key, file.contentType, MEDIA_UPLOAD_URL_TTL_SECONDS);
        return { assetId, uploadUrl, path: key, contentType: file.contentType, size: file.size, expiresIn: MEDIA_UPLOAD_URL_TTL_SECONDS };
      } catch (error) {
        const { error: stateError } = await service().from('media_upload_intents').update({ status: 'failed', signed_expires_at: new Date().toISOString() }).eq('id', assetId).eq('status', 'pending');
        if (stateError) throw stateError;
        throw error;
      }
    }
    case 'completeMediaUpload': {
      mustAdmin();
      const assetId = uuid(payload.assetId, 'Media asset ID');
      const intentResult = await service().from('media_upload_intents').select('id,object_key,uploaded_by,original_name,content_type,size_bytes,replace_asset_id,status,expires_at').eq('id', assetId).maybeSingle();
      if (intentResult.error) throw intentResult.error;
      if (!intentResult.data) fail(404, 'UPLOAD_INTENT_NOT_FOUND', 'This upload could not be found. Start the upload again.');
      const intent = intentResult.data as Dict;
      if (intent.status === 'completed') {
        const existing = await service().from('media_assets').select('id,original_name,content_type,size_bytes,width_px,height_px,duration_seconds,category,folder,caption,alt_text,status,storage_state,created_at').eq('id', assetId).maybeSingle();
        if (existing.error) throw existing.error;
        if (!existing.data) fail(404, 'NOT_FOUND', 'The completed asset is no longer available.');
        return { asset: camel(existing.data) };
      }
      if (intent.status !== 'pending') fail(409, 'UPLOAD_NOT_FINALIZABLE', 'This upload is no longer available for finalization. Start a new upload.');
      const file = mediaFileValidation(intent.original_name, intent.content_type, Number(intent.size_bytes));
      if ((payload.fileName !== undefined && payload.fileName !== intent.original_name)
        || (payload.contentType !== undefined && payload.contentType !== intent.content_type)
        || (payload.size !== undefined && Number(payload.size) !== Number(intent.size_bytes))) {
        fail(400, 'INVALID_FILE', 'The file metadata does not match the authorized upload. Start again with the original file.');
      }
      const key = assertR2Key(intent.object_key, `media/${String(intent.uploaded_by)}/${assetId}`, file.extension);
      if (payload.path !== undefined && assertR2Key(payload.path, `media/${String(intent.uploaded_by)}/${assetId}`, file.extension) !== key) fail(400, 'INVALID_INPUT', 'The object key does not match the authorized upload.');
      let dimensions: { widthPx: number | null; heightPx: number | null };
      try { dimensions = await verifyUploadedObject(r2Config(), key, file, true); }
      catch (error) {
        if (error instanceof ApiError && error.code === 'INVALID_FILE') {
          const { error: stateError } = await service().from('media_upload_intents').update({ status: 'cleanup_pending' }).eq('id', assetId).eq('status', 'pending');
          if (stateError) throw stateError;
        }
        throw error;
      }
      const category = enumValue(payload.category ?? 'other', 'Category', ['hero', 'banner', 'logo', 'cover', 'gallery', 'thumbnail', 'profile', 'evidence', 'content', 'other']);
      const altText = text(payload.altText, 'Alternative text', 500);
      const status = enumValue(payload.status ?? 'draft', 'Publication status', ['draft', 'published', 'archived']);
      const folder = text(payload.folder ?? 'general', 'Folder', 80);
      const caption = text(payload.caption, 'Caption', 500, false) || null;
      const { data, error } = await service().rpc('finalize_media_asset_upload', {
        p_upload_id: assetId, p_category: category, p_folder: folder, p_caption: caption, p_alt_text: altText,
        p_status: status, p_width_px: dimensions.widthPx, p_height_px: dimensions.heightPx,
      });
      if (error) throw error;
      const metadataUpdate = await service().from('media_assets').update({ media_kind: file.contentType.startsWith('video/') ? 'video' : 'image', duration_seconds: dimensions.durationSeconds, updated_at: new Date().toISOString() }).eq('id', assetId);
      if (metadataUpdate.error && metadataUpdate.error.code !== '42703') throw metadataUpdate.error;
      const priorId = intent.replace_asset_id ? String(intent.replace_asset_id) : null;
      if (priorId) await audit(ctx, 'media_asset_replaced', 'media_asset', priorId, assetId, { replacementAssetId: assetId });
      await audit(ctx, 'media_asset_uploaded', 'media_asset', assetId, null, { category, size: file.size, contentType: file.contentType, status });
      return { asset: camel(data) };
    }
    case 'cleanupMediaUpload': {
      mustAdmin();
      const uploadId = uuid(payload.assetId, 'Media upload ID');
      const { data, error } = await service().from('media_upload_intents')
        .select('object_key,status,signed_expires_at,uploaded_by,original_name,content_type,size_bytes')
        .eq('id', uploadId).maybeSingle();
      if (error) throw error;
      if (!data) fail(404, 'UPLOAD_INTENT_NOT_FOUND', 'This upload could not be found.');
      const intent = data as Dict;
      if (intent.status === 'completed') fail(409, 'UPLOAD_ALREADY_COMPLETED', 'This upload is already finalized and was not removed.');
      if (!['pending', 'cleanup_pending', 'failed', 'expired'].includes(String(intent.status))) fail(409, 'UPLOAD_NOT_CLEANABLE', 'This upload cannot be cleaned up.');
      if (Date.parse(String(intent.signed_expires_at)) > Date.now()) fail(409, 'UPLOAD_URL_STILL_ACTIVE', 'The temporary upload URL is still active. Wait briefly, then retry cleanup.');
      const file = fileValidation('mediaImage', intent.original_name, intent.content_type, Number(intent.size_bytes));
      const key = assertR2Key(intent.object_key, `media/${String(intent.uploaded_by)}/${uploadId}`, file.extension);
      if (!isManagedMediaObjectKey(key)) fail(500, 'INVALID_STORED_KEY', 'The upload record has an invalid Media Library object key.');
      const config = r2Config();
      try {
        await cleanupUploadIntent(uploadId, key, {
          markCleanupPending: async (id) => {
            const { data: marked, error: markError } = await service().from('media_upload_intents')
              .update({ status: 'cleanup_pending' }).eq('id', id).in('status', ['pending', 'cleanup_pending', 'failed', 'expired'])
              .lte('signed_expires_at', new Date().toISOString()).select('id').maybeSingle();
            if (markError) throw markError;
            if (!marked) {
              const { data: latest, error: latestError } = await service().from('media_upload_intents').select('status,signed_expires_at').eq('id', id).maybeSingle();
              if (latestError) throw latestError;
              if (!latest) throw new ApiError(404, 'UPLOAD_INTENT_NOT_FOUND', 'This upload has already been cleaned up.');
              if (latest.status === 'completed') fail(409, 'UPLOAD_ALREADY_COMPLETED', 'This upload is already finalized and was not removed.');
              if (Date.parse(String(latest.signed_expires_at)) > Date.now()) fail(409, 'UPLOAD_URL_STILL_ACTIVE', 'The temporary upload URL is still active. Wait briefly, then retry cleanup.');
              fail(409, 'UPLOAD_CLEANUP_IN_PROGRESS', 'Another cleanup request changed this upload. Refresh the library and retry if it is still listed.');
            }
          },
          deleteObject: (objectKey) => deleteObject(config, objectKey),
          removeIntent: async (id) => {
            const { error: removeError } = await service().from('media_upload_intents').delete().eq('id', id).eq('status', 'cleanup_pending');
            if (removeError) throw removeError;
          },
        });
      } catch (cause) {
        if (cause instanceof ApiError) throw cause;
        if (cause instanceof MediaLifecycleStepError && cause.phase === 'storage') fail(503, 'STORAGE_CLEANUP_PENDING', 'R2 cleanup failed. The upload intent remains recoverable; retry cleanup after checking server-side R2 access.');
        if (cause instanceof MediaLifecycleStepError) fail(503, 'DATABASE_CLEANUP_PENDING', 'The R2 object was removed, but its upload intent could not be cleared. Retry cleanup to finish safely.');
        throw cause;
      }
      return { id: uploadId, cleaned: true };
    }
    case 'cleanupOrphanedMediaObject': {
      mustAdmin();
      const key = text(payload.objectKey, 'Object key', 500);
      if (!isManagedMediaObjectKey(key)) fail(400, 'INVALID_INPUT', 'Only managed Media Library objects can be reconciled.');
      const config = r2Config();
      const [assetResult, intentResult] = await Promise.all([
        service().from('media_assets').select('id,storage_state').eq('object_key', key).maybeSingle(),
        service().from('media_upload_intents').select('id,status').eq('object_key', key).maybeSingle(),
      ]);
      if (assetResult.error) throw assetResult.error;
      if (intentResult.error) throw intentResult.error;
      if (assetResult.data) fail(409, 'MEDIA_ASSET_TRACKED', 'This object still belongs to a Media Library asset. Use the asset’s delete or retry-cleanup control.');
      const intent = intentResult.data as Dict | null;
      if (intent && intent.status !== 'completed') fail(409, 'UPLOAD_INTENT_TRACKED', 'This object belongs to an incomplete upload. Finalize it or use the upload cleanup control.');
      let exists = false;
      try {
        const metadata = await headObject(config, key);
        exists = true;
        const modifiedAt = metadata.LastModified instanceof Date ? metadata.LastModified.getTime() : Number.NaN;
        if (!Number.isFinite(modifiedAt) || Date.now() - modifiedAt < MEDIA_ORPHAN_GRACE_MS) {
          fail(409, 'MEDIA_ORPHAN_TOO_RECENT', 'This object is newer than the 24-hour cleanup grace period. Reconcile it again later.');
        }
      } catch (cause) {
        if (cause instanceof ApiError) throw cause;
        if (!isMissingR2ObjectError(cause)) fail(503, 'MEDIA_ORPHAN_CHECK_FAILED', 'R2 could not verify this object. No cleanup was recorded; check server-side R2 access and retry.');
      }
      if (exists) {
        try { await deleteObject(config, key); }
        catch { fail(503, 'MEDIA_ORPHAN_DELETE_FAILED', 'R2 could not remove this aged orphan. Retry after checking server-side R2 delete access.'); }
      }
      if (intent) {
        const { error: intentError } = await service().from('media_upload_intents').delete().eq('id', intent.id).eq('status', 'completed');
        if (intentError) fail(503, 'MEDIA_ORPHAN_METADATA_PENDING', 'The object is gone, but its completed upload record remains. Retry reconciliation to clear it.');
      }
      const objectId = key.slice(key.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '');
      await audit(ctx, 'media_orphan_reconciled', 'media_r2_object', objectId, null, { objectKey: key, objectExisted: exists });
      return { objectKey: key, cleaned: true, objectExisted: exists };
    }
    case 'updateMediaAsset': {
      mustAdmin();
      const assetId = uuid(payload.assetId, 'Media asset ID');
      const changes: Dict = {};
      if (payload.altText !== undefined) changes.alt_text = text(payload.altText, 'Alternative text', 500);
      if (payload.caption !== undefined) changes.caption = text(payload.caption, 'Caption', 500, false) || null;
      if (payload.folder !== undefined) changes.folder = text(payload.folder, 'Folder', 80);
      if (payload.category !== undefined) changes.category = enumValue(payload.category, 'Category', ['hero', 'banner', 'logo', 'cover', 'gallery', 'thumbnail', 'profile', 'evidence', 'content', 'other']);
      if (payload.status !== undefined) { const status = enumValue(payload.status, 'Publication status', ['draft', 'published', 'archived']); changes.status = status; changes.is_public = status === 'published'; changes.published_at = status === 'published' ? new Date().toISOString() : null; }
      if (!Object.keys(changes).length) fail(400, 'INVALID_INPUT', 'Provide at least one media field to update.');
      const current = await service().from('media_assets').select('category,status').eq('id', assetId).is('deleted_at', null).eq('storage_state', 'active').maybeSingle();
      if (current.error) throw current.error;
      const currentData = current.data;
      if (currentData === null) throw new ApiError(404, 'NOT_FOUND', 'The media asset is no longer available.');
      const resultingCategory = String(changes.category ?? currentData.category);
      const resultingStatus = String(changes.status ?? currentData.status);
      if (['profile', 'evidence'].includes(resultingCategory) && resultingStatus === 'published') fail(400, 'INVALID_STATE', 'Private profile and evidence images cannot be published.');
      if (['profile', 'evidence'].includes(String(changes.category ?? '')) ) {
        const { data: existingAssignment, error: assignmentError } = await service().from('website_image_assignments').select('slot_key').eq('media_asset_id', assetId).limit(1).maybeSingle();
        if (assignmentError) throw assignmentError;
        if (existingAssignment) fail(409, 'INVALID_STATE', 'An asset assigned to a public website slot cannot be changed to a private profile or evidence category.');
      }
      const { data, error } = await service().from('media_assets').update({ ...changes, updated_at: new Date().toISOString() }).eq('id', assetId).is('deleted_at', null).select('id,original_name,content_type,size_bytes,category,folder,caption,alt_text,status,created_at').maybeSingle();
      if (error) throw error; if (!data) fail(404, 'NOT_FOUND', 'The media asset is no longer available.');
      if (changes.status && changes.status !== 'published') {
        const { error: assignmentError } = await service().from('website_image_assignments').update({ status: 'draft', published_at: null, updated_by: actor!.id, updated_at: new Date().toISOString() }).eq('media_asset_id', assetId).eq('status', 'published');
        if (assignmentError) throw assignmentError;
      }
      await audit(ctx, 'media_asset_updated', 'media_asset', assetId, null, { fields: Object.keys(changes) });
      return { asset: camel(data) };
    }
    case 'getMediaAssetDownload': {
      mustAdmin();
      const assetId = uuid(payload.assetId, 'Media asset ID');
      const { data, error } = await service().from('media_assets').select('object_key,content_type,original_name').eq('id', assetId).eq('storage_state', 'active').is('deleted_at', null).maybeSingle();
      if (error) throw error; if (!data) fail(404, 'NOT_FOUND', 'The media asset is no longer available.');
      const url = await signedDownloadUrl(r2Config(), String((data as Dict).object_key), String((data as Dict).content_type));
      return { url, contentType: (data as Dict).content_type, fileName: (data as Dict).original_name, expiresIn: 300 };
    }
    case 'deleteMediaAsset': {
      mustAdmin();
      const assetId = uuid(payload.assetId, 'Media asset ID');
      const { data, error } = await service().from('media_assets')
        .select('object_key,storage_state,uploaded_by,original_name,content_type,size_bytes').eq('id', assetId).maybeSingle();
      if (error) throw error;
      if (!data) fail(404, 'NOT_FOUND', 'The media asset is no longer available.');
      const asset = data as Dict;
      const file = fileValidation('mediaImage', asset.original_name, asset.content_type, Number(asset.size_bytes));
      const key = assertR2Key(asset.object_key, `media/${String(asset.uploaded_by)}/${assetId}`, file.extension);
      if (!isManagedMediaObjectKey(key)) fail(500, 'INVALID_STORED_KEY', 'The media record has an invalid Media Library object key.');
      const slots = await mediaAssetAssignmentSlots(service(), assetId);
      if (slots.length) failReferencedMediaAsset(slots);
      const config = r2Config();
      let deleted: boolean;
      try {
        deleted = await deleteMediaAssetLifecycle(assetId, key, {
          markDeletePending: async (id) => {
            const result = await service().rpc('mark_media_asset_delete_pending', { p_asset_id: id });
            if (result.error) {
              if ((result.error as { code?: string }).code === 'P0001') {
                const racedSlots = await mediaAssetAssignmentSlots(service(), id);
                if (racedSlots.length) failReferencedMediaAsset(racedSlots);
              }
              throw result.error;
            }
            return result.data === true;
          },
          deleteObject: (objectKey) => deleteObject(config, objectKey),
          removeAsset: async (id) => {
            const result = await service().rpc('purge_media_asset_after_storage_cleanup', { p_asset_id: id });
            if (result.error) {
              if ((result.error as { code?: string }).code === 'P0001') {
                const racedSlots = await mediaAssetAssignmentSlots(service(), id);
                if (racedSlots.length) failReferencedMediaAsset(racedSlots);
              }
              throw result.error;
            }
            return result.data === true;
          },
        });
      } catch (cause) {
        if (cause instanceof ApiError) throw cause;
        if (cause instanceof MediaLifecycleStepError && cause.phase === 'storage') fail(503, 'STORAGE_CLEANUP_PENDING', 'The asset is hidden from delivery, but R2 cleanup failed. Its database record remains recoverable; retry deletion after checking server-side R2 access.');
        if (cause instanceof MediaLifecycleStepError) fail(503, 'DATABASE_CLEANUP_PENDING', 'The R2 object was removed, but its database record could not be purged. Retry deletion to finish safely.');
        throw cause;
      }
      if (!deleted) fail(404, 'NOT_FOUND', 'The media asset is no longer available.');
      await audit(ctx, 'media_asset_deleted', 'media_asset', assetId, null, null);
      return { id: assetId };
    }
    case 'listMediaCollections': {
      mustAdmin();
      const { data, error } = await service().from('media_collections').select('id,key,name,description,active,sort_order,created_by,updated_by,created_at,updated_at').order('sort_order').order('name').limit(500);
      if (error) throw error;
      const { data: members, error: memberError } = await service().from('media_collection_assets').select('id,collection_id,media_asset_id,active,sort_order,created_by,updated_by,created_at,updated_at').order('sort_order').limit(5000);
      if (memberError) throw memberError;
      const { data: mappings, error: mappingError } = await service().from('website_image_collection_mappings').select('slot_key,collection_id,active,auto_rotate,rotation_interval_ms,updated_by,created_at,updated_at').order('slot_key').limit(1200);
      if (mappingError) throw mappingError;
      return { collections: (data ?? []).map(camel), members: (members ?? []).map(camel), mappings: (mappings ?? []).map(camel) };
    }
    case 'createMediaCollection': {
      mustAdmin();
      const key = text(payload.key, 'Collection key', 120).toLowerCase();
      if (!/^[a-z0-9][a-z0-9._-]{0,119}$/.test(key)) fail(400, 'INVALID_INPUT', 'Collection key must use lowercase letters, numbers, dots, underscores, or hyphens.');
      const row = { key, name: text(payload.name, 'Collection name', 200), description: text(payload.description, 'Description', 2000, false) || null, active: payload.active === undefined ? true : payload.active === true, sort_order: integer(payload.sortOrder ?? 0, 'Sort order', 0, 1000000), created_by: actor!.id, updated_by: actor!.id };
      const { data, error } = await service().from('media_collections').insert(row).select('id,key,name,description,active,sort_order,created_by,updated_by,created_at,updated_at').single();
      if (error) throw error;
      await audit(ctx, 'media_collection_created', 'media_collection', String((data as Dict).id), null, { key });
      return { collection: camel(data) };
    }
    case 'updateMediaCollection': {
      mustAdmin();
      const id = uuid(payload.id, 'Collection ID');
      const changes: Dict = { updated_by: actor!.id, updated_at: new Date().toISOString() };
      if (payload.key !== undefined) { const key = text(payload.key, 'Collection key', 120).toLowerCase(); if (!/^[a-z0-9][a-z0-9._-]{0,119}$/.test(key)) fail(400, 'INVALID_INPUT', 'Collection key is invalid.'); changes.key = key; }
      if (payload.name !== undefined) changes.name = text(payload.name, 'Collection name', 200);
      if (payload.description !== undefined) changes.description = text(payload.description, 'Description', 2000, false) || null;
      if (payload.active !== undefined) { if (typeof payload.active !== 'boolean') fail(400, 'INVALID_INPUT', 'Active must be boolean.'); changes.active = payload.active; }
      if (payload.sortOrder !== undefined) changes.sort_order = integer(payload.sortOrder, 'Sort order', 0, 1000000);
      const { data, error } = await service().from('media_collections').update(changes).eq('id', id).select('id,key,name,description,active,sort_order,created_by,updated_by,created_at,updated_at').maybeSingle();
      if (error) throw error; if (!data) fail(404, 'NOT_FOUND', 'The collection was not found.');
      await audit(ctx, 'media_collection_updated', 'media_collection', id, null, { fields: Object.keys(changes) });
      return { collection: camel(data) };
    }
    case 'deleteMediaCollection': {
      mustAdmin(); const id = uuid(payload.id, 'Collection ID');
      const { data, error } = await service().from('media_collections').delete().eq('id', id).select('id').maybeSingle();
      if (error) throw error; if (!data) fail(404, 'NOT_FOUND', 'The collection was not found.');
      await audit(ctx, 'media_collection_deleted', 'media_collection', id, null, null); return { id };
    }
    case 'addMediaCollectionMember': {
      mustAdmin(); const collectionId = uuid(payload.collectionId, 'Collection ID'); const assetId = uuid(payload.assetId, 'Media asset ID');
      const { data: asset, error: assetError } = await service().from('media_assets').select('id,status,is_public,category').eq('id', assetId).eq('storage_state', 'active').is('deleted_at', null).maybeSingle();
      if (assetError) throw assetError; if (!asset) fail(404, 'NOT_FOUND', 'The selected media asset is unavailable.');
      if (['profile', 'evidence'].includes(String((asset as Dict).category))) fail(400, 'INVALID_INPUT', 'Private profile images and logbook evidence cannot be collection members.');
      const row = { collection_id: collectionId, media_asset_id: assetId, active: payload.active === undefined ? true : payload.active === true, sort_order: integer(payload.sortOrder ?? 0, 'Sort order', 0, 1000000), created_by: actor!.id, updated_by: actor!.id };
      const { data, error } = await service().from('media_collection_assets').insert(row).select('id,collection_id,media_asset_id,active,sort_order,created_by,updated_by,created_at,updated_at').single();
      if (error) throw error; await audit(ctx, 'media_collection_member_added', 'media_collection', collectionId, null, { assetId }); return { member: camel(data) };
    }
    case 'updateMediaCollectionMember': {
      mustAdmin(); const id = uuid(payload.id, 'Collection member ID'); const changes: Dict = { updated_by: actor!.id, updated_at: new Date().toISOString() };
      if (payload.active !== undefined) { if (typeof payload.active !== 'boolean') fail(400, 'INVALID_INPUT', 'Active must be boolean.'); changes.active = payload.active; }
      if (payload.sortOrder !== undefined) changes.sort_order = integer(payload.sortOrder, 'Sort order', 0, 1000000);
      const { data, error } = await service().from('media_collection_assets').update(changes).eq('id', id).select('id,collection_id,media_asset_id,active,sort_order,created_by,updated_by,created_at,updated_at').maybeSingle();
      if (error) throw error; if (!data) fail(404, 'NOT_FOUND', 'The collection member was not found.'); return { member: camel(data) };
    }
    case 'removeMediaCollectionMember': {
      mustAdmin(); const id = uuid(payload.id, 'Collection member ID'); const { data, error } = await service().from('media_collection_assets').delete().eq('id', id).select('id,collection_id,media_asset_id').maybeSingle();
      if (error) throw error; if (!data) return { id, removed: false }; await audit(ctx, 'media_collection_member_removed', 'media_collection', String((data as Dict).collection_id), null, { memberId: id }); return { id, removed: true };
    }
    case 'reorderMediaCollectionMembers': {
      mustAdmin(); const collectionId = uuid(payload.collectionId, 'Collection ID'); if (!Array.isArray(payload.memberIds) || payload.memberIds.length > 500) fail(400, 'INVALID_INPUT', 'Member IDs must be an array of up to 500 items.');
      for (const [sortOrder, memberId] of payload.memberIds.entries()) { const id = uuid(memberId, 'Collection member ID'); const { error } = await service().from('media_collection_assets').update({ sort_order: sortOrder, updated_by: actor!.id, updated_at: new Date().toISOString() }).eq('id', id).eq('collection_id', collectionId); if (error) throw error; }
      return { collectionId, reordered: payload.memberIds.length };
    }
    case 'saveWebsiteImageCollectionMapping': {
      mustAdmin(); const slotKey = publicImageSlotKey(payload.slotKey); const collectionId = uuid(payload.collectionId, 'Collection ID'); const row = { slot_key: slotKey, collection_id: collectionId, active: payload.active === undefined ? true : payload.active === true, auto_rotate: payload.autoRotate === undefined ? true : payload.autoRotate === true, rotation_interval_ms: integer(payload.rotationIntervalMs ?? 8000, 'Rotation interval', 1000, 86400000), updated_by: actor!.id, updated_at: new Date().toISOString() };
      const { data, error } = await service().from('website_image_collection_mappings').upsert(row, { onConflict: 'slot_key' }).select('slot_key,collection_id,active,auto_rotate,rotation_interval_ms,updated_by,created_at,updated_at').single(); if (error) throw error; await audit(ctx, 'website_image_collection_mapping_saved', 'website_image_slot', slotKey, null, { collectionId }); return { mapping: camel(data) };
    }
    case 'removeWebsiteImageCollectionMapping': {
      mustAdmin(); const slotKey = publicImageSlotKey(payload.slotKey); const { data, error } = await service().from('website_image_collection_mappings').delete().eq('slot_key', slotKey).select('slot_key,collection_id').maybeSingle(); if (error) throw error; if (!data) return { slotKey, removed: false }; await audit(ctx, 'website_image_collection_mapping_removed', 'website_image_slot', slotKey, null, { collectionId: (data as Dict).collection_id }); return { slotKey, removed: true };
    }
    case 'getAdminWebsiteImageSlots': {
      mustAdmin();
      const [placements, institutions, organizations, templates, assignments, collectionMappings] = await Promise.all([
        service().from('internship_listings').select('id,title,role,status').order('title').limit(300),
        service().from('institutions').select('id,name').eq('status', 'verified').order('name').limit(300),
        service().from('organizations').select('id,name').eq('status', 'verified').order('name').limit(300),
        service().from('templates').select('id,title').eq('status', 'published').order('title').limit(300),
        service().from('website_image_assignments').select('slot_key,media_asset_id,alt_text,status,published_at,updated_at').order('slot_key').limit(1200),
        service().from('website_image_collection_mappings').select('slot_key,collection_id,active,auto_rotate,rotation_interval_ms,updated_at').order('slot_key').limit(1200),
      ]);
      for (const result of [placements, institutions, organizations, templates, assignments, collectionMappings]) if (result.error) throw result.error;
      const targets = [
        ...(placements.data ?? []).map((row) => ({ key: `placement:${String((row as Dict).id).toLowerCase()}`, label: `Placement card: ${String((row as Dict).title || (row as Dict).role || 'Placement')}`, description: 'Public placement card image.', dimensions: '1200 × 900 px', aspectRatio: '4:3' })),
        ...(institutions.data ?? []).map((row) => ({ key: `institution:${String((row as Dict).id).toLowerCase()}`, label: `Institution profile: ${String((row as Dict).name)}`, description: 'Verified institution directory and homepage card image.', dimensions: '1200 × 900 px', aspectRatio: '4:3' })),
        ...(organizations.data ?? []).map((row) => ({ key: `organization:${String((row as Dict).id).toLowerCase()}`, label: `Host organisation profile: ${String((row as Dict).name)}`, description: 'Verified host organisation imagery used with its public placement cards.', dimensions: '1200 × 900 px', aspectRatio: '4:3' })),
        ...(templates.data ?? []).map((row) => ({ key: `template:${String((row as Dict).id).toLowerCase()}`, label: `Learning template: ${String((row as Dict).title)}`, description: 'Published learning-template card image.', dimensions: '1200 × 900 px', aspectRatio: '4:3' })),
      ];
      const allSlots = [...PUBLIC_IMAGE_SLOTS, ...targets];
      const rows = (assignments.data ?? []) as Dict[];
      const assetIds = [...new Set(rows.map((row) => String(row.media_asset_id)))];
      const { data: assets, error: assetError } = assetIds.length
        ? await service().from('media_assets').select('id,original_name,content_type,media_kind,size_bytes,category,folder,caption,alt_text,status,storage_state,created_at').in('id', assetIds).is('deleted_at', null)
        : { data: [], error: null };
      if (assetError) throw assetError;
      const assetMap = new Map((assets ?? []).map((asset) => [String((asset as Dict).id), camel(asset) as Dict]));
      const assignmentMap = new Map(rows.map((row) => [String(row.slot_key), row]));
      const collectionMappingMap = new Map(((collectionMappings.data ?? []) as Dict[]).map((row) => [String(row.slot_key), row]));
      return { slots: allSlots.map((slot) => {
        const row = assignmentMap.get(slot.key);
        const asset = row ? assetMap.get(String(row.media_asset_id)) : undefined;
        return { ...slot, supportedImageTypes: 'JPEG, PNG, animated GIF/WebP, MP4, WebM (videos up to 10 seconds)', publicationStatus: row ? row.status : 'unassigned', assignment: row ? { assetId: row.media_asset_id, altText: row.alt_text, status: row.status, publishedAt: row.published_at, updatedAt: row.updated_at, asset: asset ?? null } : null, collectionMapping: collectionMappingMap.has(slot.key) ? camel(collectionMappingMap.get(slot.key)) : null };
      }) };
    }
    case 'saveWebsiteImageAssignment': {
      mustAdmin();
      const slotKey = publicImageSlotKey(payload.slotKey);
      const assetId = uuid(payload.assetId, 'Media asset ID');
      const status = enumValue(payload.status ?? 'draft', 'Publication status', ['draft', 'published']);
      const { data: asset, error: assetError } = await service().from('media_assets').select('id,status,is_public,alt_text,category').eq('id', assetId).eq('storage_state', 'active').is('deleted_at', null).maybeSingle();
      if (assetError) throw assetError;
      if (!asset) fail(404, 'NOT_FOUND', 'The selected media asset is no longer available.');
      if (['profile', 'evidence'].includes(String((asset as Dict).category))) fail(400, 'INVALID_INPUT', 'Private profile images and logbook evidence cannot be assigned to public website slots.');
      if (status === 'published' && ((asset as Dict).status !== 'published' || (asset as Dict).is_public !== true)) fail(409, 'INVALID_STATE', 'Publish the selected media asset in the Media Library before publishing this assignment.');
      const dynamic = /^(placement|institution|organization|template):(.+)$/i.exec(slotKey);
      if (dynamic) {
        const [kind, id] = [dynamic[1].toLowerCase(), dynamic[2]];
        const [table, state] = kind === 'placement' ? ['internship_listings', 'published'] : kind === 'institution' ? ['institutions', 'verified'] : kind === 'organization' ? ['organizations', 'verified'] : ['templates', 'published'];
        let targetQuery = service().from(table).select('id').eq('id', id);
        if (kind !== 'placement' || status === 'published') targetQuery = targetQuery.eq('status', state);
        const { data: target, error: targetError } = await targetQuery.maybeSingle();
        if (targetError) throw targetError;
        if (!target) fail(404, 'NOT_FOUND', 'The selected public content is no longer available.');
      }
      const altText = text(payload.altText ?? (asset as Dict).alt_text, 'Alternative text', 500);
      const now = new Date().toISOString();
      const row = { slot_key: slotKey, media_asset_id: assetId, alt_text: altText, status, updated_by: actor!.id, updated_at: now, published_at: status === 'published' ? now : null };
      const { data, error } = await service().from('website_image_assignments').upsert(row, { onConflict: 'slot_key' }).select('slot_key,media_asset_id,alt_text,status,published_at,updated_at').single();
      // The active-asset trigger protects assignments from a cleanup race.
      // Supabase may decorate its database message, so match the stable SQLSTATE.
      if (error?.code === '23514') {
        fail(409, 'MEDIA_ASSET_UNAVAILABLE', 'The selected image was removed or became unavailable while you were saving. Refresh the Media Library, choose an active image, and retry the assignment.');
      }
      if (error?.code === '23503') {
        fail(409, 'MEDIA_ASSET_UNAVAILABLE', 'The selected image reference is no longer available. Refresh the Media Library, choose an active image, and retry the assignment.');
      }
      if (error) throw error;
      await audit(ctx, 'website_image_assignment_saved', 'website_image_slot', slotKey, null, { assetId, status });
      return { assignment: camel(data) };
    }
    case 'removeWebsiteImageAssignment': {
      mustAdmin();
      const slotKey = publicImageSlotKey(payload.slotKey);
      const { data, error } = await service().from('website_image_assignments').delete().eq('slot_key', slotKey).select('slot_key,media_asset_id').maybeSingle();
      if (error) throw error;
      if (!data) return { slotKey, removed: false };
      await audit(ctx, 'website_image_assignment_removed', 'website_image_slot', slotKey, { assetId: (data as Dict).media_asset_id }, null);
      return { slotKey, removed: true };
    }
    case 'getPublishedLegalDocuments': {
      const { data, error } = await client(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY')).from('public_legal_documents').select('id,document_id,version,title,slug,description,blocks,published_at,change_summary,requires_reacceptance').order('title');
      if (error) throw error; return { documents: (data ?? []).map((row) => camel(row)) };
    }
    case 'getPublishedLegalDocument': {
      const slug = text(payload.slug, 'Policy slug', 160);
      const { data, error } = await client(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY')).from('public_legal_documents').select('id,document_id,version,title,slug,description,blocks,published_at,change_summary,requires_reacceptance').eq('slug', slug).maybeSingle();
      if (error) throw error; if (!data) fail(404, 'NOT_FOUND', 'This policy is not published or does not exist.'); return { document: camel(data) };
    }
    case 'listAdminLegalDocuments': {
      mustAdmin(); const query = text(payload.query ?? '', 'Search', 120, false).toLowerCase(); const filter = payload.status ? enumValue(payload.status, 'Policy status', ['draft', 'published', 'archived']) : null;
      let request = service().from('legal_documents').select('id,title,slug,description,blocks,status,version,created_at,updated_at,published_at,updated_by,unpublished_at,unpublished_by').order('updated_at', { ascending: false }); if (filter) request = request.eq('status', filter);
      const { data, error } = await request; if (error) throw error; const records = (data ?? []).filter((row) => !query || `${row.title} ${row.slug}`.toLowerCase().includes(query)); return { documents: records.map((row) => camel(row)) };
    }
    case 'saveLegalDocument': {
      mustAdmin(); const documentId = payload.id ? uuid(payload.id, 'Policy ID') : null; const title = text(payload.title, 'Policy title', 240); const slug = text(payload.slug, 'Policy slug', 160); if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) fail(400, 'INVALID_INPUT', 'Policy slug must use lowercase letters, numbers, and hyphens.'); const description = text(payload.description, 'Policy description', 2000); const blocks = legalBlocks(payload.blocks); const nextStatus = enumValue(payload.status ?? 'draft', 'Policy status', ['draft', 'published', 'archived']);
      const priorResult = documentId ? await service().from('legal_documents').select('id,title,slug,description,blocks,status,version,created_at,updated_at,published_at,updated_by').eq('id', documentId).maybeSingle() : { data: null, error: null }; if (priorResult.error) throw priorResult.error; if (documentId && !priorResult.data) fail(404, 'NOT_FOUND', 'The policy was not found.'); const prior = priorResult.data as Dict | null;
      const now = new Date().toISOString(); const draft = { title, slug, description, blocks, status: nextStatus === 'published' ? 'draft' : nextStatus, updated_by: actor!.id, updated_at: now };
      const saved = documentId ? await service().from('legal_documents').update(draft).eq('id', documentId).select('id,title,slug,description,blocks,status,version,created_at,updated_at,published_at,updated_by').single() : await service().from('legal_documents').insert(draft).select('id,title,slug,description,blocks,status,version,created_at,updated_at,published_at,updated_by').single(); if (saved.error) throw saved.error; const record = saved.data as Dict;
      if (nextStatus === 'published') {
        const summary = text(payload.changeSummary ?? 'Policy update', 'Change summary', 1000);
        const materialChange = payload.materialChange === true;
        const publication = await service().rpc('publish_legal_document', { p_document_id: record.id, p_actor_id: actor!.id, p_change_summary: summary, p_source_version_id: null, p_requires_reacceptance: materialChange });
        if (publication.error) throw publication.error;
        await audit(ctx, 'legal_policy_published', 'legal_document', String(record.id), prior, { version: (publication.data as Dict).version, status: 'published', change_summary: summary });
        const ruleResult = await service().from('legal_policy_requirements').select('workflow,required,require_reacceptance_on_material_change,affected_roles,material_change_description').eq('document_id', record.id).maybeSingle();
        if (ruleResult.error) throw ruleResult.error;
        if (ruleResult.data?.required && ruleResult.data.require_reacceptance_on_material_change && materialChange) {
          const audience = await service().from('profiles').select('id,role').eq('status', 'active').in('role', ruleResult.data.affected_roles?.length ? ruleResult.data.affected_roles : ['student','hostSupervisor','universityCoordinator']);
          if (audience.error) throw audience.error;
          const version = publication.data as Dict;
          for (const recipient of audience.data ?? []) {
            try { await notify(ctx, recipient.id, 'legal_policy_reacceptance_required', 'Policy update requires your review', `${title} version ${version.version} is now published. ${ruleResult.data.material_change_description || summary} Review the exact policy version and acknowledge it to continue.`, `/policies/${slug}`, `legal-policy:${record.id}:${version.version}:${recipient.id}`); }
            catch (notificationError) { console.error(JSON.stringify({ event: 'legal_policy_notice_queue_failed', documentId: record.id, recipientId: recipient.id, code: notificationError instanceof Error ? notificationError.name : 'UNKNOWN' })); }
          }
        }
        const { data: refreshed, error } = await service().from('legal_documents').select('id,title,slug,description,blocks,status,version,created_at,updated_at,published_at,updated_by').eq('id', record.id).single(); if (error) throw error; return { document: camel(refreshed) };
      }
      if (nextStatus === 'archived') { const result = await service().rpc('unpublish_legal_document', { p_document_id: record.id, p_actor_id: actor!.id, p_archive: true }); if (result.error) throw result.error; await audit(ctx, 'legal_policy_archived', 'legal_document', String(record.id), prior, { status: 'archived' }); }
      await audit(ctx, documentId ? 'legal_policy_saved' : 'legal_policy_created', 'legal_document', String(record.id), prior, { status: nextStatus }); return { document: camel(record) };
    }
    case 'getAdminLegalPolicyVersions': {
      mustAdmin(); const id = uuid(payload.id, 'Policy ID'); const { data, error } = await service().from('legal_document_versions').select('id,document_id,version,title,slug,description,blocks,published_at,published_by,change_summary,requires_reacceptance').eq('document_id', id).order('version', { ascending: false }); if (error) throw error; return { versions: (data ?? []).map((row) => camel(row)) };
    }
    case 'unpublishLegalDocument': {
      mustAdmin(); const id = uuid(payload.id, 'Policy ID'); const archive = payload.archive === true; const before = await service().from('legal_documents').select('id,status,version,title').eq('id', id).maybeSingle(); if (before.error) throw before.error; if (!before.data) fail(404, 'NOT_FOUND', 'The policy was not found.'); const result = await service().rpc('unpublish_legal_document', { p_document_id: id, p_actor_id: actor!.id, p_archive: archive }); if (result.error) throw result.error; await audit(ctx, archive ? 'legal_policy_archived' : 'legal_policy_unpublished', 'legal_document', id, before.data, { status: archive ? 'archived' : 'draft' }); return { ok: true };
    }
    case 'restoreLegalDocumentVersion': {
      mustAdmin(); const id = uuid(payload.id, 'Policy ID'); const versionId = uuid(payload.versionId, 'Historical version ID'); const summary = text(payload.changeSummary ?? 'Historical version restored', 'Change summary', 1000); const result = await service().rpc('publish_legal_document', { p_document_id: id, p_actor_id: actor!.id, p_change_summary: `Restored historical content: ${summary}`, p_source_version_id: versionId, p_requires_reacceptance: payload.materialChange === true }); if (result.error) throw result.error; await audit(ctx, 'legal_policy_restored', 'legal_document', id, null, { source_version_id: versionId, version: (result.data as Dict).version }); return { version: camel(result.data) };
    }
    case 'updateLegalPolicyRequirement': {
      mustAdmin(); const documentId = uuid(payload.documentId, 'Policy ID');
      const workflow = enumValue(payload.workflow, 'Workflow', ['registration', 'academic_services_request', 'provider_assignment', 'general']);
      if (typeof payload.required !== 'boolean' || typeof payload.requireReacceptanceOnMaterialChange !== 'boolean') fail(400, 'INVALID_INPUT', 'Acknowledgement settings are invalid.');
      if (!Array.isArray(payload.affectedRoles) || payload.affectedRoles.length > 8 || payload.affectedRoles.some((role) => !['student','hostSupervisor','universityCoordinator','institutionAdmin','platformAdmin'].includes(String(role)))) fail(400, 'INVALID_INPUT', 'Affected roles are invalid.');
      const prior = await service().from('legal_policy_requirements').select('document_id,workflow,required,require_reacceptance_on_material_change,affected_roles,material_change_description,updated_at,updated_by').eq('document_id', documentId).maybeSingle(); if (prior.error) throw prior.error;
      const { data, error } = await service().from('legal_policy_requirements').upsert({ document_id: documentId, workflow, required: payload.required, require_reacceptance_on_material_change: payload.requireReacceptanceOnMaterialChange, affected_roles: payload.affectedRoles, material_change_description: text(payload.materialChangeDescription ?? '', 'Material change description', 1000, false) || null, updated_at: new Date().toISOString(), updated_by: actor!.id }, { onConflict: 'document_id' }).select('document_id,workflow,required,require_reacceptance_on_material_change,affected_roles,material_change_description,updated_at,updated_by').single();
      if (error) throw error; await audit(ctx, 'legal_policy_reacceptance_configured', 'legal_document', documentId, prior.data, data); return { requirement: camel(data) };
    }
    case 'getRequiredPolicyAcceptances': {
      if (!actor) fail(401, 'UNAUTHENTICATED', 'Sign in to continue.');
      const [policies, requirements, acceptances] = await Promise.all([
        service().from('public_legal_documents').select('id,document_id,version,title,slug,description,blocks,published_at,change_summary,requires_reacceptance'),
        service().from('legal_policy_requirements').select('document_id,workflow,required,require_reacceptance_on_material_change,affected_roles'),
        service().from('legal_policy_acceptances').select('document_id,version_id,workflow,accepted_at').eq('user_id', actor!.id),
      ]);
      for (const result of [policies, requirements, acceptances]) if (result.error) throw result.error;
      const required = (policies.data ?? []).flatMap((policy) => { const rule = (requirements.data ?? []).find((item) => item.document_id === policy.document_id); if (!rule?.required || (rule.affected_roles?.length && !rule.affected_roles.includes(actor!.profile.role))) return []; const reaccept = rule.require_reacceptance_on_material_change && policy.requires_reacceptance; const ok = (acceptances.data ?? []).some((item) => item.document_id === policy.document_id && item.workflow === rule.workflow && (!reaccept || item.version_id === policy.id)); return ok ? [] : [{ ...camel(policy), workflow: rule.workflow }]; });
      return { policies: required };
    }
    case 'acceptLegalPolicyVersion': {
      if (!actor) fail(401, 'UNAUTHENTICATED', 'Sign in to continue.');
      const versionId = uuid(payload.versionId, 'Policy version ID'); const workflow = enumValue(payload.workflow, 'Acceptance workflow', ['registration', 'academic_services_request', 'provider_assignment', 'general']);
      const version = await service().from('legal_document_versions').select('id,document_id,version').eq('id', versionId).maybeSingle(); if (version.error) throw version.error; if (!version.data) fail(404, 'NOT_FOUND', 'The policy version was not found.');
      const current = await service().from('legal_document_publications').select('version_id').eq('document_id', version.data.document_id).maybeSingle(); if (current.error) throw current.error; if (current.data?.version_id !== versionId) fail(409, 'STALE_POLICY_VERSION', 'This policy changed. Review the latest published version before accepting.');
      const rule = await service().from('legal_policy_requirements').select('workflow,required,affected_roles').eq('document_id', version.data.document_id).maybeSingle(); if (rule.error) throw rule.error; if (rule.data?.workflow !== workflow) fail(400, 'INVALID_WORKFLOW', 'The acknowledgement does not match this policy workflow.'); if (rule.data?.affected_roles?.length && !rule.data.affected_roles.includes(actor!.profile.role)) fail(403, 'FORBIDDEN', 'This policy acknowledgement is not applicable to your account.');
      const inserted = await db!.from('legal_policy_acceptances').insert({ user_id: actor!.id, document_id: version.data.document_id, version_id: versionId, acceptance_method: 'explicit_checkbox', workflow }).select('id,document_id,version_id,accepted_at,acceptance_method,workflow').single(); if (inserted.error) { if (inserted.error.code === '23505') return { accepted: true, alreadyAccepted: true }; throw inserted.error; } return { accepted: true, acceptance: camel(inserted.data) };
    }
    case 'adminLegalAcceptanceOverview': { mustAdmin(); return await adminLegalAcceptanceOverview(ctx); }
    case 'dashboard': return adminDashboard(ctx);
    case 'adminSendNotification': {
      mustAdmin();
      const audience = enumValue(payload.audience, 'Audience', ['All users', 'All active students', 'Hosts with pending verification', 'Verified hosts', 'Institution staff', 'Students without applications']);
      const subject = text(payload.subject, 'Subject', 180);
      const body = text(payload.body, 'Message', 4000);
      const channel = enumValue(payload.channel ?? 'email', 'Channel', ['email', 'in_app']);
      const roleMap: Record<string, string[]> = {
        'All users': ['student', 'hostSupervisor', 'universityCoordinator', 'institutionAdmin'],
        'All active students': ['student'],
        'Hosts with pending verification': ['hostSupervisor'],
        'Verified hosts': ['hostSupervisor'],
        'Institution staff': ['universityCoordinator', 'institutionAdmin'],
        'Students without applications': ['student'],
      };
      const roles = roleMap[audience];
      const profiles = await fetchAllPages((start, end) => service().from('profiles').select('id,role,status').in('role', roles).eq('status', 'active').range(start, end));
      const recipients = profiles.map((row) => String(row.id));
      if (!recipients.length) fail(409, 'INVALID_STATE', 'No active accounts match this audience.');
      const dedupeKey = `admin_notification:${Date.now().toString(36)}`;
      let queued = 0;
      for (const recipientId of recipients) {
        await notify(ctx, recipientId, 'admin_announcement', subject, body, '/notifications', `${dedupeKey}:${recipientId}`);
        queued += 1;
      }
      // Kick a bounded batch so the announcement does not sit in the queue
      // waiting for an external scheduler. Failures are recorded per delivery.
      try { await processEmailDeliveryBatch(ctx, Math.min(Math.max(queued, 1), 20)); } catch { /* worker retries on next run */ }
      await audit(ctx, 'admin_notification_sent', 'notification', null, null, { audience, subject, channel, recipients: queued });
      return { audience, subject, channel, recipients: queued, queued };
    }
    case 'adminAddUserNote': {
      mustAdmin();
      const targetId = uuid(payload.uid, 'User ID');
      const note = text(payload.note, 'Note', 2000);
      const target = await getById(service(), 'profiles', targetId);
      const inserted = await service().from('audit_logs').insert({ ...auditData('admin_user_note', 'profile', targetId, null, { note }), actor_id: actor!.id, institution_id: actor!.profile.institution_id ?? null, request_id: ctx.requestId }).select('id,created_at').single();
      if (inserted.error) throw inserted.error;
      return { id: String((inserted.data as Dict).id), note, author: actor!.profile.display_name ?? actor!.email ?? 'Administrator', at: (inserted.data as Dict).created_at, target: target.id };
    }
    case 'adminRetryEmailDeliveries': {
      mustAdmin();
      const ids = Array.isArray(payload.ids) ? payload.ids.map((value) => text(value, 'Delivery ID', 120)) : [];
      if (!ids.length) fail(400, 'INVALID_INPUT', 'Select at least one delivery to retry.');
      let requeued = 0;
      for (const rawId of ids) {
        if (rawId.startsWith('delivery:')) {
          const deliveryId = uuid(rawId.slice('delivery:'.length), 'Delivery ID');
          const updated = await service().from('notification_deliveries').update({ status: 'queued', attempt_count: 0, next_attempt_at: new Date().toISOString(), failure_code: null, processing_started_at: null, processing_lease_id: null }).eq('id', deliveryId).eq('channel', 'email').in('status', ['failed', 'suppressed']).select('id').maybeSingle();
          if (updated.error) throw updated.error;
          if (updated.data) requeued += 1;
        } else {
          const messageId = uuid(rawId, 'Message ID');
          const message = await service().from('email_one_off_messages').select('id,recipient_email,subject,message_body,status').eq('id', messageId).maybeSingle();
          if (message.error) throw message.error;
          if (!message.data || !['failed', 'suppressed'].includes(String(message.data.status))) continue;
          const row = message.data as Dict;
          const rendered = renderNotificationEmail({ id: messageId, template_key: 'one_off', subject: String(row.subject) }, { title: String(row.subject), message: String(row.message_body) });
          const result = await sendBrevoEmail({ to: [{ email: String(row.recipient_email) }], subject: rendered.subject, htmlContent: rendered.htmlContent, textContent: rendered.textContent, tags: ['internshipnodes', 'one-off', 'retry'] });
          if (result.accepted) {
            await service().from('email_one_off_messages').update({ status: 'sent', sent_at: new Date().toISOString(), provider_message_id: result.providerMessageId, failure_code: null, safe_failure_message: null }).eq('id', messageId);
            requeued += 1;
          } else {
            await service().from('email_one_off_messages').update({ status: 'failed', failure_code: result.code, safe_failure_message: 'The provider rejected this retry. Review the recipient and content.' }).eq('id', messageId);
          }
        }
      }
      if (requeued > 0) { try { await processEmailDeliveryBatch(ctx, Math.min(requeued, 10)); } catch { /* worker will pick up on next run */ } }
      await audit(ctx, 'email_deliveries_retried', 'notification_delivery', null, null, { requested: ids.length, requeued });
      return { requested: ids.length, requeued };
    }
    case 'adminRevokeSession': {
      mustAdmin();
      const targetId = uuid(payload.adminId, 'Administrator ID');
      const sessionId = text(payload.sessionId ?? '', 'Session ID', 200, false);
      const target = await getById(service(), 'profiles', targetId);
      if (targetId === actor!.id) fail(403, 'FORBIDDEN', 'You cannot revoke your own session here.');
      let revoked = false;
      try {
        const result = await service().auth.admin.signOut(sessionId || targetId, 'global');
        revoked = !result.error;
      } catch { revoked = false; }
      await audit(ctx, 'admin_session_revoked', 'profile', targetId, null, { sessionId: sessionId || null, revoked });
      return { adminId: targetId, sessionId, revoked };
    }
    case 'adminValidateImport': {
      mustAdmin();
      const csv = text(payload.csv, 'CSV content', 200000);
      const lines = csv.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      if (lines.length < 2) fail(400, 'INVALID_INPUT', 'The CSV must include a header row and at least one data row.');
      const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
      const required = ['name', 'type', 'town', 'region'];
      const missing = required.filter((field) => !headers.includes(field));
      if (missing.length) fail(400, 'INVALID_INPUT', `Missing required columns: ${missing.join(', ')}.`);
      const rows = lines.slice(1).map((line, index) => {
        const cells = line.split(',').map((c) => c.trim());
        const record = Object.fromEntries(headers.map((h, i) => [h, cells[i] ?? '']));
        const problems: string[] = [];
        if (!record.name) problems.push('name is required');
        if (!record.town) problems.push('town is required');
        if (!record.region) problems.push('region is required');
        return { row: index + 2, ok: problems.length === 0, message: problems.length ? problems.join('; ') : 'Ready to import', data: record };
      });
      return { rows, total: rows.length, valid: rows.filter((r) => r.ok).length };
    }
    case 'adminCommitImport': {
      mustAdmin();
      const kind = enumValue(payload.kind ?? 'organization', 'Import type', ['organization', 'institution']);
      const table = kind === 'organization' ? 'organizations' : 'institutions';
      const rows = Array.isArray(payload.rows) ? payload.rows : [];
      if (!rows.length) fail(400, 'INVALID_INPUT', 'There are no valid rows to import.');
      let imported = 0;
      for (const raw of rows) {
        const record = asDict(asDict(raw).data ?? raw);
        if (!record.name || !record.town || !record.region) continue;
        const inserted = await service().from(table).insert({ name: text(record.name, 'Name', 180), type: text(record.type ?? 'other', 'Type', 80, false) || 'other', town: text(record.town, 'Town', 100), region: enumValue(record.region, 'Region', [...REGIONS]), contact_email: record.contactEmail ? email(record.contactEmail, 'Contact email') : null, status: 'pending', created_by: actor!.id }).select('id').single();
        if (inserted.error) throw inserted.error;
        imported += 1;
      }
      await audit(ctx, 'admin_import_committed', kind, null, null, { imported, fileName: text(payload.fileName ?? 'import.csv', 'File name', 200, false) });
      return { imported, kind };
    }
    case 'adminSetAutomationStatus': {
      mustAdmin();
      const eventKey = text(payload.eventKey, 'Automation', 120);
      const status = enumValue(payload.status, 'Automation status', ['active', 'paused']);
      const saved = await service().from('automation_settings').upsert({ event_key: eventKey, status, updated_by: actor!.id, updated_at: new Date().toISOString() }, { onConflict: 'event_key' }).select('event_key,status').single();
      if (saved.error) throw saved.error;
      await audit(ctx, 'automation_status_changed', 'automation', eventKey, null, { status });
      return { id: eventKey, status };
    }
    case 'adminUpdateAutomationLimits': {
      mustAdmin();
      const eventKey = text(payload.eventKey, 'Automation', 120);
      const maxRunsPerHour = integer(payload.maxRunsPerHour ?? 0, 'Max runs per hour', 0, 10000);
      const dedupeWindowHours = integer(payload.dedupeWindowHours ?? 0, 'Dedupe window', 0, 720);
      const saved = await service().from('automation_settings').upsert({ event_key: eventKey, max_runs_per_hour: maxRunsPerHour, dedupe_window_hours: dedupeWindowHours, updated_by: actor!.id, updated_at: new Date().toISOString() }, { onConflict: 'event_key' }).select('event_key,max_runs_per_hour,dedupe_window_hours').single();
      if (saved.error) throw saved.error;
      await audit(ctx, 'automation_limits_updated', 'automation', eventKey, null, { maxRunsPerHour, dedupeWindowHours });
      return { id: eventKey, maxRunsPerHour, dedupeWindowHours };
    }
    case 'adminRunAutomationNow': {
      mustAdmin();
      const eventKey = text(payload.eventKey, 'Automation', 120);
      const settings = await service().from('automation_settings').select('status').eq('event_key', eventKey).maybeSingle();
      if (settings.error) throw settings.error;
      if (String(settings.data?.status ?? 'active') === 'paused') fail(409, 'INVALID_STATE', 'Resume this automation before running it.');
      const processed = await processEmailDeliveryBatch(ctx, 10);
      await audit(ctx, 'automation_run_now', 'automation', eventKey, null, { processed });
      return { id: eventKey, triggered: true, processed };
    }
    case 'adminQueryRecords': return adminQuery(payload, ctx);
    case 'adminOperationalQuery': return adminOperationalQuery(payload, ctx);
    case 'adminAuditQuery': return adminAuditQuery(payload, ctx);
    case 'getAdminLogbookOversight': return adminLogbookOversight(payload, ctx);
    case 'getAdminSitePages': {
      mustAdmin(); const { data, error } = await service().from('site_pages').select('*').order('key'); if (error) throw error;
      return { pages: [...SITE_KEYS].map((key) => { const page = (data ?? []).find((row) => String((row as Dict).key) === key) as Dict | undefined; return { key, page: page ? { ...asDict(camel(page)), ...flattenSiteData(page.sections) } : null }; }) };
    }
    case 'saveSitePage': {
      mustAdmin(); const key = enumValue(payload.key, 'Page', [...SITE_KEYS]); const data = object(payload.data, 'Page data');
      for (const field of Object.keys(data)) if (!SITE_FIELDS.has(field)) fail(400, 'INVALID_INPUT', `Page field ${field} is not supported.`);
      const title = text(data.title, 'Page title', 240); const status = enumValue(data.status ?? 'draft', 'Page status', ['draft', 'published', 'archived']);
      const extras = Object.fromEntries(['announcement', 'checklist', 'chapters', 'chapterGuidance'].filter((field) => typeof data[field] === 'string').map((field) => [field, String(data[field]).slice(0, 10000)]));
      const sections = Object.entries(extras).map(([name, value]) => ({ key: name, value }));
      const row = { key, eyebrow: text(data.eyebrow, 'Eyebrow', 120, false) || null, title, description: text(data.description, 'Description', 1000, false) || null, body: text(data.body, 'Page body', 10000, false) || null, sections, status, updated_by: actor!.id };
      const existing = await service().from('site_pages').select('key').eq('key', key).maybeSingle(); if (existing.error) throw existing.error;
      const result = existing.data ? await service().from('site_pages').update(row).eq('key', key).select('*').single() : await service().from('site_pages').insert(row).select('*').single();
      if (result.error) throw result.error; await audit(ctx, 'site_page_saved', 'site_page', key, null, { status });
      return { page: { ...asDict(camel(result.data)), ...extras } };
    }
    case 'saveSiteSettings': {
      mustAdmin(); const { settings, status } = validateSiteSettings(payload.data);
      const { data: saved, error } = await service().rpc('admin_save_site_settings', { p_actor: actor!.id, p_data: settings, p_status: status });
      if (error) throw error; return { id: typeof saved === 'string' ? saved : asDict(saved).id, status };
    }
    case 'savePublicContent': {
      mustAdmin(); const collection = text(payload.collection, 'Content type', 40); const config = CONTENT_TABLES[collection]; if (!config) fail(400, 'INVALID_INPUT', 'Content type is not supported.');
      const input = object(payload.data, 'Content data'); const row: Dict = {};
      const requiredByTable: Record<string, string[]> = { events: ['title', 'start_at', 'venue', 'category'], resources: ['title', 'body'], faqs: ['question', 'answer'], templates: ['title', 'body'], news: ['title', 'body'], testimonials: ['quote', 'author'] };
      for (const field of config.fields) {
        if (field === 'id') continue;
        const camelName = field.replace(/_([a-z])/g, (_m, letter: string) => letter.toUpperCase());
        const value = input[camelName] ?? input[field];
        if (field === 'status') row.status = enumValue(value ?? 'draft', 'Content status', ['draft', 'published', 'archived']);
        else if (value !== undefined) {
          const required = requiredByTable[collection].includes(field);
          row[field] = field === 'start_at' ? parseDate(value, 'Event date', required) : text(value, camelName, field === 'body' || field === 'answer' || field === 'description' ? 10000 : 1000, required) || (required ? '' : null);
        }
      }
      for (const required of requiredByTable[collection]) if (!row[required]) fail(400, 'INVALID_INPUT', `Content field ${required} is required.`);
      const contentId = payload.id ? uuid(payload.id, 'Content ID') : null;
      if (row.status === 'published') row.published_at = new Date().toISOString();
      const result = contentId ? await service().from(config.table).update(row).eq('id', contentId).select('*').maybeSingle() : await service().from(config.table).insert({ ...row, created_by: actor!.id }).select('*').single();
      if (contentId && result.data === null && !result.error) fail(404, 'NOT_FOUND', 'The requested content was not found.');
      if (result.error) throw result.error; await audit(ctx, 'public_content_saved', collection, String((result.data as Dict).id), null, { status: row.status }); return { record: camel(result.data) };
    }
    case 'deletePublicContent': {
      mustAdmin(); const collection = text(payload.collection, 'Content type', 40); const config = CONTENT_TABLES[collection]; if (!config) fail(400, 'INVALID_INPUT', 'Content type is not supported.');
      const contentId = uuid(payload.id, 'Content ID'); const { data, error } = await service().from(config.table).delete().eq('id', contentId).select('id').maybeSingle(); if (error) throw error; if (!data) fail(404, 'NOT_FOUND', 'The requested content was not found.'); await audit(ctx, 'public_content_deleted', collection, contentId, null, null); return { id: contentId };
    }
    case 'saveNetworkRecord': {
      mustAdmin(); const kind = enumValue(payload.kind, 'Network type', ['organization', 'institution']); const table = kind === 'organization' ? 'organizations' : 'institutions'; const data = object(payload.data, 'Network record');
      const type = text(data.type, 'Type', 80, false);
      const row: Dict = { name: text(data.name, 'Name', 180), type: type.length >= 2 ? type : 'other', town: text(data.town, 'Town', 100), region: enumValue(data.region, 'Region', [...REGIONS]), contact_email: data.contactEmail ? email(data.contactEmail, 'Contact email') : null, status: enumValue(data.status ?? 'pending', 'Status', ['pending', 'verified', 'rejected', 'archived']) };
      if (data.website) row.website = text(data.website, 'Website', 400);
      if (row.website && !/^https:\/\//i.test(String(row.website))) fail(400, 'INVALID_INPUT', 'Website must use HTTPS.');
      if (data.description !== undefined) row.description = text(data.description, 'Description', 2000, false) || null;
      if (data.address !== undefined) row.address = text(data.address, 'Address', 300, false) || null;
      if (data.verificationNote !== undefined) row.verification_note = text(data.verificationNote, 'Verification note', 1500, false) || null;
      if (row.status === 'rejected' && !row.verification_note) fail(400, 'INVALID_INPUT', 'A rejection reason is required.');
      if (kind === 'organization') {
        if (data.officialPhone !== undefined) row.official_phone = text(data.officialPhone, 'Official phone', 40, false) || null;
        if (data.registrationNumber !== undefined) row.registration_number = text(data.registrationNumber, 'Registration number', 120, false) || null;
      } else {
        if (data.officialEmail) row.official_email = email(data.officialEmail, 'Official email');
        if (data.accreditationDetails !== undefined) row.accreditation_details = text(data.accreditationDetails, 'Accreditation details', 2000, false) || null;
      }
      if (row.status === 'verified') { row.verified_by = actor!.id; row.verified_at = new Date().toISOString(); }
      else { row.verified_by = null; row.verified_at = null; }
      const recordId = payload.id ? uuid(payload.id, 'Network record ID') : null;
      const expectedStatus = payload.expectedStatus ? enumValue(payload.expectedStatus, 'Expected status', ['pending', 'verified', 'rejected', 'archived']) : null;
      const prior = recordId ? await getById(service(), table, recordId, 'id,status,verification_note') : null;
      if (recordId && expectedStatus && String(prior?.status) !== expectedStatus) fail(409, 'INVALID_STATE', 'This verification record changed while you were reviewing it. Refresh the queue before deciding again.');
      let updateQuery = recordId ? service().from(table).update(row).eq('id', recordId) : null;
      if (updateQuery && expectedStatus) updateQuery = updateQuery.eq('status', expectedStatus);
      const result = recordId ? await updateQuery!.select('*').maybeSingle() : await service().from(table).insert({ ...row, created_by: actor!.id }).select('*').single();
      if (recordId && !result.data && !result.error) fail(409, 'INVALID_STATE', 'This verification record was already decided.');
      if (result.error) throw result.error; await audit(ctx, 'network_record_saved', kind, String((result.data as Dict).id), null, { status: row.status }); return { record: camel(result.data) };
    }
    case 'saveInternship': {
      mustAdmin(); const data = object(payload.data, 'Listing data'); const organizationId = uuid(data.organizationId, 'Organisation ID');
      const status = enumValue(data.status ?? 'draft', 'Listing status', ['draft', 'published', 'archived']);
      const listingId = payload.id ? uuid(payload.id, 'Listing ID') : null;
      const prior = listingId ? await service().from('internship_listings').select('organization_id,slots_total,slots_available,created_by,status').eq('id', listingId).maybeSingle() : { data: null, error: null };
      if (prior.error) throw prior.error;
      if (listingId && !prior.data) fail(404, 'NOT_FOUND', 'The requested placement was not found.');
      const priorRow = prior.data as Dict | null;
      if (priorRow && priorRow.organization_id !== organizationId) fail(409, 'INVALID_STATE', 'A placement cannot be moved to another organisation after creation.');
      const reserved = priorRow ? Number(priorRow.slots_total) - Number(priorRow.slots_available) : 0;
      const requestedAvailable = data.slotsAvailable !== undefined ? integer(data.slotsAvailable, 'Available slots', 0, 1000) : data.slots !== undefined ? integer(data.slots, 'Available slots', 0, 1000) : data.slotsTotal !== undefined ? integer(data.slotsTotal, 'Total slots', 1, 1000) : 1;
      const total = data.slotsTotal === undefined ? requestedAvailable + reserved : integer(data.slotsTotal, 'Total slots', 1, 1000);
      if (total > 1000) fail(400, 'INVALID_INPUT', 'The total number of placement slots cannot exceed 1,000.');
      if (total < reserved) fail(409, 'INVALID_STATE', 'The total capacity cannot be lower than reserved applications.');
      const available = data.slotsAvailable !== undefined ? integer(data.slotsAvailable, 'Available slots', 0, total - reserved) : data.slotsTotal !== undefined && data.slots === undefined ? total - reserved : integer(data.slots ?? requestedAvailable, 'Available slots', 0, total - reserved);
      const row: Dict = { title: text(data.title, 'Title', 180), role: text(data.role, 'Role', 180), discipline: text(data.discipline, 'Discipline', 180, false) || null, organization_id: organizationId, town: text(data.town, 'Town', 100), region: enumValue(data.region, 'Region', [...REGIONS]), slots_total: total, slots_available: available, support: text(data.support, 'Support', 300, false) || null, stipend: text(data.stipend, 'Stipend', 300, false) || null, duration_weeks: data.durationWeeks ? integer(data.durationWeeks, 'Duration', 1, 104) : null, application_deadline: parseCalendarDate(data.applicationDeadline, 'Application deadline', true, true), expected_start_date: parseCalendarDate(data.expectedStartDate, 'Start date'), expected_end_date: parseCalendarDate(data.expectedEndDate, 'End date'), supervisor_name: text(data.supervisorName, 'Supervisor name', 120, false) || null, coordinator_visit_week: text(data.coordinatorVisitWeek, 'Visit week', 40, false) || null, coordinator_visit_purpose: text(data.coordinatorVisitPurpose, 'Visit purpose', 240, false) || null, description: text(data.description, 'Description', 10000), requirements: text(data.requirements, 'Requirements', 5000, false) || null, application_instructions: text(data.applicationInstructions, 'Application instructions', 5000, false) || null, featured: data.featured === true, status };
      const { data: org, error: orgError } = await service().from('organizations').select('status').eq('id', organizationId).maybeSingle(); if (orgError) throw orgError;
      if (!org) return fail(400, 'INVALID_INPUT', 'Select an available host organisation.');
      if (status === 'published' && org.status !== 'verified') fail(409, 'INVALID_STATE', 'Listings can be published only for verified organisations.');
      if (status === 'published') { row.published_at = new Date().toISOString(); row.published_by = actor!.id; row.archived_at = null; }
      else if (status === 'draft') { row.published_at = null; row.published_by = null; row.archived_at = null; }
      else row.archived_at = new Date().toISOString();
      let result;
      if (listingId && priorRow) result = await service().from('internship_listings').update(row).eq('id', listingId).eq('slots_total', priorRow.slots_total).eq('slots_available', priorRow.slots_available).select('*').maybeSingle();
      else result = await service().from('internship_listings').insert({ ...row, created_by: actor!.id }).select('*').single();
      if (result.error) throw result.error;
      if (!result.data) fail(409, 'INVALID_STATE', 'Placement capacity changed while you were editing. Reload and try again.');
      await audit(ctx, 'internship_saved', 'internship_listing', String((result.data as Dict).id), priorRow, { status, slotsTotal: total, slotsAvailable: available }); return { record: listingDto(result.data as Dict) };
    }
    case 'deleteInternship': {
      mustAdmin();
      const listingId = uuid(payload.id, 'Listing ID');
      const { data, error } = await service().from('internship_listings').delete().eq('id', listingId).select('id').maybeSingle();
      if (error?.code === '23503') {
        fail(409, 'LISTING_HAS_DEPENDENCIES', 'This listing has applications, placements, or other linked records and cannot be permanently deleted. No records were changed. Use Archive to close it while preserving its history.');
      }
      if (error) throw error;
      if (!data) fail(404, 'NOT_FOUND', 'The requested placement was not found.');
      await audit(ctx, 'internship_deleted', 'internship_listing', listingId, null, null);
      return { id: listingId };
    }
    case 'reviewPlacementRequest': {
      mustAdmin(); const requestId = uuid(payload.requestId, 'Request ID'); const status = enumValue(payload.status, 'Review status', ['underReview', 'changesRequested', 'rejected', 'approved']); const note = text(payload.note, 'Review note', 1500, false);
      const { data, error } = await service().rpc('admin_review_placement_request', { p_actor: actor!.id, p_request_id: requestId, p_status: status, p_note: note }); if (error) throw error; return { id: requestId, status, listingId: asDict(data).listing_id ?? null };
    }
    case 'publishPlacementRequest': {
      mustAdmin(); const requestId = uuid(payload.requestId, 'Request ID'); const { data, error } = await service().rpc('admin_publish_placement_request', { p_actor: actor!.id, p_request_id: requestId }); if (error) throw error; return { id: requestId, status: 'published', listingId: asDict(data).listing_id ?? null };
    }
    case 'reviewApplication': {
      mustAdmin(); const applicationId = uuid(payload.applicationId, 'Application ID'); const status = enumValue(payload.status, 'Application status', ['underReview', 'shortlisted', 'accepted', 'rejected']); const note = text(payload.note, 'Review note', 1000, false);
      const { error } = await service().rpc('admin_review_application', { p_actor: actor!.id, p_application_id: applicationId, p_status: status, p_note: note }); if (error) throw error; return { id: applicationId, status };
    }
    case 'reviewPlacementChangeRequest': {
      mustAdmin(); const changeId = uuid(payload.id, 'Change request ID'); const decision = enumValue(payload.decision, 'Decision', ['approved', 'rejected']); const change = await getById(service(), 'placement_change_requests', changeId);
      if (change.status !== 'pending') fail(409, 'INVALID_STATE', 'This change request has already been reviewed.');
      const { data, error } = await service().from('placement_change_requests').update({ status: decision, review_note: text(payload.note, 'Review note', 1500, false) || null, reviewed_by: actor!.id, reviewed_at: new Date().toISOString() }).eq('id', changeId).eq('status', 'pending').select('id').maybeSingle(); if (error) throw error;
      if (!data) fail(409, 'INVALID_STATE', 'This change request has already been reviewed.');
      await audit(ctx, 'placement_change_reviewed', 'placement_change_request', changeId, { status: 'pending' }, { status: decision }); return { id: changeId, status: decision };
    }
    case 'publishPlacementChangeRequest': {
      mustAdmin(); const changeId = uuid(payload.id, 'Change request ID'); const { error } = await service().rpc('admin_publish_placement_change_request', { p_actor: actor!.id, p_change_request_id: changeId }); if (error) throw error; return { id: changeId, status: 'published' };
    }
    case 'setUserRole': {
      mustAdmin(); const targetId = uuid(payload.uid, 'User ID'); const role = enumValue(payload.role, 'Role', ['student', 'hostSupervisor', 'universityCoordinator', 'institutionAdmin']); if (targetId === actor!.id) fail(403, 'FORBIDDEN', 'You cannot change your own role.');
      const target = await getById(service(), 'profiles', targetId); if (target.role === 'platformAdmin' || target.protected_admin) fail(403, 'FORBIDDEN', 'Administrator profiles are operator-managed.');
      const patch: Dict = { role, institution_id: null, organization_id: null };
      const requestedAffiliation = payload.affiliationId ? uuid(payload.affiliationId, 'Affiliation ID') : null;
      if (role === 'hostSupervisor') {
        const organizationId = requestedAffiliation ?? (target.organization_id ? String(target.organization_id) : null);
        if (!organizationId) fail(409, 'AFFILIATION_REQUIRED', 'Select a verified host organisation when assigning the host role.');
        const affiliation = await getById(service(), 'organizations', organizationId); if (affiliation.status !== 'verified') fail(409, 'AFFILIATION_REQUIRED', 'Select a verified host organisation when assigning the host role.');
        patch.organization_id = organizationId;
      }
      if (role === 'universityCoordinator' || role === 'institutionAdmin') {
        const institutionId = requestedAffiliation ?? (target.institution_id ? String(target.institution_id) : null);
        if (!institutionId) fail(409, 'AFFILIATION_REQUIRED', 'Select a verified institution when assigning this role.');
        const affiliation = await getById(service(), 'institutions', institutionId); if (affiliation.status !== 'verified') fail(409, 'AFFILIATION_REQUIRED', 'Select a verified institution when assigning this role.');
        patch.institution_id = institutionId;
      }
      const { data: updated, error } = await service().from('profiles').update(patch).eq('id', targetId).select('id,role,organization_id,institution_id,status').single(); if (error) throw error; await audit(ctx, 'user_role_changed', 'profile', targetId, { role: target.role }, { role }); return { id: targetId, role, profile: camel(updated) };
    }
    case 'setUserAffiliation': {
      mustAdmin(); const targetId = uuid(payload.uid, 'User ID'); const kind = enumValue(payload.kind, 'Affiliation type', ['organization', 'institution']); const affiliationId = uuid(payload.affiliationId, 'Affiliation ID');
      const target = await getById(service(), 'profiles', targetId); if (target.role === 'platformAdmin' || target.protected_admin) fail(403, 'FORBIDDEN', 'Administrator profiles are operator-managed.');
      if ((kind === 'organization' && target.role !== 'hostSupervisor') || (kind === 'institution' && !['universityCoordinator', 'institutionAdmin'].includes(String(target.role)))) fail(409, 'INVALID_STATE', 'Affiliation type does not match this account role.');
      const affiliation = await getById(service(), kind === 'organization' ? 'organizations' : 'institutions', affiliationId); if (affiliation.status !== 'verified') fail(409, 'INVALID_STATE', 'Accounts may be linked only to verified affiliations.');
      const patch = kind === 'organization' ? { organization_id: affiliationId, institution_id: null } : { institution_id: affiliationId, organization_id: null };
      const { error } = await service().from('profiles').update(patch).eq('id', targetId); if (error) throw error; await audit(ctx, 'user_affiliation_changed', 'profile', targetId, null, { kind, affiliationId }); return { id: targetId, kind, affiliationId };
    }
    case 'setAccountStatus': {
      mustAdmin(); const targetId = uuid(payload.uid, 'User ID'); const status = enumValue(payload.status, 'Account status', ['active', 'suspended']); const target = await getById(service(), 'profiles', targetId);
      if (targetId === actor!.id) fail(403, 'FORBIDDEN', 'You cannot change your own account status.');
      if (target.protected_admin && (status !== 'active' || !isMainAdmin(actor!))) fail(403, 'FORBIDDEN', 'Only a Main Administrator may reactivate a protected administrator.');
      if (target.role === 'platformAdmin' && !isMainAdmin(actor!)) fail(403, 'MAIN_ADMIN_REQUIRED', 'Main Administrator access is required to manage administrator status.');
      const { error } = await service().from('profiles').update({ status }).eq('id', targetId); if (error) throw error; await audit(ctx, 'account_status_changed', 'profile', targetId, { status: target.status }, { status }); return { id: targetId, status };
    }
    case 'setAdminAccess': {
      if (!actor) return fail(401, 'UNAUTHENTICATED', 'Sign in to continue.'); mainAdmin(actor); const targetId = uuid(payload.uid, 'User ID'); const grant = payload.admin === true;
      if (targetId === actor.id) fail(403, 'FORBIDDEN', 'You cannot change your own administrator access.');
      const target = await getById(service(), 'profiles', targetId); if (target.protected_admin) fail(403, 'FORBIDDEN', 'Protected administrator identities cannot be changed here.');
      if (grant) {
        const { data: authUser, error: authError } = await service().auth.admin.getUserById(targetId); if (authError || !authUser.user?.email_confirmed_at) fail(409, 'EMAIL_UNVERIFIED', 'The account must have a confirmed email before administrator access is granted.');
        const { error } = await service().from('profiles').update({ role: 'platformAdmin', status: 'active', protected_admin: false, organization_id: null, institution_id: null }).eq('id', targetId); if (error) throw error;
      } else {
        if (target.role !== 'platformAdmin') fail(409, 'INVALID_STATE', 'This account is not an administrator.');
        const { error } = await service().from('profiles').update({ role: 'student', protected_admin: false, organization_id: null, institution_id: null }).eq('id', targetId); if (error) throw error;
      }
      await audit(ctx, grant ? 'administrator_granted' : 'administrator_revoked', 'profile', targetId, { role: target.role }, { role: grant ? 'platformAdmin' : 'student' }); return { uid: targetId, admin: grant };
    }
    case 'reviewRegistration': {
      mustAdmin(); const targetId = uuid(payload.uid, 'User ID'); const decision = enumValue(payload.decision, 'Decision', ['approved', 'rejected']); const note = text(payload.note, 'Review reason', 1500, false); if (decision === 'rejected' && !note) fail(400, 'INVALID_INPUT', 'A rejection reason is required.'); const target = await getById(service(), 'profiles', targetId);
      if (!['hostSupervisor', 'universityCoordinator'].includes(String(target.role)) || target.status !== 'pending') fail(409, 'INVALID_STATE', 'This registration is not awaiting review.');
      let affiliationTable = ''; let affiliationId = '';
      if (target.role === 'hostSupervisor') { affiliationTable = 'organizations'; affiliationId = String(target.organization_id ?? ''); }
      else { affiliationTable = 'institutions'; affiliationId = String(target.institution_id ?? ''); }
      if (decision === 'approved') {
        if (!affiliationId) fail(409, 'AFFILIATION_REQUIRED', 'A pending affiliation record must be reviewed and linked first.');
        const affiliation = await getById(service(), affiliationTable, affiliationId);
        const affiliationPrior = { status: affiliation.status, verified_by: affiliation.verified_by ?? null, verified_at: affiliation.verified_at ?? null };
        if (affiliation.status === 'rejected' || affiliation.status === 'archived') fail(409, 'AFFILIATION_REQUIRED', 'This linked affiliation must be returned to pending review before the account can be approved.');
        if (affiliation.status !== 'verified') {
          const verified = await service().from(affiliationTable).update({ status: 'verified', verified_by: actor!.id, verified_at: new Date().toISOString() }).eq('id', affiliationId).select('id').maybeSingle();
          if (verified.error || !verified.data) throw verified.error ?? new Error('The linked affiliation could not be verified.');
          try {
            const activated = await service().from('profiles').update({ status: 'active' }).eq('id', targetId).eq('status', 'pending').select('id').maybeSingle();
            if (activated.error || !activated.data) throw activated.error ?? new Error('The registration could not be activated.');
          } catch (cause) {
            await service().from(affiliationTable).update(affiliationPrior).eq('id', affiliationId);
            throw cause;
          }
          await audit(ctx, 'network_record_verified', affiliationTable === 'organizations' ? 'organization' : 'institution', affiliationId, affiliationPrior, { status: 'verified', verifiedBy: actor!.id, note: note || null });
          await audit(ctx, 'registration_reviewed', 'profile', targetId, { status: target.status }, { status: 'active', note: note || null });
          await notify(ctx, targetId, 'verification_approved', 'Verification approved', 'Your account and linked affiliation have been approved.', '/dashboard', `verification-approved:${targetId}:${affiliationId}`);
          return { id: targetId, status: 'active' };
        }
      }
      const nextStatus = decision === 'approved' ? 'active' : 'rejected';
      const { data: changed, error } = await service().from('profiles').update({ status: nextStatus }).eq('id', targetId).eq('status', 'pending').select('id').maybeSingle(); if (error) throw error; if (!changed) fail(409, 'INVALID_STATE', 'This registration has already been reviewed.');
      await audit(ctx, 'registration_reviewed', 'profile', targetId, { status: target.status }, { status: nextStatus, note: note || null });
      await notify(ctx, targetId, decision === 'approved' ? 'verification_approved' : 'verification_rejected', decision === 'approved' ? 'Verification approved' : 'Verification decision', decision === 'approved' ? 'Your registration has been approved.' : `Your registration needs attention: ${note}`, '/profile', `verification-${decision}:${targetId}`);
      return { id: targetId, status: nextStatus };
    }
    case 'assignPlacementSupervisor': {
      mustAdmin(); const placementId = uuid(payload.placementId, 'Placement ID'); const supervisorUid = payload.supervisorUid ? uuid(payload.supervisorUid, 'Supervisor ID') : null; const reason = text(payload.reason, 'Reason', 1000, false);
      const { data, error } = await service().rpc('admin_change_placement_supervisor', { p_actor: actor!.id, p_placement_id: placementId, p_supervisor_id: supervisorUid, p_reason: reason || null, p_request_id: ctx.requestId }); if (error) throw error;
      return { id: placementId, supervisorUid, status: asDict(data).status ?? null };
    }
    case 'setPlacementStatus': {
      mustAdmin(); const placementId = uuid(payload.placementId, 'Placement ID'); const status = enumValue(payload.status, 'Placement status', ['completed', 'cancelled', 'archived']); const reason = text(payload.reason, 'Reason', 2000, status !== 'completed');
      const { data, error } = await service().rpc('admin_change_placement_status', { p_actor: actor!.id, p_placement_id: placementId, p_to_status: status, p_reason: reason || null, p_request_id: ctx.requestId }); if (error) throw error;
      return { id: placementId, status: asDict(data).status ?? status };
    }
    case 'resolveEnquiry': {
      mustAdmin(); const enquiryId = uuid(payload.id, 'Enquiry ID'); const status = enumValue(payload.status, 'Enquiry status', ['new', 'inProgress', 'resolved']);
      const prior = await getById(service(), 'enquiries', enquiryId);
      if (prior.status === 'closed') fail(409, 'INVALID_STATE', 'Closed enquiries cannot be reopened.');
      const patch = { status, resolved_by: status === 'resolved' ? actor!.id : null, resolved_at: status === 'resolved' ? new Date().toISOString() : null };
      const { data, error } = await service().from('enquiries').update(patch).eq('id', enquiryId).eq('status', prior.status).select('id').maybeSingle();
      if (error) throw error; if (!data) fail(409, 'INVALID_STATE', 'This enquiry changed while it was being updated. Reload and try again.');
      await audit(ctx, 'enquiry_status_changed', 'enquiry', enquiryId, { status: prior.status }, { status }); return { id: enquiryId, status };
    }
    case 'reviewContentReport': {
      mustAdmin(); const reportId = uuid(payload.id, 'Report ID'); const status = enumValue(payload.status, 'Report status', ['underReview', 'dismissed', 'actionTaken']); const report = await getById(service(), 'content_reports', reportId);
      if (!['new', 'underReview'].includes(String(report.status))) fail(409, 'INVALID_STATE', 'This content report has already been resolved.');
      if (status === 'actionTaken') {
        const type = String(report.target_type);
        const targetId = String(report.target_id);
        const mapping: Record<string, { table: string; patch: Dict }> = {
          internship: { table: 'internship_listings', patch: { status: 'archived', archived_at: new Date().toISOString() } },
          organization: { table: 'organizations', patch: { status: 'archived' } },
          institution: { table: 'institutions', patch: { status: 'archived' } },
        };
        const configured = mapping[type];
        const candidates = configured ? [configured] : type === 'content' ? Object.values(CONTENT_TABLES).map(({ table }) => ({ table, patch: { status: 'archived' } })) : [];
        let archived = false;
        for (const candidate of candidates) {
          const found = await service().from(candidate.table).select('id').eq('id', targetId).maybeSingle();
          if (found.error) throw found.error;
          if (!found.data) continue;
          const updated = await service().from(candidate.table).update(candidate.patch).eq('id', targetId).select('id').maybeSingle();
          if (updated.error) throw updated.error;
          archived = Boolean(updated.data);
          break;
        }
        if (!archived) fail(404, 'NOT_FOUND', 'The reported content is no longer available.');
      }
      const { data, error } = await service().from('content_reports').update({ status, reviewed_by: actor!.id, reviewed_at: new Date().toISOString() }).eq('id', reportId).eq('status', report.status).select('id').maybeSingle(); if (error) throw error;
      if (!data) fail(409, 'INVALID_STATE', 'This content report has already been resolved.');
      await audit(ctx, 'content_report_reviewed', 'content_report', reportId, { status: report.status }, { status }); return { id: reportId, status };
    }
    case 'createCvEvidence': {
      active('student');
      const title = text(payload.title, 'Evidence title', 180);
      const evidenceType = enumValue(payload.evidenceType ?? 'certificate', 'Evidence type', ['certificate', 'award']);
      const documentType = payload.documentType == null || payload.documentType === '' ? null : enumValue(payload.documentType, 'Document type', ['academic_certificate', 'academic_transcript', 'diploma', 'degree_certificate', 'professional_certification', 'award_recognition', 'other_supporting']);
      const issuer = text(payload.issuer ?? '', 'Issuing organisation', 180, false);
      const issueDate = parseCalendarDate(payload.issueDate, 'Issue date');
      const expiryDate = parseCalendarDate(payload.expiryDate, 'Expiry date');
      const description = text(payload.description ?? '', 'Evidence description', 2000, false);
      const verificationUrl = text(payload.verificationUrl ?? '', 'Verification URL', 500, false);
      if (verificationUrl && !/^https:\/\//i.test(verificationUrl)) fail(400, 'INVALID_INPUT', 'Verification URL must use HTTPS.');
      const { data, error } = await service().from('student_cv_evidence').insert({ student_id: actor!.id, title, evidence_type: evidenceType, document_type: documentType, issuer: issuer || null, issue_date: issueDate, expiry_date: expiryDate, description: description || null, verification_url: verificationUrl || null }).select('id,title,evidence_type,document_type,issuer,issue_date,expiry_date,description,verification_url,profile_file_id,created_at,updated_at').single();
      if (error) throw error;
      return { evidence: camel(data) };
    }
    case 'updateCvEvidence': {
      active('student');
      const evidenceId = uuid(payload.id, 'Evidence ID');
      const documentType = enumValue(payload.documentType, 'Document type', ['academic_certificate', 'academic_transcript', 'diploma', 'degree_certificate', 'professional_certification', 'award_recognition', 'other_supporting']);
      const current = await service().from('student_cv_evidence').select('id').eq('id', evidenceId).eq('student_id', actor!.id).maybeSingle();
      if (current.error) throw current.error;
      if (!current.data) fail(404, 'NOT_FOUND', 'Evidence is not available.');
      const patch: Dict = { document_type: documentType };
      for (const [input, column] of [['title', 'title'], ['issuer', 'issuer'], ['description', 'description'], ['verificationUrl', 'verification_url']] as const) if (payload[input] !== undefined) patch[column] = text(payload[input] ?? '', input, input === 'title' ? 180 : input === 'description' ? 2000 : 500, input === 'title' ? true : false) || null;
      if (payload.issueDate !== undefined) patch.issue_date = parseCalendarDate(payload.issueDate, 'Issue date');
      if (payload.expiryDate !== undefined) patch.expiry_date = parseCalendarDate(payload.expiryDate, 'Expiry date');
      const updated = await service().from('student_cv_evidence').update(patch).eq('id', evidenceId).eq('student_id', actor!.id).select('id,title,evidence_type,document_type,issuer,issue_date,expiry_date,description,verification_url,profile_file_id,created_at,updated_at').single();
      if (updated.error) throw updated.error;
      return { evidence: camel(updated.data) };
    }
    case 'listMyCvEvidence': {
      active('student');
      const { data, error } = await service().from('student_cv_evidence').select('id,title,evidence_type,document_type,issuer,issue_date,expiry_date,description,verification_url,profile_file_id,created_at,updated_at').eq('student_id', actor!.id).order('updated_at', { ascending: false });
      if (error) throw error;
      const fileIds = (data ?? []).map((row) => row.profile_file_id).filter((id): id is string => Boolean(id));
      const files = fileIds.length ? await service().from('profile_files').select('id,object_key,content_type,original_name,size_bytes,active').in('id', fileIds).eq('active', true) : { data: [], error: null };
      if (files.error) throw files.error;
      const byId = new Map((files.data ?? []).map((file) => [String(file.id), file]));
      const evidence = [];
      for (const row of data ?? []) {
        const file = row.profile_file_id ? byId.get(String(row.profile_file_id)) : undefined;
        let downloadUrl: string | null = null;
        if (file) {
          try { await headObject(r2Config(), String(file.object_key)); downloadUrl = await signedDownloadUrl(r2Config(), String(file.object_key), String(file.content_type)); } catch (cause) { if (!isMissingR2ObjectError(cause)) console.error(JSON.stringify({ event: 'cv_evidence_url_failed', evidenceId: row.id, requestId: ctx.requestId })); }
        }
        evidence.push({ ...camel(row), downloadUrl, fileName: file?.original_name ?? null, contentType: file?.content_type ?? null });
      }
      return { evidence };
    }
    case 'deleteMyCvEvidence': {
      active('student'); const evidenceId = uuid(payload.id, 'Evidence ID');
      const current = await service().from('student_cv_evidence').select('id,profile_file_id').eq('id', evidenceId).eq('student_id', actor!.id).maybeSingle();
      if (current.error) throw current.error; if (!current.data) fail(404, 'NOT_FOUND', 'Evidence is not available.');
      if (current.data.profile_file_id) { const file = await service().from('profile_files').select('object_key').eq('id', current.data.profile_file_id).maybeSingle(); if (file.error) throw file.error; await service().from('profile_files').update({ active: false }).eq('id', current.data.profile_file_id); if (file.data?.object_key) await deleteObject(r2Config(), String(file.data.object_key)); }
      const removed = await service().from('student_cv_evidence').delete().eq('id', evidenceId).eq('student_id', actor!.id); if (removed.error) throw removed.error; return { deleted: true };
    }
    case 'createProfileUpload': {
      active();
      const kind = profileFileKind(payload.kind);
      if (kind === 'cv' || kind === 'cvEvidence') activeRole(actor!, 'student');
      else if (kind === 'profilePicture') activeRole(actor!, ...PROFILE_PICTURE_ROLES);
      else activeRole(actor!, 'hostSupervisor', 'universityCoordinator');
      const file = fileValidation(kind, payload.fileName, payload.contentType, payload.size);
      const key = objectKey('profiles', actor!.id, crypto.randomUUID(), file.extension);
      const uploadUrl = await signedUploadUrl(r2Config(), key, file.contentType);
      return { uploadUrl, path: key, contentType: file.contentType, size: file.size, expiresIn: 300 };
    }
    case 'completeProfileUpload': {
      active();
      const kind = profileFileKind(payload.kind);
      if (kind === 'cv' || kind === 'cvEvidence') activeRole(actor!, 'student');
      else if (kind === 'profilePicture') activeRole(actor!, ...PROFILE_PICTURE_ROLES);
      else activeRole(actor!, 'hostSupervisor', 'universityCoordinator');
      const file = fileValidation(kind, payload.fileName, payload.contentType, payload.size);
      const key = assertR2Key(payload.path, `profiles/${actor!.id}`, file.extension);
      const config = r2Config();
      await verifyUploadedObject(config, key, file, kind === 'profilePicture');
      const profileId = actor!.id;
      if (kind === 'cvEvidence' && payload.evidenceId) { const evidenceId = uuid(payload.evidenceId, 'Evidence ID'); const owned = await service().from('student_cv_evidence').select('id').eq('id', evidenceId).eq('student_id', actor!.id).maybeSingle(); if (owned.error) throw owned.error; if (!owned.data) fail(403, 'FORBIDDEN', 'This evidence record is not owned by your account.'); }
      if (kind === 'profilePicture') {
        const rpc = await service().rpc('replace_profile_picture_metadata', { p_profile_id: profileId, p_object_key: key, p_original_name: file.fileName, p_content_type: file.contentType, p_size_bytes: file.size });
        if (rpc.error) throw rpc.error;
        const replacement = (rpc.data as Array<{ file_id: string; replaced_object_keys: string[] }> | null)?.[0];
        if (!replacement?.file_id) throw new Error('Profile picture metadata was not created.');
        let cleanupPending = false;
        for (const oldKey of replacement.replaced_object_keys ?? []) { try { await deleteObject(config, oldKey); } catch (cause) { cleanupPending = true; console.error(JSON.stringify({ event: 'profile_picture_cleanup_failed', requestId: ctx.requestId, errorType: safeErrorType(cause) })); } }
        await audit(ctx, 'profile_file_uploaded', 'profile_file', replacement.file_id, null, { kind, size: file.size, cleanupPending });
        return { id: replacement.file_id, kind, fileName: file.fileName, cleanupPending };
      }
      let previousEvidenceFileId: string | null = null;
      if (kind === 'cvEvidence' && payload.evidenceId) {
        const prior = await service().from('student_cv_evidence').select('profile_file_id').eq('id', payload.evidenceId).eq('student_id', actor!.id).maybeSingle();
        if (prior.error) throw prior.error;
        previousEvidenceFileId = prior.data?.profile_file_id ? String(prior.data.profile_file_id) : null;
      } else {
        const { error: deactivateError } = await service().from('profile_files').update({ active: false }).eq('profile_id', profileId).eq('kind', kind).eq('active', true);
        if (deactivateError) throw deactivateError;
      }
      const { data, error } = await service().from('profile_files').insert({ profile_id: profileId, kind, object_key: key, original_name: file.fileName, content_type: file.contentType, size_bytes: file.size, active: true }).select('id').single();
      if (error) throw error;
      await audit(ctx, 'profile_file_uploaded', 'profile_file', String(data.id), null, { kind, size: file.size });
      if (kind === 'cvEvidence' && payload.evidenceId) { const linked = await service().from('student_cv_evidence').update({ profile_file_id: data.id }).eq('id', payload.evidenceId).eq('student_id', actor!.id); if (linked.error) throw linked.error; }
      if (previousEvidenceFileId) { const replaced = await service().from('profile_files').update({ active: false }).eq('id', previousEvidenceFileId).eq('profile_id', profileId); if (replaced.error) throw replaced.error; }
      const downloadUrl = kind === 'cvEvidence' ? await signedDownloadUrl(config, key, file.contentType) : undefined;
      return { id: data.id, kind, fileName: file.fileName, contentType: file.contentType, downloadUrl, expiresIn: kind === 'cvEvidence' ? 300 : undefined };
    }
    case 'removeProfilePicture': {
      active(...PROFILE_PICTURE_ROLES);
      const rpc = await service().rpc('remove_profile_picture_metadata', { p_profile_id: actor!.id });
      if (rpc.error) throw rpc.error;
      const objectKeys = (rpc.data as Array<{ object_keys: string[] }> | null)?.[0]?.object_keys ?? [];
      let cleanupPending = false;
      for (const oldKey of objectKeys) { try { await deleteObject(r2Config(), oldKey); } catch (cause) { cleanupPending = true; console.error(JSON.stringify({ event: 'profile_picture_cleanup_failed', requestId: ctx.requestId, errorType: safeErrorType(cause) })); } }
      await audit(ctx, 'profile_picture_removed', 'profile', actor!.id, null, { cleanupPending });
      return { removed: objectKeys.length > 0, cleanupPending };
    }
    case 'cleanupIncompleteCvEvidenceUpload': {
      active('student');
      const file = fileValidation('cvEvidence', payload.fileName, payload.contentType, payload.size);
      const key = assertR2Key(payload.path, `profiles/${actor!.id}`, file.extension);
      const existing = await service().from('profile_files').select('id').eq('profile_id', actor!.id).eq('kind', 'cvEvidence').eq('object_key', key).maybeSingle();
      if (existing.error) throw existing.error;
      if (existing.data) {
        const linked = await service().from('student_cv_evidence').select('id').eq('profile_file_id', existing.data.id).maybeSingle();
        if (linked.error) throw linked.error;
        if (linked.data) return { deleted: false, retained: true };
        const deactivated = await service().from('profile_files').update({ active: false }).eq('id', existing.data.id).eq('profile_id', actor!.id);
        if (deactivated.error) throw deactivated.error;
      }
      try { await deleteObject(r2Config(), key); } catch (cause) { if (!isMissingR2ObjectError(cause)) throw cause; }
      await audit(ctx, 'cv_evidence_upload_cleanup', 'profile_file', actor!.id, null, { kind: 'cvEvidence' });
      return { deleted: true };
    }
    case 'createProfileDownload': {
      active();
      const uid = uuid(payload.uid ?? actor!.id, 'User ID');
      const kind = profileFileKind(payload.kind);
      await (kind === 'profilePicture' ? profilePictureFileTarget(ctx, uid) : kind === 'cvEvidence' ? cvEvidenceFileTarget(ctx, uid) : profileFileTarget(ctx, uid, kind));
      let fileQuery = service().from('profile_files').select('object_key,content_type,original_name,size_bytes').eq('profile_id', uid).eq('kind', kind).eq('active', true);
      if (kind === 'cvEvidence') {
        const evidenceId = uuid(payload.evidenceId, 'Evidence ID');
        const owned = await service().from('student_cv_evidence').select('profile_file_id').eq('id', evidenceId).eq('student_id', uid).maybeSingle();
        if (owned.error) throw owned.error;
        if (!owned.data?.profile_file_id) return fail(404, 'NOT_FOUND', 'The requested private document is not available.');
        fileQuery = fileQuery.eq('id', owned.data.profile_file_id);
      }
      const { data, error } = await fileQuery.maybeSingle();
      if (error) throw error;
      if (!data) return fail(404, 'NOT_FOUND', 'The requested private document is not available.');
      try {
        await headObject(r2Config(), String(data.object_key));
      } catch (cause) {
        if (isMissingR2ObjectError(cause)) return fail(404, 'FILE_UNAVAILABLE', 'The document record exists, but the stored file is unavailable. Ask the applicant to upload the document again.');
        console.error(JSON.stringify({ event: 'profile_file_head_failed', profileId: uid, kind, requestId: ctx.requestId }));
        return fail(503, 'FILE_STORAGE_UNAVAILABLE', 'The private document storage is temporarily unavailable. Try again shortly.');
      }
      const url = await signedDownloadUrl(r2Config(), String(data.object_key), String(data.content_type));
      return { url, fileName: data.original_name, contentType: data.content_type, size: data.size_bytes, expiresIn: 300 };
    }
    case 'createLogbookAttachmentUpload': {
      active('student');
      const placementId = uuid(payload.placementId, 'Placement ID');
      const entryId = payload.entryId ? uuid(payload.entryId, 'Entry ID') : null;
      const dailyRecordId = payload.dailyRecordId ? uuid(payload.dailyRecordId, 'Daily record ID') : null;
      if ((entryId ? 1 : 0) + (dailyRecordId ? 1 : 0) !== 1) fail(400, 'INVALID_INPUT', 'Provide exactly one logbook entry or daily record.');
      const target = entryId ? await getById(service(), 'logbook_entries', entryId, 'id,placement_id,student_id,status') : await getById(service(), 'logbook_daily_records', dailyRecordId!, 'id,placement_id,student_id,status');
      if (target.student_id !== actor!.id || target.placement_id !== placementId) fail(403, 'FORBIDDEN', 'This logbook record is outside your account.');
      if (!['draft', 'returned'].includes(String(target.status))) fail(409, 'INVALID_STATE', 'Attachments can be added only to draft or returned records.');
      const file = fileValidation('logbookAttachment', payload.fileName, payload.contentType, payload.size);
      const key = objectKey(entryId ? 'logbook' : 'logbook-daily', actor!.id, entryId ?? dailyRecordId!, file.extension);
      const uploadUrl = await signedUploadUrl(r2Config(), key, file.contentType);
      return { uploadUrl, path: key, contentType: file.contentType, size: file.size, expiresIn: 300, entryId, dailyRecordId };
    }
    case 'completeLogbookAttachmentUpload': {
      active('student');
      const placementId = uuid(payload.placementId, 'Placement ID');
      const entryId = payload.entryId ? uuid(payload.entryId, 'Entry ID') : null;
      const dailyRecordId = payload.dailyRecordId ? uuid(payload.dailyRecordId, 'Daily record ID') : null;
      if ((entryId ? 1 : 0) + (dailyRecordId ? 1 : 0) !== 1) fail(400, 'INVALID_INPUT', 'Provide exactly one logbook entry or daily record.');
      const target = entryId ? await getById(service(), 'logbook_entries', entryId, 'id,placement_id,student_id,status') : await getById(service(), 'logbook_daily_records', dailyRecordId!, 'id,placement_id,student_id,status');
      if (target.student_id !== actor!.id || target.placement_id !== placementId) fail(403, 'FORBIDDEN', 'This logbook record is outside your account.');
      if (!['draft', 'returned'].includes(String(target.status))) fail(409, 'INVALID_STATE', 'Attachments can be added only to draft or returned records.');
      const file = fileValidation('logbookAttachment', payload.fileName, payload.contentType, payload.size);
      const key = assertR2Key(payload.path, `${entryId ? 'logbook' : 'logbook-daily'}/${actor!.id}/${entryId ?? dailyRecordId}`, file.extension);
      const config = r2Config();
      await verifyUploadedObject(config, key, file);
      let deactivateQuery = service().from('logbook_attachments').update({ active: false }).eq('active', true);
      deactivateQuery = entryId ? deactivateQuery.eq('entry_id', entryId) : deactivateQuery.eq('daily_record_id', dailyRecordId!);
      const { error: deactivateError } = await deactivateQuery;
      if (deactivateError) throw deactivateError;
      const { data, error } = await service().from('logbook_attachments').insert({ entry_id: entryId, daily_record_id: dailyRecordId, object_key: key, original_name: file.fileName, content_type: file.contentType, size_bytes: file.size, active: true }).select('id').single();
      if (error) throw error;
      await audit(ctx, 'logbook_attachment_uploaded', 'logbook_attachment', String(data.id), null, { entryId, dailyRecordId, size: file.size });
      return { id: data.id, fileName: file.fileName };
    }
    case 'getLogbookAttachmentDownload': {
      active();
      const entryId = payload.entryId ? uuid(payload.entryId, 'Entry ID') : null;
      const dailyRecordId = payload.dailyRecordId ? uuid(payload.dailyRecordId, 'Daily record ID') : null;
      if ((entryId ? 1 : 0) + (dailyRecordId ? 1 : 0) !== 1) fail(400, 'INVALID_INPUT', 'Provide exactly one logbook entry or daily record.');
      const entry = entryId ? await getById(service(), 'logbook_entries', entryId, 'id,placement_id,student_id') : await getById(service(), 'logbook_daily_records', dailyRecordId!, 'id,placement_id,student_id');
      if (actor!.profile.role === 'student') {
        if (entry.student_id !== actor!.id) fail(403, 'FORBIDDEN', 'This attachment is outside your account.');
      } else if (actor!.profile.role === 'hostSupervisor') {
        const placement = await getById(service(), 'placements', String(entry.placement_id), 'id,student_id,supervisor_id,organization_id,status');
        if (placement.supervisor_id !== actor!.id) fail(403, 'FORBIDDEN', 'This attachment is outside your assigned placements.');
        await verifiedHostAccess(ctx, String(placement.student_id), String(placement.id));
      } else if (actor!.profile.role !== 'platformAdmin') fail(403, 'FORBIDDEN', 'This private attachment is not available to your account.');
      else admin(actor!);
      let attachmentQuery = service().from('logbook_attachments').select('object_key,content_type,original_name,size_bytes').eq('active', true);
      attachmentQuery = entryId ? attachmentQuery.eq('entry_id', entryId) : attachmentQuery.eq('daily_record_id', dailyRecordId!);
      const { data, error } = await attachmentQuery.maybeSingle();
      if (error) throw error;
      if (!data) return fail(404, 'NOT_FOUND', 'The requested private attachment is not available.');
      const url = await signedDownloadUrl(r2Config(), String(data.object_key), String(data.content_type));
      return { url, fileName: data.original_name, contentType: data.content_type, size: data.size_bytes, expiresIn: 300 };
    }
    default: fail(404, 'UNKNOWN_ACTION', 'This application operation is not supported.');
  }
}

function flattenSiteData(value: unknown): Dict {
  const allowed = ['announcement', 'checklist', 'chapters', 'chapterGuidance'];
  const sections = Array.isArray(value)
    ? Object.fromEntries(value.filter((item) => item && typeof item === 'object' && !Array.isArray(item)).map((item) => [String((item as Dict).key), (item as Dict).value]))
    : asDict(value);
  return Object.fromEntries(allowed.filter((key) => typeof sections[key] === 'string').map((key) => [key, sections[key]]));
}
function requestToken(ctx: Context): string | undefined { return (ctx as Context & { token?: string }).token; }

async function adminDashboard(ctx: Context): Promise<unknown> {
  if (!ctx.actor) return fail(401, 'UNAUTHENTICATED', 'Sign in to continue.'); admin(ctx.actor);
  const db = ctx.service();
  const groups: Record<string, string> = { users: 'profiles', organizations: 'organizations', institutions: 'institutions', internships: 'internship_listings', placementRequests: 'placement_requests', applications: 'applications', placements: 'placements', logbookEntries: 'logbook_entries', enquiries: 'enquiries' };
  const snapshots: Record<string, Dict[]> = {};
  const metrics: Dict = {};
  await Promise.all(Object.entries(groups).map(async ([key, table]) => {
    const { data, error, count } = await db.from(table).select('*', { count: 'exact' }).order('created_at', { ascending: false }).limit(key === 'users' ? 200 : 500);
    if (error) throw error;
    const rows = (data ?? []) as Dict[]; snapshots[key] = rows;
    const byStatus: Record<string, number> = {}; const byRole: Record<string, number> = {};
    for (const row of rows) { if (row.status) byStatus[String(row.status)] = (byStatus[String(row.status)] ?? 0) + 1; if (row.role) byRole[String(row.role)] = (byRole[String(row.role)] ?? 0) + 1; }
    metrics[key === 'internships' ? 'internships' : key] = { total: count ?? rows.length, byStatus, byRole, ...(key === 'internships' ? { availableSlots: rows.filter((row) => row.status === 'published').reduce((sum, row) => sum + Number(row.slots_available ?? 0), 0) } : {}) };
  }));
  const { data: aggregateMetrics, error: aggregateError } = await db.rpc('admin_dashboard_metrics', { p_actor: ctx.actor.id });
  if (aggregateError) throw aggregateError;
  for (const [key, value] of Object.entries(asDict(aggregateMetrics))) metrics[key] = { ...asDict(metrics[key]), ...asDict(value) };
  const tables = ['events', 'resources', 'faqs', 'templates', 'news', 'testimonials', 'audit_logs', 'student_skills'];
  const extra: Record<string, Dict[]> = {};
  await Promise.all(tables.map(async (table) => { const { data, error } = await db.from(table).select('*').order(table === 'audit_logs' ? 'created_at' : 'updated_at', { ascending: false }).limit(table === 'audit_logs' ? 100 : 500); if (error) throw error; extra[table] = (data ?? []) as Dict[]; }));
  const [{ data: currentSettings, error: settingsError }, { data: skillEndorsements, error: skillEndorsementError }] = await Promise.all([
    db.from('site_settings').select('id,data,status,updated_at').order('updated_at', { ascending: false }).limit(1).maybeSingle(),
    db.from('skill_endorsements').select('skill_id,placement_id,supervisor_id,note,created_at').order('created_at', { ascending: false }).limit(2000),
  ]);
  if (settingsError) throw settingsError; if (skillEndorsementError) throw skillEndorsementError;
  const siteSettings = currentSettings ? { ...asDict(currentSettings.data), status: currentSettings.status } : null;
  const endorsementsBySkill = new Map<string, Dict[]>();
  for (const endorsement of (skillEndorsements ?? []) as Dict[]) endorsementsBySkill.set(String(endorsement.skill_id), [...(endorsementsBySkill.get(String(endorsement.skill_id)) ?? []), endorsement]);
  const [orgs, institutions, userRows, listingRows, appRows, placementRows, logRows, skillRows, enquiryRows] = [snapshots.organizations ?? [], snapshots.institutions ?? [], snapshots.users ?? [], snapshots.internships ?? [], snapshots.applications ?? [], snapshots.placements ?? [], snapshots.logbookEntries ?? [], extra.student_skills ?? [], snapshots.enquiries ?? []];
  const organizationById = new Map(orgs.map((row) => [String(row.id), row]));
  const institutionById = new Map(institutions.map((row) => [String(row.id), row]));
  const enrichedProfiles = userRows.map((profile) => {
    const organization = profile.organization_id ? organizationById.get(String(profile.organization_id)) : undefined;
    const institution = profile.institution_id ? institutionById.get(String(profile.institution_id)) : undefined;
    return { ...asDict(camel(profile)), organizationName: organization?.name, organizationStatus: organization?.status, institutionName: institution?.name, institutionStatus: institution?.status };
  });
  const listingView = listingRows.map((row) => ({ ...asDict(camel(row)), host: orgs.find((org) => org.id === row.organization_id)?.name ?? '', slots: row.slots_available }));
  const applicationStudentIds = [...new Set(appRows.map((row) => String(row.student_id)).filter(Boolean))];
  const applicationStudents = applicationStudentIds.length ? await db.from('profiles').select('id,display_name').in('id', applicationStudentIds) : { data: [], error: null };
  if (applicationStudents.error) throw applicationStudents.error;
  const applicationStudentById = new Map((applicationStudents.data ?? []).map((row) => [String(row.id), row]));
  const appView = appRows.map((row) => {
    const student = applicationStudentById.get(String(row.student_id));
    const listing = listingRows.find((item) => item.id === row.internship_id);
    return { ...asDict(camel(row)), studentName: student?.display_name, studentUid: row.student_id, internshipTitle: listing?.title, internshipId: row.internship_id, createdAt: row.submitted_at };
  });
  const placementView = placementRows.map((row) => ({ ...asDict(camel(row)), studentUid: row.student_id, supervisorUid: row.supervisor_id, internshipTitle: listingRows.find((item) => item.id === row.internship_id)?.title }));
  const applicationsByStatus = asDict(asDict(metrics.applications).byStatus);
  const userMetric = asDict(metrics.users);
  const recordsByTable: Record<string, Dict[]> = { ...snapshots, organizations: orgs, institutions, internship_listings: listingRows };
  const accountsPage = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (accountsPage.error) throw accountsPage.error;
  const accountRows = (accountsPage.data.users ?? []).map((user) => {
    const p = userRows.find((row) => row.id === user.id) ?? {};
    return { uid: user.id, email: user.email ?? '', displayName: p.display_name ?? '', emailVerified: Boolean(user.email_confirmed_at), isAdmin: p.role === 'platformAdmin', protectedAdmin: p.protected_admin === true, profileRole: p.role ?? null, status: p.status ?? 'pending', createdAt: p.created_at ?? user.created_at };
  });
  return { data: { users: enrichedProfiles, internships: listingView, applications: appView, placements: placementView, logbookEntries: logRows.map((row) => ({ ...asDict(camel(row)), studentUid: row.student_id })), events: (extra.events ?? []).map(camel), resources: (extra.resources ?? []).map(camel), faqs: (extra.faqs ?? []).map(camel), news: (extra.news ?? []).map(camel), testimonials: (extra.testimonials ?? []).map(camel), templates: (extra.templates ?? []).map(camel), enquiries: enquiryRows.map(camel), auditLogs: (extra.audit_logs ?? []).map(camel), organizations: orgs.map(camel), institutions: institutions.map(camel), placementRequests: (snapshots.placementRequests ?? []).map((row) => ({ ...asDict(camel(row)), organizationName: orgs.find((org) => org.id === row.organization_id)?.name })), skills: skillRows.map((row) => ({ ...asDict(camel(row)), studentUid: row.student_id, skillId: row.id, endorsements: (endorsementsBySkill.get(String(row.id)) ?? []).slice(0, 20).map((endorsement) => ({ placementId: endorsement.placement_id, supervisorUid: endorsement.supervisor_id, note: endorsement.note, createdAt: endorsement.created_at })) })), siteSettings, metrics: { ...metrics, users: userMetric, applications: { ...asDict(metrics.applications), byStatus: applicationsByStatus }, placements: metrics.placements, logbookEntries: metrics.logbookEntries, enquiries: metrics.enquiries, organizations: metrics.organizations, institutions: metrics.institutions, placementRequests: metrics.placementRequests, internships: metrics.internships } }, accounts: accountRows, scanned: Object.fromEntries(Object.entries(recordsByTable).map(([key, value]) => [key, value.length])) };
}

async function adminQuery(payload: Dict, ctx: Context): Promise<unknown> {
  if (!ctx.actor) return fail(401, 'UNAUTHENTICATED', 'Sign in to continue.'); admin(ctx.actor);
  const collection = text(payload.collection, 'Collection', 60); const spec = ADMIN_COLLECTIONS[collection]; if (!spec) fail(400, 'INVALID_INPUT', 'This administrator collection is not supported.');
  const pageSize = Math.min(integer(payload.pageSize ?? 25, 'Page size', 1, 100), 100); const offset = offsetFrom(payload.cursor);
  const requestedSort = text(payload.sortBy ?? 'created_at', 'Sort field', 60, false) || 'created_at';
  const sortBy = spec.sort?.includes(requestedSort)
    ? requestedSort
    : requestedSort === 'name' ? (spec.sort?.find((field) => ['name', 'display_name'].includes(field)) ?? 'created_at')
      : requestedSort === 'title' ? (spec.sort?.includes('title') ? 'title' : 'created_at')
        : requestedSort === 'status' ? (spec.sort?.includes('status') ? 'status' : 'created_at')
          : fail(400, 'INVALID_INPUT', 'This sort field is not supported for the selected collection.');
  const sortDir = enumValue(payload.sortDir ?? 'desc', 'Sort direction', ['asc', 'desc']);
  const ascending = sortDir === 'asc';
  const applyFilters = (query: any) => {
    if (payload.status && spec.status) query = query.eq(spec.status, text(payload.status, 'Status', 40));
    if (payload.region && spec.region) query = query.eq(spec.region, enumValue(payload.region, 'Region', [...REGIONS]));
    if (payload.from) query = query.gte('created_at', parseDate(payload.from, 'From date', false)!);
    if (payload.to) query = query.lte('created_at', parseDate(payload.to, 'To date', false)!);
    if (payload.q && spec.search?.length) {
      const q = text(payload.q, 'Search', 120).replace(/[%_,()]/g, ' ').trim();
      if (q) query = query.or(spec.search.map((column) => `${column}.ilike.%${q}%`).join(','));
    }
    return query;
  };
  const query = applyFilters(ctx.service().from(spec.table).select('*').order(sortBy, { ascending }).order('id', { ascending }).range(offset, offset + pageSize - 1));
  const [{ data, error }, { count: total, error: totalError }, { count: filteredTotal, error: filteredError }] = await Promise.all([
    query,
    ctx.service().from(spec.table).select('id', { count: 'exact', head: true }),
    applyFilters(ctx.service().from(spec.table).select('id', { count: 'exact', head: true })),
  ]);
  if (error) throw error; if (totalError) throw totalError; if (filteredError) throw filteredError;
  const rows = (data ?? []) as Dict[];
  const converted = await Promise.all(rows.map(async (row) => {
    const result = asDict(camel(row));
    if (collection === 'supportConversations') result.hostUid = row.host_id;
    if (collection === 'hostPlacementChangeRequests') { result.listingId = row.listing_id; result.organizationId = row.organization_id; }
    if (collection === 'placementRequests') result.organizationName = (await ctx.service().from('organizations').select('name').eq('id', row.organization_id).maybeSingle()).data?.name;
    if (collection === 'internships') { result.host = (await ctx.service().from('organizations').select('name').eq('id', row.organization_id).maybeSingle()).data?.name ?? ''; result.slots = row.slots_total; }
    if (collection === 'users') { result.uid = row.id; }
    return result;
  }));
  return { records: converted, nextCursor: rows.length === pageSize ? String(offset + pageSize) : null, pageSize, total: total ?? 0, filteredTotal: filteredTotal ?? 0, scanned: converted.length, scanCapReached: false, sortBy, sortDir };
}

async function adminOperationalQuery(payload: Dict, ctx: Context): Promise<unknown> {
  if (!ctx.actor) return fail(401, 'UNAUTHENTICATED', 'Sign in to continue.');
  admin(ctx.actor);
  const specs: Record<string, { table: string; select: string; sort: string[]; status?: string; date?: string; search?: string[]; institutionPath?: string; fixedRole?: string; fixedStatus?: string }> = {
    supervisionConfigurations: { table: 'supervision_configurations', select: 'id,institution_id,programme_key,frequency_days,required_reports,approval_workflow,active,created_at,updated_at', sort: ['created_at', 'updated_at'], status: 'active', date: 'created_at', institutionPath: 'institution_id' },
    universityCoordinators: { table: 'profiles', select: 'id,display_name,email,institution_id,role,status,created_at', sort: ['display_name', 'created_at'], status: 'status', date: 'created_at', search: ['display_name', 'email'], institutionPath: 'institution_id', fixedRole: 'universityCoordinator' },
    coordinatorVisits: { table: 'coordinator_visits', select: 'id,placement_id,institution_id,coordinator_id,visit_at,purpose,status,meeting_method,follow_up_date,created_at', sort: ['visit_at', 'created_at'], status: 'status', date: 'visit_at', search: ['purpose'], institutionPath: 'institution_id' },
    competencyFrameworks: { table: 'competency_frameworks', select: 'id,institution_id,programme_key,name,description,active,created_at,updated_at', sort: ['created_at', 'name'], status: 'active', date: 'created_at', search: ['name'], institutionPath: 'institution_id' },
    competencies: { table: 'competencies', select: 'id,framework_id,code,name,expected_proficiency,sort_order,active,competency_frameworks!inner(institution_id,name)', sort: ['sort_order', 'name'], status: 'active', search: ['code', 'name'], institutionPath: 'competency_frameworks.institution_id' },
    placementCompetencies: { table: 'placement_competencies', select: 'id,placement_id,competency_id,target_level,status,placements!inner(institution_id)', sort: ['status'], status: 'status', institutionPath: 'placements.institution_id' },
    competencyAssessments: { table: 'competency_assessments', select: 'id,placement_competency_id,assessor_id,assessor_role,rating,status,submitted_at,finalised_at,created_at,placement_competencies!inner(placement_id,placements!inner(institution_id))', sort: ['created_at', 'status'], status: 'status', date: 'created_at', institutionPath: 'placement_competencies.placements.institution_id' },
    assessmentRubrics: { table: 'assessment_rubrics', select: 'id,institution_id,programme_key,name,assessment_period,recommendation_options,version,active,created_at,updated_at', sort: ['created_at', 'name'], status: 'active', date: 'created_at', search: ['name'], institutionPath: 'institution_id' },
    assessmentCriteria: { table: 'assessment_criteria', select: 'id,rubric_id,name,description,weight,max_score,sort_order,assessment_rubrics!inner(institution_id,name)', sort: ['sort_order', 'name'], search: ['name'], institutionPath: 'assessment_rubrics.institution_id' },
    placementAssessments: { table: 'placement_assessments', select: 'id,placement_id,rubric_id,assessor_id,assessor_role,assessment_period,status,overall_score,final_recommendation,submitted_at,finalised_at,created_at,placements!inner(institution_id)', sort: ['created_at', 'status'], status: 'status', date: 'created_at', institutionPath: 'placements.institution_id' },
    placementAssessmentScores: { table: 'placement_assessment_scores', select: 'id,assessment_id,criterion_id,score,placement_assessments!inner(placement_id,assessment_period,status,placements!inner(institution_id)),assessment_criteria!inner(name,weight,max_score)', sort: ['score'], institutionPath: 'placement_assessments.placements.institution_id' },
    notificationDeliveries: { table: 'notification_deliveries', select: 'id,notification_id,recipient_id,channel,status,attempt_count,queued_at,delivered_at,updated_at', sort: ['queued_at', 'status'], status: 'status', date: 'queued_at' },
    integrationEndpoints: { table: 'integration_endpoints', select: 'id,institution_id,name,event_types,status,last_delivery_at,created_by,created_at,updated_at', sort: ['created_at', 'status'], status: 'status', date: 'created_at', search: ['name'], institutionPath: 'institution_id' },
    integrationDeliveries: { table: 'integration_deliveries', select: 'id,endpoint_id,event_type,event_id,status,attempt_count,response_status,next_attempt_at,created_at,updated_at,integration_endpoints!inner(institution_id,name,status)', sort: ['created_at', 'status'], status: 'status', date: 'created_at', search: ['event_type'], institutionPath: 'integration_endpoints.institution_id' },
    dataExchangeJobs: { table: 'data_exchange_jobs', select: 'id,institution_id,requested_by,direction,entity_type,status,row_count,success_count,error_count,started_at,completed_at,created_at,updated_at', sort: ['created_at', 'status'], status: 'status', date: 'created_at', institutionPath: 'institution_id' },
    rateLimitEvents: { table: 'api_rate_limit_events', select: 'id,action,window_started_at,request_count,last_request_at', sort: ['window_started_at', 'request_count'], date: 'window_started_at', search: ['action'] },
    supportConversations: { table: 'support_conversations', select: 'id,host_id,subject,status,priority,assignee_id,escalated,escalated_at,resolved_by,resolved_at,closed_by,closed_at,created_at,updated_at', sort: ['updated_at', 'created_at', 'priority', 'status'], status: 'status', date: 'created_at', search: ['subject'] },
    supportAdmins: { table: 'profiles', select: 'id,display_name,email,status', sort: ['display_name', 'email'], fixedRole: 'platformAdmin', fixedStatus: 'active' },
  };
  const collection = text(payload.collection, 'Collection', 60);
  const spec = specs[collection];
  if (!spec) fail(400, 'INVALID_INPUT', 'This operational collection is not supported.');
  const pageSize = Math.min(integer(payload.pageSize ?? 25, 'Page size', 1, 100), 100);
  const offset = offsetFrom(payload.cursor);
  const requestedSort = text(payload.sortBy ?? spec.sort[0], 'Sort field', 60, false) || spec.sort[0];
  if (!spec.sort.includes(requestedSort)) fail(400, 'INVALID_INPUT', 'This sort field is not supported for the selected operational collection.');
  const sortDir = enumValue(payload.sortDir ?? 'desc', 'Sort direction', ['asc', 'desc']);
  const institutionId = payload.institutionId ? uuid(payload.institutionId, 'Institution ID') : '';
  if (institutionId && !spec.institutionPath) fail(400, 'INVALID_INPUT', 'Institution filtering is not available for this collection.');
  const overdueOnly = payload.overdueOnly === true || payload.overdueOnly === 'true';
  if (overdueOnly && collection !== 'coordinatorVisits') fail(400, 'INVALID_INPUT', 'Overdue filtering is available only for coordinator visits.');
  const from = payload.from ? parseDate(payload.from, 'From date', false)! : '';
  const to = payload.to ? parseDate(payload.to, 'To date', false)! : '';
  if (from && to && Date.parse(from) > Date.parse(to)) fail(400, 'INVALID_INPUT', 'The start date must not be after the end date.');
  const q = payload.q ? text(payload.q, 'Search', 120).replace(/[%_,()]/g, ' ').trim() : '';
  if (q && !spec.search?.length) fail(400, 'INVALID_INPUT', 'Search is not available for this collection.');
  const makeQuery = (count: boolean, start: number, end: number) => {
    let query: any = ctx.service().from(spec.table).select(spec.select, count ? { count: 'exact' } : {}).order(requestedSort, { ascending: sortDir === 'asc' }).order('id', { ascending: sortDir === 'asc' });
    if (spec.fixedRole) query = query.eq('role', spec.fixedRole);
    if (spec.fixedStatus) query = query.eq('status', spec.fixedStatus);
    if (payload.status && spec.status) query = query.eq(spec.status, spec.status === 'active' ? payload.status === 'true' : text(payload.status, 'Status', 40));
    if (payload.priority) {
      if (collection !== 'supportConversations') fail(400, 'INVALID_INPUT', 'Priority filtering is not available for this collection.');
      query = query.eq('priority', enumValue(payload.priority, 'Priority', ['low', 'normal', 'high', 'urgent']));
    }
    if (overdueOnly) query = query.eq('status', 'planned').lt('visit_at', new Date().toISOString());
    if (institutionId && spec.institutionPath) query = query.eq(spec.institutionPath, institutionId);
    if (from && spec.date) query = query.gte(spec.date, from);
    if (to && spec.date) query = query.lte(spec.date, to);
    if (q && spec.search?.length) query = query.or(spec.search.map((column) => `${column}.ilike.%${q}%`).join(','));
    return query.range(start, end);
  };
  const [{ data, error, count }, { count: total, error: totalError }] = await Promise.all([
    makeQuery(true, offset, offset + pageSize - 1),
    (() => { let query: any = ctx.service().from(spec.table).select('id', { count: 'exact', head: true }); if (spec.fixedRole) query = query.eq('role', spec.fixedRole); if (spec.fixedStatus) query = query.eq('status', spec.fixedStatus); return query; })().then((result: { count: number | null; error: unknown }) => ({ count: result.count, error: result.error })),
  ]);
  if (error) throw error;
  if (totalError) throw totalError;
  const rows = (data ?? []) as Dict[];
  const records = rows.map((row) => asDict(camel(row)));
  if (spec.fixedRole) for (const row of records) row.uid = row.id;

  const getPlacementId = (row: Dict): string => {
    const nestedCompetency = asDict(row.placementCompetencies);
    const nestedAssessment = asDict(row.placementAssessments);
    return String(row.placementId ?? nestedCompetency.placementId ?? nestedAssessment.placementId ?? '');
  };
  const placementIds = [...new Set(records.map(getPlacementId).filter(Boolean))];
  if (collection === 'notificationDeliveries') {
    const notificationIds = [...new Set(records.map((row) => String(row.notificationId ?? '')).filter(Boolean))];
    const notifications = notificationIds.length ? await ctx.service().from('notifications').select('id,type,title,created_at').in('id', notificationIds) : { data: [], error: null };
    if (notifications.error) throw notifications.error;
    const notificationMap = new Map(((notifications.data ?? []) as Dict[]).map((row) => [String(row.id), { type: row.type, title: row.title, createdAt: row.created_at }]));
    for (const row of records) row.notificationContext = notificationMap.get(String(row.notificationId ?? '')) ?? null;
  }
  if (placementIds.length) {
    const { data: placementRows, error: placementError } = await ctx.service().from('placements').select('id,student_id,institution_id,organization_id,internship_id,supervisor_id,status,start_date,end_date').in('id', placementIds);
    if (placementError) throw placementError;
    const placements = (placementRows ?? []) as Dict[];
    const studentIds = [...new Set(placements.map((row) => String(row.student_id)))];
    const institutionIds = [...new Set(placements.map((row) => String(row.institution_id)).filter(Boolean))];
    const organizationIds = [...new Set(placements.map((row) => String(row.organization_id)).filter(Boolean))];
    const listingIds = [...new Set(placements.map((row) => String(row.internship_id)).filter(Boolean))];
    const supervisorIds = [...new Set(placements.map((row) => String(row.supervisor_id)).filter(Boolean))];
    const [students, institutions, organizations, listings, supervisors] = await Promise.all([
      studentIds.length ? ctx.service().from('profiles').select('id,display_name').in('id', studentIds) : Promise.resolve({ data: [], error: null }),
      institutionIds.length ? ctx.service().from('institutions').select('id,name').in('id', institutionIds) : Promise.resolve({ data: [], error: null }),
      organizationIds.length ? ctx.service().from('organizations').select('id,name').in('id', organizationIds) : Promise.resolve({ data: [], error: null }),
      listingIds.length ? ctx.service().from('internship_listings').select('id,title').in('id', listingIds) : Promise.resolve({ data: [], error: null }),
      supervisorIds.length ? ctx.service().from('profiles').select('id,display_name,email').in('id', supervisorIds) : Promise.resolve({ data: [], error: null }),
    ]);
    for (const result of [students, institutions, organizations, listings, supervisors]) if (result.error) throw result.error;
    const mapRows = (items: unknown[]) => new Map((items as Dict[]).map((item) => [String(item.id), item]));
    const studentMap = mapRows(students.data ?? []); const institutionMap = mapRows(institutions.data ?? []); const organizationMap = mapRows(organizations.data ?? []); const listingMap = mapRows(listings.data ?? []);
    const supervisorMap = mapRows(supervisors.data ?? []);
    const contextByPlacement = new Map(placements.map((row) => {
      const student = studentMap.get(String(row.student_id)); const institution = institutionMap.get(String(row.institution_id)); const organization = organizationMap.get(String(row.organization_id)); const listing = listingMap.get(String(row.internship_id)); const supervisor = supervisorMap.get(String(row.supervisor_id));
      return [String(row.id), { id: row.id, status: row.status, startDate: row.start_date, endDate: row.end_date, studentName: student?.display_name ?? 'Student', institutionName: institution?.name ?? 'Institution', organizationName: organization?.name ?? 'Host', internshipTitle: listing?.title ?? 'Placement', supervisorName: supervisor?.display_name ?? '', supervisorEmail: supervisor?.email ?? '' }];
    }));
    for (const row of records) row.placementContext = contextByPlacement.get(getPlacementId(row)) ?? null;
  }
  const profileIds = [...new Set(records.flatMap((row) => [row.recipientId, row.assessorId, row.coordinatorId, row.requestedBy, row.createdBy, row.hostId, row.assigneeId].filter((id): id is string => typeof id === 'string' && id.length > 0)))];
  if (profileIds.length) {
    const { data: profiles, error: profileError } = await ctx.service().from('profiles').select('id,display_name,email').in('id', profileIds);
    if (profileError) throw profileError;
    const profileMap = new Map(((profiles ?? []) as Dict[]).map((item) => [String(item.id), item]));
    for (const row of records) {
      for (const key of ['recipientId', 'assessorId', 'coordinatorId', 'requestedBy', 'createdBy', 'hostId', 'assigneeId']) {
        const profile = typeof row[key] === 'string' ? profileMap.get(String(row[key])) : undefined;
        if (profile) row[`${key}Context`] = { id: profile.id, displayName: profile.display_name ?? '', email: profile.email ?? '' };
      }
      if (collection === 'supportConversations') row.hostUid = row.hostId;
      if (collection === 'notificationDeliveries') row.failureDetailsWithheld = row.status === 'failed';
      if (collection === 'integrationDeliveries') row.failureDetailsWithheld = row.status === 'failed';
    }
  }
  return { records, nextCursor: rows.length === pageSize ? String(offset + pageSize) : null, pageSize, total: total ?? 0, filteredTotal: count ?? 0, scanned: records.length, sortBy: requestedSort, sortDir };
}

async function adminAuditQuery(payload: Dict, ctx: Context): Promise<unknown> {
  if (!ctx.actor) return fail(401, 'UNAUTHENTICATED', 'Sign in to continue.');
  admin(ctx.actor);
  if (payload.severity) fail(400, 'UNSUPPORTED_FILTER', 'Severity filtering is not available because audit records do not define a severity field.');
  const actorId = payload.actorId ? uuid(payload.actorId, 'Actor ID') : '';
  const institutionId = payload.institutionId ? uuid(payload.institutionId, 'Institution ID') : '';
  const entityId = payload.entityId ? uuid(payload.entityId, 'Entity ID') : '';
  const action = payload.action ? text(payload.action, 'Action', 120) : '';
  const entityType = payload.entityType ? text(payload.entityType, 'Entity type', 120) : '';
  const q = payload.q ? text(payload.q, 'Search', 120).replace(/[%_,()]/g, ' ').trim() : '';
  const from = payload.from ? parseDate(payload.from, 'From date', false)! : '';
  const to = payload.to ? parseDate(payload.to, 'To date', false)! : '';
  const exportHighWaterMark = payload.exportHighWaterMark ? parseDate(payload.exportHighWaterMark, 'Export high-water mark', false)! : '';
  if (from && to && Date.parse(from) > Date.parse(to)) fail(400, 'INVALID_INPUT', 'The start date must not be after the end date.');
  const apply = (query: any) => {
    if (actorId) query = query.eq('actor_id', actorId);
    if (institutionId) query = query.eq('institution_id', institutionId);
    if (entityId) query = query.eq('target_id', entityId);
    if (action) query = query.eq('action', action);
    if (entityType) query = query.eq('target_type', entityType);
    if (from) query = query.gte('created_at', from);
    if (to) query = query.lte('created_at', to);
    if (exportHighWaterMark) query = query.lte('created_at', exportHighWaterMark);
    if (q) query = query.or(`action.ilike.%${q}%,target_type.ilike.%${q}%`);
    return query;
  };
  const db = ctx.service();
  const [{ count: total, error: totalError }, { count: filteredTotal, error: countError }] = await Promise.all([
    db.from('audit_logs').select('id', { count: 'exact', head: true }),
    apply(db.from('audit_logs').select('id', { count: 'exact', head: true })),
  ]);
  if (totalError) throw totalError;
  if (countError) throw countError;
  const pageSize = Math.min(integer(payload.pageSize ?? 25, 'Page size', 1, 100), 100);
  const offset = offsetFrom(payload.cursor);
  const columns = 'id,actor_id,action,target_type,target_id,institution_id,created_at';
  let sourceRows: Dict[] = [];
  const result = await apply(db.from('audit_logs').select(columns).order('created_at', { ascending: false }).order('id', { ascending: false }).range(offset, offset + pageSize - 1));
  if (result.error) throw result.error;
  sourceRows = (result.data ?? []) as Dict[];
  const actorIds = [...new Set(sourceRows.map((row) => String(row.actor_id ?? '')).filter(Boolean))];
  const actorResult = actorIds.length ? await db.from('profiles').select('id,display_name,email').in('id', actorIds) : { data: [], error: null };
  if (actorResult.error) throw actorResult.error;
  const actorMap = new Map(((actorResult.data ?? []) as Dict[]).map((row) => [String(row.id), row]));
  const records = sourceRows.map((row) => {
    const actorRow = actorMap.get(String(row.actor_id ?? ''));
    return { id: row.id, actorId: row.actor_id, actorName: actorRow?.display_name ?? actorRow?.email ?? (row.actor_id ? 'Former account' : 'System'), action: row.action, entityType: row.target_type, entityId: row.target_id, institutionId: row.institution_id, createdAt: row.created_at };
  });
  return { records, nextCursor: sourceRows.length === pageSize ? String(offset + pageSize) : null, pageSize, total: total ?? 0, filteredTotal: filteredTotal ?? 0, scanned: records.length, exportPageLimit: 100, exportHighWaterMark: exportHighWaterMark || null, truncated: false, supportsSeverity: false };
}

async function adminLogbookOversight(payload: Dict, ctx: Context): Promise<unknown> {
  if (!ctx.actor) return fail(401, 'UNAUTHENTICATED', 'Sign in to continue.'); admin(ctx.actor);
  const db = ctx.service();
  const pageSize = Math.min(integer(payload.pageSize ?? 20, 'Page size', 1, 50), 50);
  const offset = offsetFrom(payload.cursor);
  const status = payload.status ? enumValue(payload.status, 'Placement status', ['active', 'completed', 'cancelled', 'archived']) : '';
  const attention = enumValue(payload.attention ?? 'all', 'Attention filter', ['all', 'pending', 'overdue', 'missing']);
  const institutionId = payload.institutionId ? uuid(payload.institutionId, 'Institution ID') : '';
  const organizationId = payload.organizationId ? uuid(payload.organizationId, 'Organisation ID') : '';
  const studentId = payload.studentId ? uuid(payload.studentId, 'Student ID') : '';
  const from = payload.from ? parseDate(payload.from, 'From date', false)! : '';
  const to = payload.to ? parseDate(payload.to, 'To date', false)! : '';
  if (from && to && Date.parse(from) > Date.parse(to)) fail(400, 'INVALID_INPUT', 'The start date must not be after the end date.');
  const requestedSort = text(payload.sortBy ?? 'start_date', 'Sort field', 40, false) || 'start_date';
  const sortBy = ['start_date', 'created_at', 'status'].includes(requestedSort) ? requestedSort : fail(400, 'INVALID_INPUT', 'This oversight sort field is not supported.');
  const sortDir = enumValue(payload.sortDir ?? 'desc', 'Sort direction', ['asc', 'desc']);
  const ascending = sortDir === 'asc';
  const q = payload.q ? text(payload.q, 'Search', 120).replace(/[%_,()]/g, ' ').trim() : '';

  let placementQuery = db.from('placements').select('id,student_id,organization_id,institution_id,supervisor_id,internship_id,status,start_date,end_date,created_at,assigned_at', { count: 'exact' });
  if (status) placementQuery = placementQuery.eq('status', status);
  if (institutionId) placementQuery = placementQuery.eq('institution_id', institutionId);
  if (organizationId) placementQuery = placementQuery.eq('organization_id', organizationId);
  if (studentId) placementQuery = placementQuery.eq('student_id', studentId);
  if (from) placementQuery = placementQuery.gte('start_date', from.slice(0, 10));
  if (to) placementQuery = placementQuery.lte('start_date', to.slice(0, 10));
  if (/^[0-9a-f-]{36}$/i.test(q)) placementQuery = placementQuery.eq('id', q);
  const scanStart = offset;
  const allPlacementResult = await placementQuery.order(sortBy, { ascending, nullsFirst: false }).order('id', { ascending }).range(scanStart, scanStart + 10000);
  if (allPlacementResult.error) throw allPlacementResult.error;
  const rawPlacements = (allPlacementResult.data ?? []) as Dict[];
  const allPlacements = rawPlacements.slice(0, 10000);
  const placementIds = allPlacements.map((row) => String(row.id));
  const capReached = rawPlacements.length > 10000;
  const [{ data: daily, error: dailyError }, { data: attendance, error: attendanceError }, { data: weekly, error: weeklyError }] = await Promise.all([
    placementIds.length ? db.from('logbook_daily_records').select('id,placement_id,student_id,activity_date,category,title,hours_spent,status,submitted_at,reviewed_at,review_note').in('placement_id', placementIds).order('activity_date', { ascending: false }).limit(20000) : Promise.resolve({ data: [], error: null }),
    placementIds.length ? db.from('logbook_attendance').select('id,placement_id,student_id,attendance_date,status,hours_worked,check_in,check_out,verified_by,verified_at,absence_reason').in('placement_id', placementIds).order('attendance_date', { ascending: false }).limit(20000) : Promise.resolve({ data: [], error: null }),
    placementIds.length ? db.from('logbook_weekly_reports').select('id,placement_id,student_id,week_start,week_end,total_hours,status,submitted_at,reviewed_at,review_note').in('placement_id', placementIds).order('week_start', { ascending: false }).limit(20000) : Promise.resolve({ data: [], error: null }),
  ]);
  if (dailyError) throw dailyError; if (attendanceError) throw attendanceError; if (weeklyError) throw weeklyError;
  const dailyRows = (daily ?? []) as Dict[]; const attendanceRows = (attendance ?? []) as Dict[]; const weeklyRows = (weekly ?? []) as Dict[];
  const idsFor = (rows: Dict[]) => [...new Set(rows.map((row) => String(row.student_id)).filter(Boolean))];
  const studentIds = [...new Set([...allPlacements.map((row) => String(row.student_id)), ...idsFor(dailyRows), ...idsFor(attendanceRows), ...idsFor(weeklyRows)])];
  const organizationIds = [...new Set(allPlacements.map((row) => String(row.organization_id)).filter(Boolean))];
  const institutionIds = [...new Set(allPlacements.map((row) => String(row.institution_id)).filter(Boolean))];
  const supervisorIds = [...new Set(allPlacements.map((row) => String(row.supervisor_id)).filter(Boolean))];
  const listingIds = [...new Set(allPlacements.map((row) => String(row.internship_id)).filter(Boolean))];
  const [{ data: students, error: studentsError }, { data: organizations, error: organizationsError }, { data: institutions, error: institutionsError }, { data: supervisors, error: supervisorsError }, { data: listings, error: listingsError }] = await Promise.all([
    studentIds.length ? db.from('profiles').select('id,display_name,email,course,role').in('id', studentIds) : Promise.resolve({ data: [], error: null }),
    organizationIds.length ? db.from('organizations').select('id,name,status').in('id', organizationIds) : Promise.resolve({ data: [], error: null }),
    institutionIds.length ? db.from('institutions').select('id,name,status').in('id', institutionIds) : Promise.resolve({ data: [], error: null }),
    supervisorIds.length ? db.from('profiles').select('id,display_name,email,role').in('id', supervisorIds) : Promise.resolve({ data: [], error: null }),
    listingIds.length ? db.from('internship_listings').select('id,title,role').in('id', listingIds) : Promise.resolve({ data: [], error: null }),
  ]);
  if (studentsError) throw studentsError; if (organizationsError) throw organizationsError; if (institutionsError) throw institutionsError; if (supervisorsError) throw supervisorsError; if (listingsError) throw listingsError;
  const byId = (rows: unknown[]) => new Map((rows as Dict[]).map((row) => [String(row.id), row]));
  const studentById = byId(students ?? []); const organizationById = byId(organizations ?? []); const institutionById = byId(institutions ?? []); const supervisorById = byId(supervisors ?? []); const listingById = byId(listings ?? []);
  const dailyByPlacement = new Map<string, Dict[]>(); const attendanceByPlacement = new Map<string, Dict[]>(); const weeklyByPlacement = new Map<string, Dict[]>();
  const bucket = (map: Map<string, Dict[]>, row: Dict) => map.set(String(row.placement_id), [...(map.get(String(row.placement_id)) ?? []), row]);
  for (const row of dailyRows) bucket(dailyByPlacement, row); for (const row of attendanceRows) bucket(attendanceByPlacement, row); for (const row of weeklyRows) bucket(weeklyByPlacement, row);
  const today = new Date(); const recentDate = new Date(today.getTime() - 6 * 86400000).toISOString().slice(0, 10);
  const weekStart = new Date(today); weekStart.setUTCDate(today.getUTCDate() - ((today.getUTCDay() + 6) % 7)); const weekStartIso = weekStart.toISOString().slice(0, 10);
  const summarize = (placement: Dict) => {
    const id = String(placement.id); const dailyFor = dailyByPlacement.get(id) ?? []; const attendanceFor = attendanceByPlacement.get(id) ?? []; const weeklyFor = weeklyByPlacement.get(id) ?? [];
    const active = placement.status === 'active'; const pending = dailyFor.some((row) => row.status === 'pending') || weeklyFor.some((row) => row.status === 'pending');
    const overdueDaily = active && !dailyFor.some((row) => String(row.activity_date) >= recentDate);
    const overdueWeekly = active && !weeklyFor.some((row) => String(row.week_start) >= weekStartIso);
    const attendanceGap = active && !attendanceFor.some((row) => String(row.attendance_date) >= recentDate);
    const missing = overdueDaily || overdueWeekly || attendanceGap;
    const attentionFlags = [...(pending ? ['pending_review'] : []), ...(overdueDaily ? ['daily_submission_overdue'] : []), ...(overdueWeekly ? ['weekly_report_overdue'] : []), ...(attendanceGap ? ['attendance_gap'] : [])];
    return { pending, missing, overdue: overdueDaily || overdueWeekly, attentionFlags, dailyFor, attendanceFor, weeklyFor };
  };
  const filtered = allPlacements.filter((placement) => {
    const student = studentById.get(String(placement.student_id)); const org = organizationById.get(String(placement.organization_id)); const institution = institutionById.get(String(placement.institution_id));
    const matchesSearch = !q || [placement.id, student?.display_name, student?.email, org?.name, institution?.name].some((value) => String(value ?? '').toLowerCase().includes(q.toLowerCase()));
    const summary = summarize(placement); const matchesAttention = attention === 'all' || (attention === 'pending' && summary.pending) || (attention === 'overdue' && summary.overdue) || (attention === 'missing' && summary.missing);
    return matchesSearch && matchesAttention;
  });
  const page = filtered.slice(0, pageSize);
  const records = page.map((placement) => {
    const summary = summarize(placement); const student = studentById.get(String(placement.student_id)); const supervisor = supervisorById.get(String(placement.supervisor_id));
    const details = { dailyRecords: summary.dailyFor.slice(0, 20), attendance: summary.attendanceFor.slice(0, 20), weeklyReports: summary.weeklyFor.slice(0, 20) };
    return { id: placement.id, placementId: placement.id, student: student ? camel(student) : null, supervisor: supervisor ? camel(supervisor) : null, institution: institutionById.get(String(placement.institution_id)) ? camel(institutionById.get(String(placement.institution_id))!) : null, organization: organizationById.get(String(placement.organization_id)) ? camel(organizationById.get(String(placement.organization_id))!) : null, internship: listingById.get(String(placement.internship_id)) ? camel(listingById.get(String(placement.internship_id))!) : null, placement: camel(placement), summary: { dailyRecords: summary.dailyFor.length, pendingDailyRecords: summary.dailyFor.filter((row) => row.status === 'pending').length, returnedDailyRecords: summary.dailyFor.filter((row) => row.status === 'returned').length, approvedDailyRecords: summary.dailyFor.filter((row) => row.status === 'approved').length, attendanceDays: summary.attendanceFor.length, attendanceHours: Math.round(summary.attendanceFor.reduce((sum, row) => sum + Number(row.hours_worked ?? 0), 0) * 100) / 100, unverifiedAttendance: summary.attendanceFor.filter((row) => !row.verified_at).length, weeklyReports: summary.weeklyFor.length, pendingWeeklyReports: summary.weeklyFor.filter((row) => row.status === 'pending').length, returnedWeeklyReports: summary.weeklyFor.filter((row) => row.status === 'returned').length, approvedWeeklyReports: summary.weeklyFor.filter((row) => row.status === 'approved').length, attentionFlags: summary.attentionFlags }, details };
  });
  const nextScanOffset = capReached ? scanStart + 10000 : null;
  return { records, nextCursor: nextScanOffset !== null ? String(nextScanOffset) : null, pageSize, total: allPlacementResult.count ?? allPlacements.length, filteredTotal: filtered.length, filteredTotalComplete: !capReached, scanned: allPlacements.length, scanCapReached: capReached, scanStart, scanEndExclusive: scanStart + allPlacements.length, filters: { status, attention, institutionId: institutionId || null, organizationId: organizationId || null, studentId: studentId || null, from: from || null, to: to || null, q: q || null }, generatedAt: new Date().toISOString() };
}

async function readLimitedBody(request: Request): Promise<string> {
  if (!request.body) return '';
  const reader = request.body.getReader(); const chunks: Uint8Array[] = []; let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) { await reader.cancel(); fail(413, 'REQUEST_TOO_LARGE', 'The request exceeds the allowed size.'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(total); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(bytes);
}

async function handle(request: Request): Promise<Response> {
  const requestId = request.headers.get('x-request-id')?.slice(0, 100) || crypto.randomUUID();
  const cors = allowedOrigins(request);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (request.method !== 'POST') { const response = failResponse(new ApiError(405, 'METHOD_NOT_ALLOWED', 'Use POST for application API requests.'), requestId); cors.forEach((value, key) => response.headers.set(key, value)); return response; }
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') ?? '')) { const response = failResponse(new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send a JSON request body.'), requestId); cors.forEach((value, key) => response.headers.set(key, value)); return response; }
  const origin = request.headers.get('origin');
  if (origin && !cors.has('access-control-allow-origin')) { const response = failResponse(new ApiError(403, 'ORIGIN_NOT_ALLOWED', 'This origin is not allowed.'), requestId); cors.forEach((value, key) => response.headers.set(key, value)); return response; }
  const contentLength = Number(request.headers.get('content-length') ?? 0);
  if (contentLength > MAX_BODY_BYTES) { const response = failResponse(new ApiError(413, 'REQUEST_TOO_LARGE', 'The request exceeds the allowed size.'), requestId); cors.forEach((value, key) => response.headers.set(key, value)); return response; }
  let bodyText = '';
  try { bodyText = await readLimitedBody(request); }
  catch (error) { const response = failResponse(error, requestId); cors.forEach((value, key) => response.headers.set(key, value)); return response; }
  let payload: Dict;
  try { payload = object(JSON.parse(bodyText)); }
  catch (error) { const response = failResponse(error instanceof ApiError ? error : new ApiError(400, 'INVALID_JSON', 'The request body must be valid JSON.'), requestId); cors.forEach((value, key) => response.headers.set(key, value)); return response; }
  let response: Response;
  try {
    const url = env('SUPABASE_URL'); const anonKey = env('SUPABASE_ANON_KEY');
    const authorization = request.headers.get('authorization');
    const token = authorization?.match(/^Bearer\s+([^\s]+)$/i)?.[1];
    const actor = await authenticatedActor(request, url, anonKey);
    let serviceClient: SupabaseClient | null = null;
    const context: Context & { token?: string } = {
      requestId, actor, token, webhookSignature: request.headers.get('x-brevo-signature'),
      service: () => {
        if (serviceClient) return serviceClient;
        const key = env('SUPABASE_SERVICE_ROLE_KEY');
        serviceClient = client(url, key);
        return serviceClient;
      },
    };
    const action = text(payload.action, 'Action', 80);
    enforceRateLimit(request, actor, action);
    const data = await runAction(action, payload, context);
    response = ok(data);
  } catch (error) { response = failResponse(error, requestId); }
  cors.forEach((value, key) => response.headers.set(key, value));
  response.headers.set('x-request-id', requestId);
  response.headers.set('cache-control', 'no-store');
  response.headers.set('x-content-type-options', 'nosniff');
  return response;
}

Deno.serve(handle);
