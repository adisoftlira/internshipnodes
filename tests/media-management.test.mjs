import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const api = await readFile(new URL('supabase/functions/app-api/index.ts', root), 'utf8');
const r2 = await readFile(new URL('supabase/functions/app-api/r2.ts', root), 'utf8');
const migration = await readFile(new URL('supabase/migrations/20261214150000_media_asset_library.sql', root), 'utf8');
const assignmentMigration = await readFile(new URL('supabase/migrations/20261214160000_public_website_image_assignments.sql', root), 'utf8');
const ui = await readFile(new URL('src/pages/AdminMediaLibrary.tsx', root), 'utf8');
const apiClient = await readFile(new URL('src/lib/api.ts', root), 'utf8');
const websiteImage = await readFile(new URL('src/components/WebsiteImage.tsx', root), 'utf8');
const home = await readFile(new URL('src/pages/HomePage.tsx', root), 'utf8');
const internships = await readFile(new URL('src/pages/InternshipsPage.tsx', root), 'utf8');
const resources = await readFile(new URL('src/pages/ResourcesPage.tsx', root), 'utf8');
const placementDetails = await readFile(new URL('src/pages/PlacementExtensions.tsx', root), 'utf8');
const migrationWorkflow = await readFile(new URL('.github/workflows/apply-supabase-migrations.yml', root), 'utf8');
const schemaVerifier = await readFile(new URL('scripts/verify-production-schema.sh', root), 'utf8');
const contains = (source, pattern, message) => assert.ok(pattern.test(source), message);

test('media uploads are image-only, size-bounded, and use randomized scoped R2 keys', () => {
  contains(r2, /mediaImage:[\s\S]*?20 \* 1024 \* 1024/, 'media image size limit is required');
  contains(r2, /'\.webp': 'image\/webp'/, 'modern image types must be supported');
  contains(r2, /scope: 'profiles' \| 'logbook' \| 'media'/, 'media objects must use a separate key scope');
  contains(api, /case 'createMediaUpload':[\s\S]*?mustAdmin\(\)[\s\S]*?fileValidation\('mediaImage'/, 'upload signing must require an active administrator');
});

test('media records remain protected and delivery uses short-lived signed URLs', () => {
  contains(api, /case 'getMediaAssetDownload':[\s\S]*?mustAdmin\(\)[\s\S]*?signedDownloadUrl/, 'media previews must be signed and admin-authorized');
  contains(api, /case 'completeMediaUpload':[\s\S]*?verifyUploadedObject/, 'the server must verify the uploaded object before recording metadata');
  contains(migration, /ALTER TABLE public\.media_assets ENABLE ROW LEVEL SECURITY/, 'media metadata must have RLS enabled');
  contains(migration, /media_assets_admin_select[\s\S]*?public\.is_platform_admin\(\)/, 'metadata reads must be admin-scoped');
  contains(migration, /content_type text NOT NULL CHECK/, 'content types must be constrained in the database');
});

test('publication, alternative text, replacement-safe metadata, and deletion are explicit', () => {
  contains(api, /altText = text\(payload\.altText, 'Alternative text', 500\)/, 'alternative text is required');
  contains(api, /published_at: status === 'published'/, 'publication timestamp must be controlled server-side');
  contains(api, /case 'updateMediaAsset':[\s\S]*?updated_at/, 'metadata editing must be supported');
  contains(api, /payload\.replaceAssetId[\s\S]*?status: 'archived'/, 'replacement must preserve the prior asset as archived metadata');
  contains(api, /case 'deleteMediaAsset':[\s\S]*?deleted_at:[\s\S]*?deleteObject/, 'deletion must archive metadata and remove the R2 object');
  contains(ui, /accept="image\/jpeg,image\/png,image\/webp,image\/gif,image\/avif"/, 'the UI must restrict the picker to supported image types');
  contains(ui, /Alternative text/, 'the UI must collect accessible alternative text');
});

test('public website image assignments use a dedicated RLS-protected table without exposing private assets', () => {
  contains(assignmentMigration, /CREATE TABLE IF NOT EXISTS public\.website_image_assignments/, 'website slot assignments must use a dedicated table');
  contains(assignmentMigration, /home\.hero[\s\S]*home\.student-opportunities[\s\S]*home\.institution-partnerships[\s\S]*home\.employer-partnerships/, 'all four homepage image slots must be explicit');
  contains(assignmentMigration, /REFERENCES public\.media_assets\(id\)/, 'assignments must reference existing library assets');
  contains(assignmentMigration, /ALTER TABLE public\.website_image_assignments ENABLE ROW LEVEL SECURITY/, 'assignment rows must have RLS enabled');
  contains(assignmentMigration, /website_image_assignments_admin_select[\s\S]*public\.is_platform_admin\(\)/, 'assignment metadata reads must be admin-only');
  contains(assignmentMigration, /WITH CHECK \(public\.is_platform_admin\(\) AND updated_by = auth\.uid\(\)\)/, 'assignment updates must preserve administrator ownership metadata');
  assert.doesNotMatch(assignmentMigration, /CREATE POLICY[^;]+FOR SELECT TO anon/i, 'anonymous users must not select assignment or media metadata directly');
  contains(migrationWorkflow, /20261214160000_public_website_image_assignments\.sql/, 'the production workflow must apply the additive assignment migration');
  contains(schemaVerifier, /website_image_assignments/, 'the deployment schema verifier must require the assignment table and policies');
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
  contains(api, /case 'deleteMediaAsset':[\s\S]*website_image_assignments'\)\.delete\(\)/, 'deleting an asset must remove stale slot references');
});

test('public image delivery only signs currently published assigned assets and verifies dynamic public targets', () => {
  contains(api, /case 'getPublicSiteImages':[\s\S]*website_image_assignments'[\s\S]*\.eq\('status', 'published'\)/, 'public reads must require a published assignment');
  contains(api, /\.eq\('status', 'published'\)\.eq\('is_public', true\)\.is\('deleted_at', null\)/, 'public reads must require a live public asset');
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

test('public image consumers have accessible fallbacks and cover homepage, placement, institution, and resource views', () => {
  contains(websiteImage, /alt=\{assignment\.altText\}/, 'public images must use alternative text from the assignment');
  contains(websiteImage, /loading=\{loading\}/, 'public images must use responsive lazy/eager loading controls');
  contains(websiteImage, /website-image--fallback[\s\S]*aria-label=\{fallbackLabel\}/, 'missing or failed images must use an accessible visual fallback');
  contains(home, /home\.hero[\s\S]*home\.student-opportunities[\s\S]*home\.employer-partnerships[\s\S]*home\.institution-partnerships/, 'homepage must render each distinct configured image slot');
  contains(internships, /placement:\$\{item\.id\}/, 'placement cards must read per-placement assignments');
  contains(resources, /template:\$\{template\.id\}/, 'learning resource cards must read per-template assignments');
  contains(resources, /institution:\$\{institution\.id\}/, 'resource-page institution cards must read institution assignments');
  contains(placementDetails, /organization:\$\{record\.organizationId\}/, 'placement details must read host organization imagery');
  contains(placementDetails, /institution:\$\{item\.id\}/, 'institution directory cards must read institution assignments');
});
