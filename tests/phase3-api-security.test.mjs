import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const api = await readFile(new URL('supabase/functions/app-api/index.ts', root), 'utf8');
const migration = await readFile(new URL('supabase/migrations/20261209130000_reconciled_phase3_api_security.sql', root), 'utf8');
const schema = await readFile(new URL('supabase/migrations/20261208230000_initial_application_schema.sql', root), 'utf8');
const browserApi = await readFile(new URL('src/lib/api.ts', root), 'utf8');
const r2 = await readFile(new URL('supabase/functions/app-api/r2.ts', root), 'utf8');
const adminPage = await readFile(new URL('src/pages/AdminPage.tsx', root), 'utf8');
const contains = (source, pattern, message) => assert.ok(pattern.test(source), message);

test('JWT identity and role come from verified Auth and the trusted profiles row', () => {
  contains(api, /auth\.getUser\(token\)/, 'security invariant failed');
  contains(api, /getProfile\(db, user\.id\)/, 'security invariant failed');
  contains(api, /activeRole\(actor, \.\.\.roles\)/, 'security invariant failed');
  assert.doesNotMatch(api, /payload\.(?:userId|uid|role|isAdmin)\s*\|\|/);
});

test('service-role use is isolated to server-side function code and privileged calls require actor checks', () => {
  contains(api, /env\('SUPABASE_SERVICE_ROLE_KEY'\)/, 'service-role secret must be read in the Edge Function');
  contains(migration, /admin_save_site_settings[\s\S]*?p_actor uuid[\s\S]*?role = 'platformAdmin' and status = 'active'/, 'security invariant failed');
  contains(migration, /admin_review_application[\s\S]*?role = 'platformAdmin' and status = 'active'/, 'security invariant failed');
  contains(migration, /grant execute on function public\.admin_review_application[\s\S]*?to service_role/, 'security invariant failed');
  assert.doesNotMatch(browserApi, /SERVICE_ROLE|service_role|SUPABASE_SERVICE_ROLE_KEY/);
});

test('ordinary admins cannot mint or mutate protected administrator identities', () => {
  contains(migration, /profiles_protected_admin_role_check[\s\S]*?not protected_admin or role = 'platformAdmin'/, 'protected-admin constraint must be one-way');
  contains(migration, /create or replace function public\.is_main_admin\(\)/, 'Main Admin helper is required');
  contains(migration, /Only a Main Administrator may manage administrator identities/, 'ordinary admins must not manage admin identities');
  contains(api, /case 'setAdminAccess':[\s\S]*?mainAdmin\(actor\)/, 'administrator grants must require Main Admin');
});

test('hosts cannot publish listings or apply change requests without administrative approval', () => {
  contains(api, /case 'submitPlacementRequest':[\s\S]*?active\('hostSupervisor'\)/, 'security invariant failed');
  contains(api, /case 'createPlacementChangeRequest':[\s\S]*?active\('hostSupervisor'\)/, 'security invariant failed');
  contains(api, /case 'saveInternship':[\s\S]*?mustAdmin\(\)/, 'security invariant failed');
  contains(api, /admin_publish_placement_change_request/, 'security invariant failed');
  assert.match(migration, /only an approved change request may be published/i);
  contains(migration, /create or replace function public\.admin_publish_placement_request/, 'security invariant failed');
});

