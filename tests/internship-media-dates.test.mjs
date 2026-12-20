import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { calendarDayOfMonth, calendarDaysUntil, calendarMonthKey, formatCalendarDate } from '../src/lib/calendarDate.js';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');
const [admin, imageField, api, listingPage, detailsPage, viewMigration, initialSchema, apiClient, home, dependencySchema, safeCleanupMigration] = await Promise.all([
  read('src/pages/AdminPage.tsx'),
  read('src/pages/AdminInternshipImageField.tsx'),
  read('supabase/functions/app-api/index.ts'),
  read('src/pages/InternshipsPage.tsx'),
  read('src/pages/PlacementExtensions.tsx'),
  read('supabase/migrations/20261214160000_public_website_image_assignments.sql'),
  read('supabase/migrations/20261208230000_initial_application_schema.sql'),
  read('src/lib/api.ts'),
  read('src/pages/HomePage.tsx'),
  read('supabase/migrations/20261209040000_phase2_7_initial_application_schema.sql'),
  read('supabase/migrations/20261214200000_media_library_safe_cleanup.sql'),
]);
const contains = (source, pattern, message) => assert.ok(pattern.test(source), message);

test('date-only display and deadline-calendar calculations are stable across client timezones', () => {
  const originalTimezone = process.env.TZ;
  try {
    for (const timezone of ['UTC', 'America/Los_Angeles', 'Pacific/Honolulu', 'Africa/Kampala']) {
      process.env.TZ = timezone;
      assert.equal(formatCalendarDate('2026-01-02', 'en-CA', 'medium'), 'Jan 2, 2026');
      assert.equal(formatCalendarDate('2026-01-02T00:00:00.000Z', 'en-CA', 'medium'), 'Jan 2, 2026');
      assert.equal(calendarMonthKey('2026-01-02T00:00:00.000Z'), '2026-01');
      assert.equal(calendarDayOfMonth('2026-01-02T00:00:00.000Z'), 2);
      assert.equal(calendarDaysUntil('2026-01-02T00:00:00.000Z', new Date(2026, 0, 1, 23, 59)), 1);
    }
  } finally {
    if (originalTimezone === undefined) delete process.env.TZ;
    else process.env.TZ = originalTimezone;
  }
  assert.equal(formatCalendarDate('2025-02-29', 'en-CA'), '');
  assert.equal(formatCalendarDate('', 'en-CA'), '');
  contains(home, /formatCalendarDate\(value, 'en-UG', 'medium'\)/, 'homepage deadlines must use the timezone-safe calendar formatter');
  assert.doesNotMatch(home, /new Date\(value\)/, 'homepage date-only values must not be parsed in the viewer timezone');
  assert.equal(calendarMonthKey('2026-13-02'), '');
  assert.equal(calendarDayOfMonth('not-a-date'), null);
});

test('internship API validates exact calendar dates, keeps optional dates nullable, and pins deadlines to UTC midnight', () => {
  contains(api, /const parseCalendarDate = \(value: unknown, name: string, optional = true, timestamp = false\)/, 'the API must validate calendar-date fields separately from instants');
  contains(api, /\^\\d\{4\}-\\d\{2\}-\\d\{2\}\$/, 'the API must reject arbitrary parseable date/time strings');
  contains(api, /instant\.toISOString\(\)\.slice\(0, 10\) !== value/, 'impossible calendar dates must be rejected');
  contains(api, /return timestamp \? `\$\{value\}T00:00:00\.000Z` : value/, 'timestamp deadlines must be normalized without local timezone dependence');
  contains(api, /application_deadline: parseCalendarDate\(data\.applicationDeadline, 'Application deadline', true, true\)/, 'admin deadline writes must preserve a selected calendar date');
  contains(api, /expected_start_date: parseCalendarDate\(data\.expectedStartDate, 'Start date'\)/, 'admin start-date writes must preserve a selected calendar date');
  contains(api, /column === 'application_deadline'\) normalized\[column\] = parseCalendarDate\(value, key, true, true\)/, 'listing edits must keep deadline normalization');
  contains(api, /expected_end_date: parseCalendarDate\(data\.expectedEndDate, 'End date'\)/, 'optional end dates must use calendar-date validation');
  contains(initialSchema, /application_deadline timestamptz[\s\S]*expected_start_date date[\s\S]*expected_end_date date[\s\S]*expected_end_date >= expected_start_date/, 'existing optional date columns and end-after-start business rule remain intact');
  contains(api, /duration_weeks: data\.durationWeeks \? integer\(data\.durationWeeks, 'Duration', 1, 104\) : null/, 'duration remains an independently stored value rather than being calculated from dates');
  contains(viewMigration, /duration_weeks[\s\S]*application_deadline, l\.expected_start_date, l\.expected_end_date/, 'public queries expose stored duration and all date fields');
});

