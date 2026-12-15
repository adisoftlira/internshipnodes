import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { calendarDayOfMonth, calendarDaysUntil, calendarMonthKey, formatCalendarDate } from '../src/lib/calendarDate.js';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');
const [admin, imageField, api, listingPage, detailsPage, viewMigration, initialSchema, apiClient] = await Promise.all([
  read('src/pages/AdminPage.tsx'),
  read('src/pages/AdminInternshipImageField.tsx'),
  read('supabase/functions/app-api/index.ts'),
  read('src/pages/InternshipsPage.tsx'),
  read('src/pages/PlacementExtensions.tsx'),
  read('supabase/migrations/20261214160000_public_website_image_assignments.sql'),
  read('supabase/migrations/20261208230000_initial_application_schema.sql'),
  read('src/lib/api.ts'),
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
  contains(listingPage, /formatCalendarDate\(value, 'en-UG', 'medium'\)/, 'listing dates must use date-only formatting');
  contains(detailsPage, /expectedStartDate\?: string \| null/, 'detail type must include the public expected start date');
  contains(detailsPage, /Application deadline<\/b>\{dateLabel\(record\.applicationDeadline\)\}/, 'details must label the application deadline clearly');
  contains(detailsPage, /Expected start<\/b>\{dateLabel\(record\.expectedStartDate\)\}/, 'details must show expected start separately');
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
  contains(imageField, /accept="image\/jpeg,image\/png,image\/webp,image\/gif,image\/avif"/, 'the file chooser must advertise supported image formats');
  contains(imageField, /status: 'published'/, 'assets uploaded through a published listing form must be public-ready before assignment publication');
  assert.doesNotMatch(admin, /imageUrl|r2Url|objectKey|data:image\//i, 'listing records must not persist direct or base64 image URLs');
});

test('only authorized admins may upload, save, publish, or assign internship images; drafts remain private', () => {
  contains(api, /case 'createMediaUpload':[\s\S]*?mustAdmin\(\)/, 'R2 upload signing must stay administrator-only');
  contains(api, /case 'saveInternship':[\s\S]*?mustAdmin\(\)/, 'listing creation and publication must remain administrator-only');
  contains(api, /case 'getAdminWebsiteImageSlots':[\s\S]*?mustAdmin\(\)/, 'assignment reads must stay administrator-only');
  contains(api, /case 'saveWebsiteImageAssignment':[\s\S]*?mustAdmin\(\)/, 'assignment writes must stay administrator-only');
  contains(api, /case 'removeWebsiteImageAssignment':[\s\S]*?mustAdmin\(\)/, 'assignment removal must stay administrator-only');
  contains(api, /internship_listings'\)\.select\('id,title,role,status'\)\.order\('title'\)/, 'admins must be able to retain image assignments for drafts');
  contains(api, /category,folder,caption,alt_text,status,storage_state,created_at'\)\.in\('id', assetIds\)/, 'existing slot assets include storage state for safe editing');
  contains(api, /if \(kind !== 'placement' \|\| status === 'published'\) targetQuery = targetQuery\.eq\('status', state\)/, 'only draft assignments may target unpublished internship records');
  contains(api, /if \(status === 'published' && \(\(asset as Dict\)\.status !== 'published' \|\| \(asset as Dict\)\.is_public !== true\)\)/, 'publication must still require a published public asset');
  contains(api, /\.eq\('status', 'published'\)[\s\S]*activeTargets\.has\(/, 'public delivery must continue to filter drafts and inactive listing targets');
});
