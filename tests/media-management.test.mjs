import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const api = await readFile(new URL('supabase/functions/app-api/index.ts', root), 'utf8');
const r2 = await readFile(new URL('supabase/functions/app-api/r2.ts', root), 'utf8');
const validation = await readFile(new URL('supabase/functions/app-api/media-validation.ts', root), 'utf8');
const migration = await readFile(new URL('supabase/migrations/20261214150000_media_asset_library.sql', root), 'utf8');
const lifecycleMigration = await readFile(new URL('supabase/migrations/20261214170000_media_storage_lifecycle.sql', root), 'utf8');
const safeCleanupMigration = await readFile(new URL('supabase/migrations/20261214200000_media_library_safe_cleanup.sql', root), 'utf8');
const assignmentMigration = await readFile(new URL('supabase/migrations/20261214160000_public_website_image_assignments.sql', root), 'utf8');
const homepageImageMigration = await readFile(new URL('supabase/migrations/20261215090000_homepage_internship_experience_image_slot.sql', root), 'utf8');
const mediaFormatMigration = await readFile(new URL('supabase/migrations/20261215120000_media_format_support.sql', root), 'utf8');
const collectionsMigration = await readFile(new URL('supabase/migrations/20261217130000_media_collections.sql', root), 'utf8');
const ui = await readFile(new URL('src/pages/AdminMediaLibrary.tsx', root), 'utf8');
const uploader = await readFile(new URL('src/lib/fileUpload.ts', root), 'utf8');
const apiClient = await readFile(new URL('src/lib/api.ts', root), 'utf8');
const websiteImage = await readFile(new URL('src/components/WebsiteImage.tsx', root), 'utf8');
const carousel = await readFile(new URL('src/components/EditorialImageCarousel.tsx', root), 'utf8');
const home = await readFile(new URL('src/pages/HomePage.tsx', root), 'utf8');
const internships = await readFile(new URL('src/pages/InternshipsPage.tsx', root), 'utf8');
const resources = await readFile(new URL('src/pages/ResourcesPage.tsx', root), 'utf8');
const placementDetails = await readFile(new URL('src/pages/PlacementExtensions.tsx', root), 'utf8');
const migrationWorkflow = await readFile(new URL('.github/workflows/apply-supabase-migrations.yml', root), 'utf8');
const schemaVerifier = await readFile(new URL('scripts/verify-production-schema.sh', root), 'utf8');
const productionSchemaVerifier = schemaVerifier;
const contains = (source, pattern, message) => assert.ok(pattern.test(source), message);

test('media uploads are image-only, size-bounded, and use randomized scoped R2 keys', () => {
  contains(r2, /mediaImage:[\s\S]*?20 \* 1024 \* 1024/, 'media image size limit is required');
  contains(r2, /'\.webp': 'image\/webp'/, 'modern image types must be supported');
  contains(r2, /scope: 'profiles' \| 'logbook' \| 'media'/, 'media objects must use a separate key scope');
  contains(api, /case 'createMediaUpload':[\s\S]*?mustAdmin\(\)[\s\S]*?mediaFileValidation/, 'upload signing must require an active administrator and image-specific validation');
  contains(api, /MEDIA_IMAGE_MAX_BYTES/, 'the server-side image limit must be configurable');
  contains(r2, /transformToWebStream\(\)[\s\S]*?total > maxBytes/, 'R2 byte reads must be streamed and hard-bounded');
});

test('Media Library retry expiry matches the signed PUT URL lifetime', () => {
  contains(api, /const MEDIA_UPLOAD_URL_TTL_SECONDS = 120/, 'the upload lifetime must have one 120-second source of truth');
  contains(api, /signedExpiresAt = new Date\(Date\.now\(\) \+ MEDIA_UPLOAD_URL_TTL_SECONDS \* 1_000\)/, 'the server-recorded expiry must match the actual PUT URL lifetime');
  contains(api, /signedUploadUrl\(config, key, file\.contentType, MEDIA_UPLOAD_URL_TTL_SECONDS\)/, 'the signed PUT URL must use the shared lifetime');
  contains(api, /expiresIn: MEDIA_UPLOAD_URL_TTL_SECONDS/, 'the API response must report the same lifetime as the signed PUT URL');
});