test('public internship list and detail API projections already return both date fields', () => {
  contains(viewMigration, /l\.application_deadline, l\.expected_start_date, l\.expected_end_date/, 'latest public view must expose all internship dates');
  contains(api, /from\('public_internship_listings'\)\.select\('\*'\)[\s\S]*\.map\(\(row\) => listingDto\(row as Dict\)\)/, 'public list API must pass projected date fields through the listing DTO');
  contains(api, /case 'getPublicInternshipDetail'[\s\S]*from\('public_internship_listings'\)\.select\('\*'\)[\s\S]*listingDto\(data as Dict\)/, 'public detail API must pass projected date fields through the listing DTO');
  contains(api, /function listingDto\(row: Dict\): Dict \{[\s\S]*return \{ \.\.\.data, host:/, 'date fields remain in the common listing DTO');
});

test('public listing cards and details distinguish deadline from expected start and avoid timezone shifts', () => {
  contains(listingPage, /expectedStartDate\?: string \| null/, 'card type must include the public expected start date');
  contains(listingPage, /Expected start <strong>\{dateLabel\(item\.expectedStartDate\)\}<\/strong>/, 'listing cards must show the expected start date separately');
  contains(listingPage, /expectedEndDate\?: string \| null/, 'listing card data must include the expected end date');
  contains(listingPage, /Expected end <strong>\{dateLabel\(item\.expectedEndDate\)\}<\/strong>/, 'listing cards must display expected end separately');
  contains(listingPage, /Duration <strong>\{item\.durationWeeks \?/, 'listing cards must display the stored duration rather than derive it from dates');
  contains(admin, /Start: \{formatCalendarDate\(asString\(item\.expectedStartDate\)/, 'admin summaries must display expected start dates');
  contains(admin, /End: \{formatCalendarDate\(asString\(item\.expectedEndDate\)/, 'admin summaries must display expected end dates');
  contains(listingPage, /formatCalendarDate\(value, 'en-UG', 'medium'\)/, 'listing dates must use date-only formatting');
  contains(detailsPage, /expectedStartDate\?: string \| null/, 'detail type must include the public expected start date');
  contains(detailsPage, /Application deadline<\/b>\{dateLabel\(record\.applicationDeadline\)\}/, 'details must label the application deadline clearly');
  contains(detailsPage, /Expected start<\/b>\{dateLabel\(record\.expectedStartDate\)\}/, 'details must show expected start separately');
  contains(detailsPage, /expectedEndDate\?: string \| null/, 'detail API type must include expected end date');
  contains(detailsPage, /Expected end<\/b>\{dateLabel\(record\.expectedEndDate\)\}/, 'details must show expected end separately');
  contains(detailsPage, /Duration<\/b>\{record\.durationWeeks \?/, 'details must display the stored duration independently of dates');
  contains(detailsPage, /calendarMonthKey\(value\)/, 'deadline month matching must use calendar-date components');
  contains(detailsPage, /calendarDayOfMonth\(item\.applicationDeadline\)/, 'deadline markers must use calendar days rather than local Date parsing');
});

test('admin internship form uses the existing secure Media Library/R2 workflow and supports recovery', () => {
  contains(admin, /<AdminInternshipImageField value=\{listing\.imageAssetId\}/, 'the image control must be part of the create/edit form');
  contains(admin, /currentAsset=\{listingImageAsset\}/, 'the currently assigned asset must remain previewable and removable even when it is outside the recent-asset page');
  contains(admin, /getAdminWebsiteImageSlots/, 'editing an internship must load its persisted placement image assignment');
  contains(admin, /saveWebsiteImageAssignment[\s\S]*slotKey, assetId: imageAssetId/, 'saving must bind only the selected Media Library asset to the listing slot');
  contains(admin, /removeWebsiteImageAssignment/, 'clearing an existing image must remove its per-listing assignment');
  contains(admin, /clearApiCaches\(\)/, 'successful listing/media changes must clear the in-memory public read cache');
  contains(imageField, /createMediaUpload[\s\S]*putSignedFile/, 'new images must transfer through the signed R2 upload path');
  contains(imageField, /completeMediaUpload/, 'new images must be verified and finalized server-side');
  contains(imageField, /getMediaAssetDownload/, 'selected media must use an administrator-authorized signed preview');
  contains(imageField, /currentAsset\?\.id === value/, 'the assigned image must be retained when it is absent from the first 200 listed assets');
  contains(imageField, /Retry finalization[\s\S]*Retry file transfer[\s\S]*Clean up incomplete upload/, 'failed transfers/finalization must remain retryable and cleanable');
  contains(imageField, /Refresh Media Library/, 'administrators must be able to refresh stale media choices before retrying assignment');
  contains(admin, /result\.record\.id[\s\S]*saveWebsiteImageAssignment/, 'new listings must be saved before their valid ID is used for image assignment');
  contains(admin, /saveInternship', \{ id: editingListingId \|\| undefined[\s\S]*result\.record\.id/, 'editing must update the existing listing ID before assigning or replacing its image');
  contains(admin, /imageAssetId !== originalImageAssetId[\s\S]*saveWebsiteImageAssignment/, 'ordinary listing edits must not rewrite an unchanged image assignment');
  contains(admin, /imageAssetId !== originalImageAssetId[\s\S]*removeWebsiteImageAssignment/, 'image removal must remain an explicit image change');
  contains(admin, /imageAssignmentNeedsRetry[\s\S]*Retry image change/, 'partial assignment failures must retain an assignment-only retry for the saved listing');
  contains(admin, /No duplicate listing was created/, 'partial failures must tell administrators the saved listing was retained');
  contains(imageField, /accept="image\/jpeg,image\/png,image\/webp,image\/gif,image\/avif"/, 'the file chooser must advertise supported image formats');
  contains(imageField, /status: 'published'/, 'assets uploaded through a published listing form must be public-ready before assignment publication');
  assert.doesNotMatch(admin, /imageUrl|r2Url|objectKey|data:image\//i, 'listing records must not persist direct or base64 image URLs');
});

test('hard deletion is admin-only, preserves linked records, and directs blocked listings to archive', () => {
  const start = api.indexOf("case 'deleteInternship':");
  const end = api.indexOf("case 'reviewPlacementRequest':", start);
  assert.ok(start >= 0 && end > start, 'the delete route must remain identifiable');
  const deleteRoute = api.slice(start, end);
  contains(deleteRoute, /mustAdmin\(\)/, 'hard deletion must remain administrator-only');
  contains(deleteRoute, /uuid\(payload\.id, 'Listing ID'\)/, 'hard deletion must validate the submitted listing ID');
  contains(deleteRoute, /\.delete\(\)\.eq\('id', listingId\)/, 'hard deletion must target the requested listing only');
  contains(deleteRoute, /error\?\.code === '23503'[\s\S]*LISTING_HAS_DEPENDENCIES[\s\S]*Use Archive/, 'foreign-key blocks must become an actionable conflict rather than a generic invalid-input error');
  contains(deleteRoute, /if \(!data\) fail\(404, 'NOT_FOUND'/, 'invalid or stale IDs must return not found');
  contains(deleteRoute, /await audit\(ctx, 'internship_deleted'/, 'successful deletion must retain its audit event');
  contains(deleteRoute, /return \{ id: listingId \}/, 'successful deletion must return the deleted listing ID');
  contains(dependencySchema, /internship_id uuid not null references public\.internship_listings\(id\) on delete restrict/, 'application and placement references must keep restrictive foreign keys');
  contains(admin, /async function deleteListing[\s\S]*window\.confirm[\s\S]*deleteInternship/, 'the UI must confirm permanent deletion and submit the row ID');
  contains(admin, /async function archiveListing[\s\S]*window\.confirm[\s\S]*status: 'archived'/, 'the safe archive alternative must explain that linked history is preserved');
});

test('only authorized admins may upload, save, publish, or assign internship images; drafts remain private', () => {
  contains(api, /case 'createMediaUpload':[\s\S]*?mustAdmin\(\)/, 'R2 upload signing must stay administrator-only');
  contains(api, /case 'saveInternship':[\s\S]*?mustAdmin\(\)/, 'listing creation and publication must remain administrator-only');
  contains(api, /case 'getAdminWebsiteImageSlots':[\s\S]*?mustAdmin\(\)/, 'assignment reads must stay administrator-only');
  contains(api, /case 'saveWebsiteImageAssignment':[\s\S]*?mustAdmin\(\)/, 'assignment writes must stay administrator-only');
  contains(api, /case 'saveWebsiteImageAssignment':[\s\S]*?select\('id,status,is_public,alt_text,category'\)\.eq\('id', assetId\)\.eq\('storage_state', 'active'\)\.is\('deleted_at', null\)[\s\S]*if \(!asset\) fail\(404/, 'invalid or stale media IDs must be rejected before persistence');
  contains(api, /case 'removeWebsiteImageAssignment':[\s\S]*?mustAdmin\(\)/, 'assignment removal must stay administrator-only');
  contains(api, /case 'saveWebsiteImageAssignment':[\s\S]*error\?\.code === '23514'[\s\S]*MEDIA_ASSET_UNAVAILABLE/, 'any safe-cleanup trigger race must return an image-specific conflict instead of generic invalid input');
  contains(safeCleanupMigration, /RAISE EXCEPTION 'Media asset is no longer available for assignment' USING ERRCODE = '23514'/, 'the image conflict must match the database guard that protects active media assets');
  contains(api, /case 'removeWebsiteImageAssignment':[\s\S]*if \(!data\) return \{ slotKey, removed: false \}/, 'retrying removal after another administrator already removed the assignment must be safe and idempotent');
  contains(api, /internship_listings'\)\.select\('id,title,role,status'\)\.order\('title'\)/, 'admins must be able to retain image assignments for drafts');
  contains(api, /category,folder,caption,alt_text,status,storage_state,created_at'\)\.in\('id', assetIds\)/, 'existing slot assets include storage state for safe editing');
  contains(api, /if \(kind !== 'placement' \|\| status === 'published'\) targetQuery = targetQuery\.eq\('status', state\)/, 'only draft assignments may target unpublished internship records');
  contains(api, /if \(status === 'published' && \(\(asset as Dict\)\.status !== 'published' \|\| \(asset as Dict\)\.is_public !== true\)\)/, 'publication must still require a published public asset');
  contains(api, /\.eq\('status', 'published'\)[\s\S]*activeTargets\.has\(/, 'public delivery must continue to filter drafts and inactive listing targets');
});
