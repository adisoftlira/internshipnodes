import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');
const [institutionDashboard, hostDashboard, ticket, placementDetail, logbook, institutionConfiguration, organizationDashboard, api] = await Promise.all([
  read('src/pages/InstitutionDashboardPage.tsx'),
  read('src/pages/OrganizationDashboardPage.tsx'),
  read('src/components/placements/placement-ticket.tsx'),
  read('src/pages/PlacementExtensions.tsx'),
  read('src/pages/ConnectedLogbook.tsx'),
  read('src/pages/InstitutionConfigurationPage.tsx'),
  read('src/pages/OrganizationDashboardPage.tsx'),
  read('supabase/functions/app-api/index.ts'),
]);

test('institution notifications consume the endpoint response that actually exists', () => {
  assert.match(api, /case 'getMyNotifications':[\s\S]*return \{ records:/);
  assert.match(institutionDashboard, /type NotificationResponse = \{ records: Notification\[\] \}/);
  assert.match(institutionDashboard, /Promise<NotificationResponse>/);
  assert.match(institutionDashboard, /notificationResult\.records\.slice\(0, 5\)/);
  assert.doesNotMatch(institutionDashboard, /notificationResult\.notifications/);
});

test('host placement requests preserve the API newest-first order and real dates', () => {
  assert.match(api, /case 'getMyPlacementRequests':[\s\S]*order\('created_at', \{ ascending: false \}\)/);
  assert.match(hostDashboard, /createdAt\?: string \| null/);
  assert.match(hostDashboard, /sortableDate\(b\.createdAt \?\? null\) - sortableDate\(a\.createdAt \?\? null\)/);
  assert.doesNotMatch(hostDashboard, /b\.id\.localeCompare\(a\.id\)/);
  assert.match(hostDashboard, /Start \{formatDate\(item\.expectedStartDate\)\} · deadline \{formatDate\(item\.applicationDeadline\)\}/);
});

test('placement surfaces consistently identify the host organisation, not the institution', () => {
  assert.match(ticket, /export const listingOrg = \(item: PlacementListing\) => item\.host \|\| item\.institution \|\| 'Host organisation'/);
  assert.match(placementDetail, /const orgName = record\.host \|\| record\.institution \|\| 'Host organisation'/);
  assert.doesNotMatch(ticket, /item\.institution \|\| item\.host/);
  assert.doesNotMatch(placementDetail, /record\.institution \|\| record\.host/);
  assert.match(ticket, /calendarDaysUntil\(placement\.applicationDeadline\)/);
  assert.match(placementDetail, /calendarDaysUntil\(record\.applicationDeadline\)/);
});

test('duplicate applications recover the real owner-scoped record instead of fabricating an ID', () => {
  assert.match(placementDetail, /if \(\/already applied\/i\.test\(message\)\)/);
  assert.match(placementDetail, /callApi<\{ applications: DashboardApplication\[\] \}>\('getMyDashboard'\)/);
  assert.match(placementDetail, /dashboard\.applications\.find\(\(item\) => item\.internshipId === record\.id\)/);
  assert.match(placementDetail, /if \(existing\) setApplication\(existing\)/);
  assert.doesNotMatch(placementDetail, /id: `\$\{user\.id\}_\$\{record\.id\}`/);
});

test('weekly logbook entries receive the review history the UI renders', () => {
  assert.match(logbook, /reviewHistory\.length > 0/);
  assert.match(api, /from\('logbook_reviews'\)\.select\('id,entry_id,reviewer_id,decision,note,created_at'\)/);
  assert.match(api, /reviewHistoryByEntry\.get\(String\(entry\.id\)\) \?\? \[\]/);
  assert.match(api, /reviewerName: reviewerNameById\.get\(String\(review\.reviewer_id\)\)/);
});

test('coordinator institution profile saves omit fields their role cannot edit', () => {
  assert.match(api, /const isAdmin = actor!\.profile\.role === 'institutionAdmin' \|\| actor!\.profile\.role === 'platformAdmin'/);
  assert.match(api, /\.\.\.\(isAdmin \? \['name', 'type', 'industry', 'town', 'region', 'accreditationDetails'\] : \[\]\)/);
  assert.match(institutionConfiguration, /profile\?\.role === 'universityCoordinator' \? coordinatorFields : Object\.keys\(institutionDraft\)/);
  assert.match(institutionConfiguration, /Object\.fromEntries\(editableFields\.map\(\(key\) => \[key, institutionDraft\[key\] \?\? ''\]\)\)/);
});

test('profile saves keep the media URLs that the update response omits', () => {
  assert.match(organizationDashboard, /logoUrl: result\.organization\.logoUrl \?\? current\?\.logoUrl \?\? null/);
  assert.match(organizationDashboard, /coverUrl: result\.organization\.coverUrl \?\? current\?\.coverUrl \?\? null/);
  assert.match(institutionConfiguration, /logoUrl: result\.institution\.logoUrl \?\? current\?\.logoUrl \?\? null/);
  assert.match(institutionConfiguration, /coverUrl: result\.institution\.coverUrl \?\? current\?\.coverUrl \?\? null/);
});