test('media records remain protected and delivery uses short-lived signed URLs', () => {
  contains(api, /case 'getMediaAssetDownload':[\s\S]*?mustAdmin\(\)[\s\S]*?signedDownloadUrl/, 'media previews must be signed and admin-authorized');
  contains(api, /case 'completeMediaUpload':[\s\S]*?mustAdmin\(\)[\s\S]*?intent\.uploaded_by[\s\S]*?verifyUploadedObject[\s\S]*?finalize_media_asset_upload/, 'completion must remain administrator-only, bind keys to the intent owner, inspect bytes, and finalize via a server RPC');
  contains(api, /async function verifyUploadedObject[\s\S]*?readObjectBytes[\s\S]*?inspectMediaImage/, 'the shared verification helper must inspect actual R2 bytes');
  contains(lifecycleMigration, /width_px integer[\s\S]*?height_px integer/, 'validated image dimensions must be persisted');
  contains(lifecycleMigration, /CREATE TABLE public\.media_upload_intents[\s\S]*?ENABLE ROW LEVEL SECURITY[\s\S]*?REVOKE ALL ON TABLE public\.media_upload_intents FROM PUBLIC, anon, authenticated/, 'upload intent metadata must be server-only and RLS-protected');
  contains(migration, /ALTER TABLE public\.media_assets ENABLE ROW LEVEL SECURITY/, 'media metadata must have RLS enabled');
  contains(migration, /media_assets_admin_select[\s\S]*?public\.is_platform_admin\(\)/, 'metadata reads must be admin-scoped');
  contains(migration, /content_type text NOT NULL CHECK/, 'content types must be constrained in the database');
});

test('upload finalization retries return the existing asset rather than creating duplicates', () => {
  contains(api, /case 'completeMediaUpload':[\s\S]*?if \(intent\.status === 'completed'\)[\s\S]*?from\('media_assets'\)[\s\S]*?return \{ asset: camel\(existing\.data\) \}/, 'a repeated completion request must return the asset already created for its upload intent');
  contains(lifecycleMigration, /IF v_intent\.status = 'completed' THEN[\s\S]*?SELECT \* INTO v_asset FROM public\.media_assets WHERE id = p_upload_id[\s\S]*?RETURN to_jsonb\(v_asset\)/, 'the finalization transaction must return its existing asset when the same intent is retried');
});

test('publication, alternative text, replacement-safe metadata, and deletion are explicit', () => {
  contains(api, /altText = text\(payload\.altText, 'Alternative text', 500\)/, 'alternative text is required');
  contains(api, /published_at: status === 'published'/, 'publication timestamp must be controlled server-side');
  contains(api, /case 'updateMediaAsset':[\s\S]*?updated_at/, 'metadata editing must be supported');
  contains(api, /payload\.replaceAssetId[\s\S]*?replace_asset_id: replaceAssetId/, 'replacement intent must bind the old asset before the PUT begins');
  contains(lifecycleMigration, /UPDATE public\.website_image_assignments[\s\S]*?UPDATE public\.media_assets[\s\S]*?status = 'archived'/, 'replacement and assignment retargeting must be atomic');
  contains(api, /case 'deleteMediaAsset':[\s\S]*?mediaAssetAssignmentSlots[\s\S]*?deleteMediaAssetLifecycle[\s\S]*?mark_media_asset_delete_pending[\s\S]*?deleteObject[\s\S]*?purge_media_asset_after_storage_cleanup/, 'deletion must check references and purge metadata only after retryable R2 cleanup');
  contains(ui, /Retry cleanup/, 'the library must expose retry for a pending R2 deletion');
  contains(uploader, /request\.upload\.onprogress/, 'the browser upload must report actual transfer progress');
  contains(ui, /accept="image\/jpeg,image\/png,image\/webp,image\/gif,image\/avif"/, 'the UI must restrict the picker to supported image types');
  contains(ui, /Alternative text/, 'the UI must collect accessible alternative text');
});