test('application submission and withdrawal enforce student ownership and reserve capacity transactionally', () => {
  contains(api, /case 'submitApplication':[\s\S]*?active\('student'\)[\s\S]*?rpc\('apply_for_listing'/, 'security invariant failed');
  contains(api, /case 'withdrawApplication':[\s\S]*?active\('student'\)[\s\S]*?rpc\('withdraw_application'/, 'security invariant failed');
  contains(migration, /for update;[\s\S]*?insert into public\.applications[\s\S]*?slots_available = slots_available - 1/, 'security invariant failed');
  contains(migration, /where id = p_application_id and student_id = v_user for update/, 'security invariant failed');
  contains(migration, /revoke insert, update on public\.applications from authenticated/, 'security invariant failed');
});

test('logbook writes are owner-scoped and review uses compare-and-set to prevent duplicate decisions', () => {
  contains(api, /update\(patch\)\.eq\('id', entryId\)\.eq\('student_id', actor!\.id\)\.in\('status', submit \? \['draft', 'returned'\] : \['draft', 'returned'\]\)/, 'security invariant failed');
  contains(api, /update\(\{ status: decision[\s\S]*?\.eq\('status', 'pending'\)/, 'security invariant failed');
  contains(migration, /logbook_owner_or_related_select[\s\S]*?p\.supervisor_id = h\.id/, 'security invariant failed');
});

test('logbook and coordinator RLS permit the connected workflows only for active owners and verified institutions', () => {
  contains(migration, /logbook_student_insert[\s\S]*?status in \('draft', 'pending'\)[\s\S]*?p\.student_id = auth\.uid\(\)/, 'students may insert only their own active-placement entries');
  contains(migration, /logbook_student_update[\s\S]*?status in \('draft', 'returned'\)[\s\S]*?status in \('draft', 'returned', 'pending'\)/, 'student updates must remain in permitted logbook states');
  contains(migration, /visits_coordinator_insert[\s\S]*?i\.status = 'verified'[\s\S]*?p\.institution_id = c\.institution_id/, 'coordinator visits must be institution-scoped');
});

test('assessment writes are field-safe, placement-scoped, role-limited, and finalization-protected', () => {
  contains(migration, /drop policy if exists assessments_assessor_update/, 'security invariant failed');
  contains(migration, /revoke update on public\.assessments from authenticated/, 'security invariant failed');
  contains(migration, /assessments_related_select[\s\S]*?i\.status = 'verified'/, 'security invariant failed');
  assert.doesNotMatch(migration, /assessments\.organization_id/, 'assessment scope must use the linked placement because the table has no organization_id column');
  contains(migration, /assessments_related_select[\s\S]*?join public\.placements pl on pl\.id = assessments\.placement_id[\s\S]*?a\.organization_id = pl\.organization_id/, 'host assessment scope must follow the linked placement organization');
  contains(api, /case 'savePlacementAssessment':/, 'Phase 2 assessment write workflow is required');
  contains(api, /case 'saveCompetencyAssessment':/, 'Phase 2 competency assessment workflow is required');
  contains(api, /Only a university assessor may finalise assessments/, 'finalization must be role-limited');
  contains(api, /Finalised assessments cannot be changed/, 'finalized assessments must be immutable');
});

test('the canonical Phase 3 artifact is review-only and does not re-archive legacy relations', () => {
  assert.match(migration, /^begin;[\s\S]*commit;\s*$/i, 'migration must remain transactional');
  assert.doesNotMatch(migration, /phase1_legacy/i, 'Phase 3 must not re-archive existing legacy relations');
  contains(migration, /assessments\.placement_id/, 'assessment authorization must use the canonical placement key');
});

test('support conversations and messages are limited to active participants', () => {
  contains(migration, /revoke update on public\.support_conversations from authenticated/, 'security invariant failed');
  contains(migration, /support_conversations_participant_select[\s\S]*?role = 'hostSupervisor' and h\.status = 'active'/, 'security invariant failed');
  contains(migration, /support_messages_participant_insert[\s\S]*?sender_id = auth\.uid\(\)/, 'security invariant failed');
  contains(api, /if \(actor!\.profile\.role === 'hostSupervisor' && conversation\.host_id !== actor!\.id\) fail\(403/, 'security invariant failed');
});

test('notifications are recipient-scoped and content validation rejects unsafe or unsupported values', () => {
  contains(api, /from\('notifications'\)\.select[\s\S]*?eq\('recipient_id', actor!\.id\)/, 'security invariant failed');
  contains(api, /eq\('id', notificationId\)\.eq\('recipient_id', actor!\.id\)/, 'security invariant failed');
  contains(api, /const MAX_BODY_BYTES = 64 \* 1024/, 'security invariant failed');
  contains(api, /readLimitedBody\(request\)/, 'security invariant failed');
  contains(api, /application\\\/json/, 'security invariant failed');
  contains(api, /UNSUPPORTED_MEDIA_TYPE/, 'security invariant failed');
  contains(api, /replace\(\/\[%_,\(\)\]/, 'security invariant failed');
});

test('public base-table grants expose only reviewed columns and private table mutations remain protected', () => {
  contains(migration, /revoke select on public\.organizations, public\.institutions from anon, authenticated/, 'security invariant failed');
  contains(migration, /grant select \(id, name, town, region, website, description, status\) on public\.organizations, public\.institutions to anon, authenticated/, 'security invariant failed');
  contains(migration, /revoke select on public\.events, public\.resources, public\.faqs, public\.templates, public\.news, public\.testimonials, public\.site_pages, public\.site_settings from anon, authenticated/, 'security invariant failed');
  contains(schema, /grant select on public\.organizations, public\.institutions, public\.internship_listings, public\.events/, 'security invariant failed');
  contains(migration, /grant select \(id, title, role, discipline,[\s\S]*?to anon/, 'security invariant failed');
});

test('R2 file workflows keep credentials server-side and enforce signed, scoped access', () => {
  for (const secret of ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET_NAME', 'R2_ENDPOINT']) contains(api, new RegExp(`env\\('${secret}'\\)`), 'R2 secret must remain in the Edge Function');
  assert.doesNotMatch(browserApi, /R2_|AWS_ACCESS_KEY|AWS_SECRET|SUPABASE_SERVICE_ROLE_KEY/);
  contains(r2, /getSignedUrl/, 'R2 access must use signed URLs');
  contains(r2, /expiresIn = 300/, 'R2 signed URLs must use a short default expiry');
  contains(api, /const MEDIA_UPLOAD_URL_TTL_SECONDS = 120/, 'Media Library upload URLs must use the reviewed 120-second lifetime');
  contains(api, /signedUploadUrl\(config, key, file\.contentType, MEDIA_UPLOAD_URL_TTL_SECONDS\)/, 'Media Library PUT signing must use the shared expiry constant');
  contains(r2, /maxBytes: 8 [*] 1024 [*] 1024/, 'R2 file limits must be bounded');
  contains(r2, /contentTypes:/, 'R2 file MIME types must be allowlisted');
  contains(api, /verifyUploadedObject/, 'uploads must be verified server-side before metadata completion');
  contains(api, /profile_files.*insert|from\('profile_files'\)[\s\S]*?insert/, 'profile metadata must be stored in PostgreSQL');
  contains(api, /logbook_attachments.*insert|from\('logbook_attachments'\)[\s\S]*?insert/, 'attachment metadata must be stored in PostgreSQL');
  contains(api, /verifiedHostAccess/, 'host downloads must be affiliation-scoped');
  contains(api, /active\('student'\)[\s\S]*?createLogbookAttachmentUpload|case 'createLogbookAttachmentUpload':[\s\S]*?active\('student'\)/, 'logbook uploads must require an active student');
  assert.doesNotMatch(api, /FILE_STORAGE_PHASE4/);
  assert.doesNotMatch(api, /saved_events|event_bookmarks/);
});

test('registration document review uses short-lived signed access and denies non-admin cross-user requests', () => {
  contains(adminPage, /Review document/, 'registration review must expose document review');
  contains(adminPage, /createProfileDownload[\s\S]*?kind: 'verificationDocument'/, 'the UI must request the existing verification-document API action');
  contains(adminPage, /window\.open\('about:blank', '_blank'\)[\s\S]*?popup\.opener = null[\s\S]*?writeVerificationPreview\(popup, result\)/, 'private document previews must open safely in a new tab');
  contains(api, /case 'createProfileDownload':[\s\S]*?profileFileTarget\(ctx, uid, kind\)[\s\S]*?signedDownloadUrl\(r2Config\(\), String\(data\.object_key\), String\(data\.content_type\)\)/, 'downloads must pass the server-side profile-file authorization path');
  contains(api, /async function profileFileTarget\(ctx: Context, uid: string, kind: 'cv' \| 'verificationDocument'\): Promise<Dict> \{[\s\S]*?if \(actor\.profile\.role === 'platformAdmin'\) \{ admin\(actor\); return getProfile\(ctx\.service\(\), uid\); \}[\s\S]*?else fail\(403, 'FORBIDDEN'/, 'cross-user verification files must be restricted to active platform admins');
});

test('the Phase 2 policy count is documented from actual declarations', () => {
  assert.equal([...schema.matchAll(/^create policy\s/igm)].length, 81);
});
