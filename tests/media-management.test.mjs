import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const api = await readFile(new URL('supabase/functions/app-api/index.ts', root), 'utf8');
const r2 = await readFile(new URL('supabase/functions/app-api/r2.ts', root), 'utf8');
const migration = await readFile(new URL('supabase/migrations/20261214150000_media_asset_library.sql', root), 'utf8');
const ui = await readFile(new URL('src/pages/AdminMediaLibrary.tsx', root), 'utf8');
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