test('public website image assignments use a dedicated RLS-protected table without exposing private assets', () => {
  contains(assignmentMigration, /CREATE TABLE IF NOT EXISTS public\.website_image_assignments/, 'website slot assignments must use a dedicated table');
  contains(assignmentMigration, /home\.hero[\s\S]*home\.student-opportunities[\s\S]*home\.institution-partnerships[\s\S]*home\.employer-partnerships/, 'all four homepage image slots must be explicit');
  contains(homepageImageMigration, /home\.internship-experience/, 'the learning-experience image slot must be additive');
  contains(api, /home\.internship-experience[\s\S]*16:9/, 'the admin Media Library must expose the experience image slot');
  contains(assignmentMigration, /REFERENCES public\.media_assets\(id\)/, 'assignments must reference existing library assets');
  contains(assignmentMigration, /ALTER TABLE public\.website_image_assignments ENABLE ROW LEVEL SECURITY/, 'assignment rows must have RLS enabled');
  contains(assignmentMigration, /website_image_assignments_admin_select[\s\S]*public\.is_platform_admin\(\)/, 'assignment metadata reads must be admin-only');
  contains(assignmentMigration, /WITH CHECK \(public\.is_platform_admin\(\) AND updated_by = auth\.uid\(\)\)/, 'assignment updates must preserve administrator ownership metadata');
  assert.doesNotMatch(assignmentMigration, /CREATE POLICY[^;]+FOR SELECT TO anon/i, 'anonymous users must not select assignment or media metadata directly');
  contains(migrationWorkflow, /20261214160000_public_website_image_assignments\.sql/, 'the production workflow must apply the additive assignment migration');
  contains(migrationWorkflow, /20261214200000_media_library_safe_cleanup\.sql/, 'the production workflow must apply the safe cleanup migration');
  contains(migrationWorkflow, /20261215090000_homepage_internship_experience_image_slot\.sql/, 'the guarded deployment workflow must include the new slot migration');
  contains(schemaVerifier, /website_image_assignments/, 'the deployment schema verifier must require the assignment table and policies');
  contains(schemaVerifier, /20261214200000/, 'the production schema verifier must require the safe cleanup migration');
  contains(schemaVerifier, /20261215090000/, 'the production schema verifier must require the new image-slot migration');
});

test('media-format migration is included in the controlled production release and live schema verification', () => {
  contains(mediaFormatMigration, /ADD COLUMN IF NOT EXISTS media_kind text NOT NULL DEFAULT 'image' CHECK \(media_kind IN \('image', 'video'\)\)/, 'media kind must be added with an explicit image/video constraint');
  contains(mediaFormatMigration, /ADD COLUMN IF NOT EXISTS duration_seconds numeric\(6,2\)/, 'validated video duration metadata must be added');
  contains(mediaFormatMigration, /poster_asset_id uuid REFERENCES public\.media_assets\(id\) ON DELETE SET NULL/, 'poster references must remain deletion-safe');
  contains(mediaFormatMigration, /media_assets_content_type_check CHECK \(content_type IN \('image\/jpeg','image\/png','image\/webp','image\/gif','image\/avif','video\/mp4','video\/webm'\)\)/, 'all supported image types and approved video types must be allowed');
  contains(mediaFormatMigration, /media_assets_size_bytes_check CHECK \(size_bytes > 0 AND size_bytes <= 52428800\)/, 'the database size ceiling must remain 50 MiB');
  contains(mediaFormatMigration, /media_assets_duration_seconds_check CHECK \(duration_seconds IS NULL OR \(duration_seconds > 0 AND duration_seconds <= 10\)\)/, 'video duration must remain nullable or capped at 10 seconds');
  contains(mediaFormatMigration, /UPDATE public\.media_assets SET media_kind = CASE/, 'existing media rows must be classified before the API deploys');
  contains(mediaFormatMigration, /CREATE INDEX IF NOT EXISTS media_assets_kind_idx/, 'the media-kind query index must be created');
  contains(migrationWorkflow, /test -f supabase\/migrations\/20261215120000_media_format_support\.sql/, 'the production apply gate must require the migration file');
  contains(migrationWorkflow, /cp supabase\/migrations\/20261215120000_media_format_support\.sql \/tmp\/release-migrations\//, 'the approved migration set must actually include the migration');
  contains(schemaVerifier, /\('20261215120000'\)/, 'the live schema gate must require the migration version');
  contains(schemaVerifier, /\('media_kind'\)[\s\S]*?\('duration_seconds'\)[\s\S]*?\('poster_asset_id'\)/, 'the live schema gate must require all new media columns');
  contains(schemaVerifier, /c\.column_name = 'media_kind'[\s\S]*c\.data_type = 'text'[\s\S]*c\.is_nullable = 'NO'/, 'media_kind must remain non-null text');
  contains(schemaVerifier, /c\.column_name = 'duration_seconds'[\s\S]*c\.data_type = 'numeric'[\s\S]*c\.numeric_precision = 6 and c\.numeric_scale = 2/, 'duration_seconds must remain numeric(6,2)');
  contains(schemaVerifier, /c\.column_name = 'poster_asset_id'[\s\S]*c\.data_type = 'uuid' and c\.is_nullable = 'YES'/, 'poster_asset_id must remain a nullable UUID');
  contains(schemaVerifier, /c\.conname = 'media_assets_content_type_check'[\s\S]*'%image\/jpeg%'[\s\S]*'%image\/avif%'[\s\S]*'%video\/mp4%'[\s\S]*'%video\/webm%'/, 'the live content-type check must preserve supported images and approved videos');
  contains(schemaVerifier, /media_assets_kind_idx/, 'the live schema gate must require the query index');
  contains(schemaVerifier, /media_assets_media_kind_check[\s\S]*media_assets_content_type_check[\s\S]*media_assets_size_bytes_check[\s\S]*media_assets_duration_seconds_check[\s\S]*media_assets_poster_asset_id_fkey/, 'the live schema gate must verify new constraints and the safe poster foreign key');
});

test('focused homepage hero remains optimized, accessible, and replaceable by a published Media Library asset', () => {
  contains(websiteImage, /fallbackSrcSet[\s\S]*type="image\/webp"[\s\S]*fetchPriority/, 'local image fallbacks must use responsive WebP sources and explicit priority');
  contains(home, /const heroMediaKey = ["']home\.hero\.redesign["'][\s\S]*usePublicImageMedia\(\[heroMediaKey\]\)/, 'the focused homepage must load only its managed hero slot');
  contains(api, /home\.hero\.redesign[\s\S]*Homepage hero banner/, 'the redesigned hero slot must be accepted by the public image API');
  contains(home, /fallbackAltText:[\s\S]*?fallbackSrcSet: heroSrcSet[\s\S]*?assignment: imageAssignment/, 'the managed hero must have a responsive accessible local fallback');
  contains(carousel, /loading=\{layout === 'hero' && slot === 0 \? 'eager' : 'lazy'\}[\s\S]*fetchPriority=\{layout === 'hero' && slot === 0 && activeIndex === 0 \? 'high' : 'auto'\}/, 'the active hero image must be loaded eagerly at high priority while supporting images stay lazy');
});

test('website image assignment writes require administrators, published assets, safe categories, and explicit audit events', () => {
  contains(api, /case 'getAdminWebsiteImageSlots':[\s\S]*?mustAdmin\(\)/, 'only administrators may list assignment controls');
  contains(api, /case 'saveWebsiteImageAssignment':[\s\S]*?mustAdmin\(\)/, 'only administrators may assign images');
  contains(api, /case 'removeWebsiteImageAssignment':[\s\S]*?mustAdmin\(\)/, 'only administrators may remove assignments');
  contains(api, /Private profile images and logbook evidence cannot be assigned/, 'private profiles and evidence must remain excluded');
  contains(api, /An asset assigned to a public website slot cannot be changed to a private profile or evidence category/, 'assigned public assets cannot be reclassified as private evidence');
  contains(api, /website_image_assignments'\)\.update\(\{ status: 'draft', published_at: null/, 'unpublishing an asset must draft all published slot assignments');
  contains(api, /status === 'published' && \(\(asset as Dict\)\.status !== 'published' \|\| \(asset as Dict\)\.is_public !== true\)/, 'a slot cannot be published before its media asset is published');
  contains(api, /website_image_assignment_saved/,
    'saving or replacing a slot assignment must be audited');
  contains(api, /website_image_assignment_removed/,
    'removing an assignment must be audited');
  contains(api, /function failReferencedMediaAsset[\s\S]*?ASSET_REFERENCED[\s\S]*?Replace the image or remove each assignment/, 'deletion must explain how admins can resolve active slot references');
  contains(api, /case 'deleteMediaAsset':[\s\S]*?mediaAssetAssignmentSlots[\s\S]*?if \(slots\.length\) failReferencedMediaAsset\(slots\)/, 'deletion must block while any website slot still references the asset');
});

test('public image delivery only signs currently published assigned assets and verifies dynamic public targets', () => {
  contains(api, /case 'getPublicSiteImages':[\s\S]*website_image_assignments'[\s\S]*\.eq\('status', 'published'\)/, 'public reads must require a published assignment');
  contains(api, /\.eq\('status', 'published'\)\.eq\('is_public', true\)\.is\('deleted_at', null\)\.eq\('storage_state', 'active'\)/, 'public reads must require a live public active asset');
  contains(api, /signedDownloadUrl\(r2Config\(\), String\(asset\.object_key\), String\(asset\.content_type\), 3600\)/, 'public delivery must sign only the matched private object for a bounded period');
  contains(api, /activeTargets\.has\(/, 'dynamic assignments must be revalidated against active public records');
  contains(r2, /expiresIn = 300/, 'the existing admin preview expiry must remain the default');
  contains(apiClient, /'getPublicSiteImages'/, 'public image reads must use the application API');
});

test('admin slot workflow previews existing assets and supports draft, publish, replace, and removal', () => {
  contains(ui, /Public website image slots/, 'the existing Media Library must contain website slot controls');
  contains(ui, /getAdminWebsiteImageSlots/, 'the administrator UI must load known and dynamic slots');
  contains(ui, /saveWebsiteImageAssignment[\s\S]*status/,
    'the administrator UI must save draft and published assignments');
  contains(ui, /removeWebsiteImageAssignment/, 'the administrator UI must support unassigning an image');
  contains(ui, /Choose existing image/, 'the administrator must select from existing media assets');
  contains(ui, /Load preview/, 'the administrator must be able to preview selected assets');
  contains(ui, /Recommended: \{slot\.dimensions\} · \{slot\.aspectRatio\}/, 'slot guidance must include dimensions and aspect ratio');
  contains(ui, /slot\.supportedImageTypes/, 'slot guidance must include supported image types');
});

test('public image consumers have accessible fallbacks across homepage and resource views', () => {
  contains(websiteImage, /alt=\{assignment\.altText\}/, 'public images must use alternative text from the assignment');
  contains(websiteImage, /loading=\{loading\}/, 'public images must use responsive lazy/eager loading controls');
  contains(websiteImage, /website-image--fallback[\s\S]*aria-label=\{fallbackLabel\}/, 'missing or failed images must use an accessible visual fallback');
  contains(home, /const heroMediaKey = ["']home\.hero\.redesign["'][\s\S]*usePublicImageMedia\(\[heroMediaKey\]\)/, 'homepage must retain its managed hero-image assignment');
  assert.doesNotMatch(home, /home\.(?:student-opportunities|employer-partnerships|institution-partnerships|internship-experience|partner-network)/, 'the focused homepage must not request images for removed secondary sections');
  contains(resources, /template:\$\{template\.id\}/, 'learning resource cards must read per-template assignments');
  assert.doesNotMatch(resources, /getPublicInstitutions|institution:\$\{institution\.id\}/, 'the support page must not duplicate public institution listings or their image requests');
  assert.doesNotMatch(internships, /usePublicImageMedia|WebsiteImage/, 'placement cards must stay image-free in the ticket layout');
  assert.doesNotMatch(placementDetails, /usePublicImageMedia|WebsiteImage/, 'placement detail must stay image-free in the ticket layout');
});

test('private media stays on owner/placement-authorized signed URL paths', () => {
  contains(api, /case 'getMediaAssetDownload':[\s\S]*?mustAdmin\(\)[\s\S]*?signedDownloadUrl/, 'generic library previews remain administrator-only');
  contains(api, /case 'createProfileDownload':[\s\S]*?profileFileTarget\(ctx, uid, kind\)[\s\S]*?signedDownloadUrl/, 'profile documents must use owner or verified-host authorization');
  contains(api, /if \(uid === actor\.id\)[\s\S]*?if \(actor\.profile\.role === 'platformAdmin'\)[\s\S]*?verifiedHostAccess/, 'profile document target checks must bind owner/admin/verified-host scope');
  contains(api, /case 'getLogbookAttachmentDownload':[\s\S]*?entry\.student_id !== actor!\.id[\s\S]*?verifiedHostAccess[\s\S]*?signedDownloadUrl/, 'logbook evidence must remain student/assigned-host/admin scoped');
  contains(lifecycleMigration, /REVOKE ALL ON FUNCTION public\.finalize_media_asset_upload[\s\S]*?FROM PUBLIC, anon, authenticated/, 'finalization RPCs must not be callable by untrusted roles');
});

test('upload cleanup and orphan reconciliation are admin-only, bounded, and retryable', () => {
  contains(api, /case 'listIncompleteMediaUploads':[\s\S]*?mustAdmin\(\)[\s\S]*?\.in\('status', \['pending', 'cleanup_pending', 'failed', 'expired'\]\)/, 'all admins must be able to list incomplete uploads');
  contains(api, /case 'listIncompleteMediaUploads':[\s\S]*?offsetFrom\(payload\.cursor\)[\s\S]*?\.range\(offset, offset \+ 99\)[\s\S]*?nextCursor/, 'incomplete-upload recovery must expose bounded pagination instead of hiding older records');
  contains(ui, /Load more incomplete uploads/, 'the Media Library must let administrators reach later recovery pages');
  assert.doesNotMatch(api.slice(api.indexOf("case 'listIncompleteMediaUploads':"), api.indexOf("case 'listOrphanedMediaObjects':")), /uploaded_by', actor!\.id/, 'incomplete cleanup visibility must not be restricted to the original uploader');
  contains(api, /case 'cleanupMediaUpload':[\s\S]*?mustAdmin\(\)[\s\S]*?signed_expires_at[\s\S]*?cleanupUploadIntent[\s\S]*?deleteObject[\s\S]*?removeIntent/, 'cleanup must be admin-only, wait for URL expiry, and remove metadata only after storage cleanup');
  contains(api, /case 'createMediaUpload':[\s\S]*?signed_expires_at: new Date\(\)\.toISOString\(\)/, 'a failed signing attempt must not retain a future URL expiry');
  contains(api, /case 'listOrphanedMediaObjects':[\s\S]*?mustAdmin\(\)[\s\S]*?listMediaR2Objects[\s\S]*?isManagedMediaObjectKey[\s\S]*?MEDIA_ORPHAN_GRACE_MS[\s\S]*?media_assets[\s\S]*?media_upload_intents/, 'orphan scans must verify key shape, age, and database ownership before offering cleanup');
  contains(api, /case 'cleanupOrphanedMediaObject':[\s\S]*?mustAdmin\(\)[\s\S]*?isManagedMediaObjectKey[\s\S]*?MEDIA_ORPHAN_GRACE_MS[\s\S]*?deleteObject/, 'orphan deletion must be admin-only, aged, and limited to managed media keys');
  contains(r2, /Prefix: 'media\/'[\s\S]*?MaxKeys: maxKeys/, 'R2 reconciliation must only list a bounded media prefix');
  contains(migration, /object_key text NOT NULL UNIQUE/, 'upload intent object keys must be unique to prevent duplicates');
  contains(api, /cleanupPending|cleanup_pending/, 'partial upload cleanup state must remain visible and retryable');
  contains(safeCleanupMigration, /FOR UPDATE[\s\S]*?MEDIA_ASSET_REFERENCED[\s\S]*?purge_media_asset_after_storage_cleanup/, 'database deletion and assignment checks must be race-safe');
  contains(safeCleanupMigration, /website_image_assignments_require_active_asset/, 'assignment writes must lock and reject assets being deleted');
  contains(safeCleanupMigration, /ON DELETE SET NULL/, 'replacement history must not prevent safe asset purge');
  contains(apiClient, /'listIncompleteMediaUploads', 'listOrphanedMediaObjects'/, 'reconciliation reads must use the safe read retry path');
});


test('media collections are additive, admin-controlled, and public delivery is strictly filtered', () => {
  contains(collectionsMigration, /CREATE TABLE IF NOT EXISTS public\.media_collections[\s\S]*?key text NOT NULL UNIQUE[\s\S]*?created_by uuid[\s\S]*?updated_at timestamptz/, 'collections must have stable keys and audit timestamps');
  contains(collectionsMigration, /CREATE TABLE IF NOT EXISTS public\.media_collection_assets[\s\S]*?media_asset_id uuid NOT NULL REFERENCES public\.media_assets\(id\)[\s\S]*?active boolean[\s\S]*?sort_order integer/, 'collection members must preserve media asset references and ordering');
  contains(collectionsMigration, /CREATE TABLE IF NOT EXISTS public\.website_image_collection_mappings[\s\S]*?slot_key text PRIMARY KEY[\s\S]*?auto_rotate boolean[\s\S]*?rotation_interval_ms integer/, 'slot mappings must support rotation controls');
  contains(api, /case 'listMediaCollections':[\s\S]*?mustAdmin\(\)[\s\S]*?media_collections/, 'collection listing must be administrator-only');
  contains(api, /case 'createMediaCollection':[\s\S]*?mustAdmin\(\)[\s\S]*?created_by: actor!\.id/, 'collection creation must be administrator-only and audited');
  contains(api, /case 'saveWebsiteImageCollectionMapping':[\s\S]*?mustAdmin\(\)[\s\S]*?website_image_collection_mappings/, 'collection mapping writes must be administrator-only');
  contains(api, /case 'getAdminWebsiteImageSlots':[\s\S]*?collectionMapping/, 'admin slot reads must expose collection mappings');
  contains(api, /case 'getPublicSiteImages':[\s\S]*?website_image_collection_mappings'[\s\S]*?eq\('active', true\)[\s\S]*?media_collection_assets'[\s\S]*?eq\('active', true\)/, 'public collection reads must require active mappings, collections, and members');
  contains(api, /media_assets'[\s\S]*?eq\('status', 'published'\)\.eq\('is_public', true\)[\s\S]*?eq\('storage_state', 'active'\)[\s\S]*?collectionsBySlot/, 'collection delivery must filter published public active assets before signing');
  contains(api, /return \{ images, collections: collectionsBySlot \}/, 'public delivery must retain legacy images and add a collections map without fallback');
  contains(migrationWorkflow, /20261217130000_media_collections\.sql/, 'the production workflow must apply the collection migration');
  contains(productionSchemaVerifier, /\('20261217130000'\)[\s\S]*media_collections[\s\S]*media_collection_assets[\s\S]*website_image_collection_mappings/, 'the production schema gate must require the collection migration and tables');
});

test('focused homepage requests only its hero collection and preserves configured rotation behavior', () => {
  contains(home, /const collection = imageMedia\.collections\[heroMediaKey\][\s\S]*collection\?\.items[\s\S]*rotationEnabled: collection\?\.autoRotate[\s\S]*rotationIntervalMs: collection\?\.rotationIntervalMs/, 'the hero collection must preserve its published assets and rotation settings');
  contains(home, /const heroMediaKey = ["']home\.hero\.redesign["'][\s\S]*usePublicImageMedia\(\[heroMediaKey\]\)/, 'the homepage must request only the focused hero slot');
  assert.doesNotMatch(home, /home\.(?:student-opportunities|employer-partnerships|institution-partnerships|internship-experience|partner-network)/, 'removed homepage sections must not trigger unused image requests');
  assert.doesNotMatch(home, /const galleryImages|items=\{galleryImages\}/, 'homepage sections must not share one global gallery array');
  contains(carousel, /rotationEnabled\?\.[\s\S]*rotationIntervalMs|rotationEnabled\?: boolean/, 'carousel rotation must be configurable per section');
  contains(carousel, /Math\.max\(1000, rotationIntervalMs\)/, 'rotation interval must be bounded and instance-specific');
});
