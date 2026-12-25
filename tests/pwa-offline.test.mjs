import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');
const [
  manifestSource,
  serviceWorker,
  indexHtml,
  main,
  api,
  offlineConfig,
  offlineDb,
  offline,
  offlineContext,
  authContext,
  pwa,
  firebase,
  pwaStatus,
  installButton,
  cvEditor,
  profilePage,
  saveButton,
  savedPlacements,
] = await Promise.all([
  read('public/manifest.webmanifest'),
  read('public/sw.js'),
  read('index.html'),
  read('src/main.tsx'),
  read('src/lib/api.ts'),
  read('src/lib/offlineConfig.ts'),
  read('src/lib/offlineDb.ts'),
  read('src/lib/offline.ts'),
  read('src/lib/OfflineContext.tsx'),
  read('src/lib/AuthContext.tsx'),
  read('src/lib/pwa.ts'),
  read('firebase.json'),
  read('src/components/pwa/PwaStatus.tsx'),
  read('src/components/pwa/InstallAppButton.tsx'),
  read('src/components/CvDocumentEditor.tsx'),
  read('src/pages/ProfilePage.tsx'),
  read('src/components/placements/save-button.tsx'),
  read('src/pages/StudentPages.tsx'),
]);

const manifest = JSON.parse(manifestSource);

test('the web app manifest is installable and its declared icons exist', async () => {
  assert.equal(manifest.name, 'InternshipNode Uganda');
  assert.equal(manifest.short_name, 'InternshipNode');
  assert.equal(manifest.start_url, '/?source=pwa');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.id, '/');
  assert.match(manifest.theme_color, /^#[0-9a-f]{6}$/i);
  assert.match(manifest.background_color, /^#[0-9a-f]{6}$/i);

  const icons = new Map(manifest.icons.map((icon) => [`${icon.sizes}:${icon.purpose}`, icon]));
  for (const size of ['192x192', '512x512']) assert.ok(icons.has(`${size}:any`), `missing ${size} any-purpose icon`);
  assert.ok(icons.has('512x512:maskable'), 'missing maskable 512 icon');
  for (const icon of manifest.icons) {
    assert.ok(icon.src.startsWith('/'), `icon ${icon.src} must be root-relative`);
    assert.equal(icon.type, 'image/png');
    await access(new URL(`public${icon.src}`, root));
  }
  for (const shortcut of manifest.shortcuts ?? []) assert.ok(shortcut.url.startsWith('/'), 'shortcut URLs must stay in scope');
});

test('the document advertises the manifest, Apple installation metadata and theme colour', () => {
  assert.match(indexHtml, /<link rel="manifest" href="\/manifest\.webmanifest" \/>/);
  assert.match(indexHtml, /<link rel="apple-touch-icon" href="\/icons\/apple-touch-icon\.png" \/>/);
  assert.match(indexHtml, /<meta name="theme-color" content="#f7f6f3" \/>/);
  assert.match(indexHtml, /apple-mobile-web-app-capable/);
  assert.match(main, /registerServiceWorker\(\)/);
  assert.match(pwa, /import\.meta\.env\.PROD/);
  assert.match(pwa, /navigator\.serviceWorker\.register\('\/sw\.js', \{ scope: '\/' \}\)/);
});

test('the service worker precaches the shell and never caches authenticated Supabase traffic', () => {
  assert.match(serviceWorker, /const VERSION = '/);
  assert.match(serviceWorker, /const APP_SHELL = \[/);
  assert.match(serviceWorker, /'\/offline\.html'/);
  assert.match(serviceWorker, /'\/manifest\.webmanifest'/);
  assert.match(serviceWorker, /PRIVATE_PATH = \/\^\\\/\(functions\|rest\|auth\|storage\|realtime\)/);
  assert.match(serviceWorker, /url\.hostname\.endsWith\('\.supabase\.co'\)/);
  assert.match(serviceWorker, /request\.method !== 'GET'/);
  assert.match(serviceWorker, /request\.mode === 'navigate'/);
  assert.match(serviceWorker, /networkFirstNavigation/);
  assert.match(serviceWorker, /caches\.match\('\/offline\.html'\)/);
  assert.match(serviceWorker, /path !== '\/offline\.html'/);
  assert.match(serviceWorker, /caches\.delete\(key\)/);
  assert.match(serviceWorker, /self\.clients\.claim\(\)/);
  assert.doesNotMatch(serviceWorker, /localStorage|sessionStorage|Authorization/);
});

test('service-worker updates wait for user action and background sync has a foreground path', () => {
  assert.match(serviceWorker, /if \(!self\.registration\.active\) await self\.skipWaiting\(\)/);
  assert.match(serviceWorker, /event\.data\.type === 'SKIP_WAITING'/);
  assert.match(serviceWorker, /self\.addEventListener\('sync'/);
  assert.match(serviceWorker, /internshipnode-sync/);
  assert.match(pwa, /registration\.waiting && navigator\.serviceWorker\.controller/);
  assert.match(pwa, /controllerchange/);
  assert.match(pwa, /waiting\.postMessage\(\{ type: 'SKIP_WAITING' \}\)/);
  assert.match(pwa, /setTimeout\(reload, 2000\)/);
  assert.match(offline, /registerBackgroundSync/);
  assert.match(offline, /if \(!sync\) return false/);
  assert.match(offlineContext, /window\.addEventListener\('online'/);
  assert.match(offlineContext, /setInterval\(\(\) => \{ void syncNow\(\); \}, 60_000\)/);
});

test('offline reads are allowlisted and every other action fails closed with a clear message', () => {
  for (const action of ['getPublicInternshipListings', 'getPublicOrganizations', 'getPublicStudentDirectory', 'whoAmI', 'getMyDashboard', 'getMySavedPlacements', 'getMyCvDocuments', 'getMyCvDocument', 'getMyNotifications']) {
    assert.match(offlineConfig, new RegExp(`'${action}'`), `${action} must be available offline`);
  }
  assert.match(api, /if \(isOffline\(\) && !READ_ACTIONS\.has\(action\)\) throw new OfflineActionError\(\)/);
  assert.match(api, /if \(isOffline\(\) && !offlineCacheable\) throw new OfflineDataUnavailableError\(\)/);
  assert.match(offlineConfig, /class OfflineActionError/);
  assert.match(offlineConfig, /class OfflineDataUnavailableError/);
  assert.match(offlineConfig, /needs an internet connection, so it has not been submitted/);
  assert.match(api, /if \(offlineCacheable && isNetworkFailure\(cause\)\)/);
  assert.match(api, /return cached\.data as T/);
  assert.match(api, /OFFLINE_CACHE_ACTIONS\.has\(action\)/);
});

test('only reversible edits enter the offline queue; submissions and account actions never do', () => {
  assert.match(offlineConfig, /OFFLINE_QUEUE_ACTIONS = new Set\(\['saveMyPlacement', 'removeMySavedPlacement', 'updateMyCvDocumentContent'\]\)/);
  assert.match(offlineDb, /if \(!OFFLINE_QUEUE_ACTIONS\.has\(record\.action\)\) throw new Error/);
  for (const forbidden of ['submitApplication', 'submitEnquiry', 'createStudentServiceRequest', 'updateMyProfile', 'createProfileUpload', 'completeProfileUpload']) {
    assert.doesNotMatch(offlineConfig, new RegExp(`'${forbidden}'`), `${forbidden} must not be queued offline`);
  }
  assert.match(saveButton, /savePlacement/);
  assert.match(savedPlacements, /savePlacement/);
  assert.match(cvEditor, /action: 'updateMyCvDocumentContent'/);
  assert.match(cvEditor, /expectedUpdatedAt/);
  assert.match(profilePage, /saveDraft\('profile'/);
  assert.match(profilePage, /saveDraftRef\.current\('profile'/);
});

test('temporary server failures stay visible instead of being queued as offline edits', () => {
  assert.match(offlineConfig, /export function isQueueableFailure/);
  assert.match(offlineConfig, /status === 0 \|\| status === 408 \|\| status === 425 \|\| status === 429/);
  assert.match(cvEditor, /import \{ isQueueableFailure \} from '\.\.\/lib\/offlineConfig'/);
  assert.match(cvEditor, /if \(isQueueableFailure\(cause\) && accountId !== 'public'\)/);
  assert.doesNotMatch(cvEditor, /isNetworkFailure\(cause\) && accountId/);
  assert.match(offline, /if \(!isQueueableFailure\(cause\)\) throw cause/);
});

test('offline records are account scoped in IndexedDB and cleared on sign-out', () => {
  assert.match(offlineDb, /const DB_NAME = 'internshipnode-offline'/);
  for (const store of ['cache', 'drafts', 'queue', 'meta']) assert.match(offlineDb, new RegExp(`'${store}'`));
  assert.match(offlineDb, /store\.createIndex\('account', 'accountId'\)/);
  assert.match(offlineDb, /function offlineCacheKey\(accountId: string, action: string/);
  assert.match(offlineDb, /function offlineDraftKey\(accountId: string, kind: string, entityId: string\)/);
  assert.match(offlineDb, /async function enqueueOfflineMutation[\s\S]*key = `\$\{record\.accountId\}:\$\{record\.entityKey\}`/);
  assert.match(offlineDb, /export async function clearPrivateOfflineData/);
  assert.match(offlineDb, /if \(!accountId \|\| accountId === 'public'\) return/);
  assert.match(offlineDb, /export async function purgeOtherAccountData/);
  assert.match(offlineDb, /accountId !== 'public' && accountId !== activeAccountId/);
  assert.match(authContext, /event === 'SIGNED_OUT' && previousUserId\.current[\s\S]*clearPrivateOfflineData\(previousUserId\.current\)/);
  assert.match(authContext, /if \(departingUserId\) await clearPrivateOfflineData\(departingUserId\)/);
  assert.match(offlineContext, /if \(oldAccount !== 'public' && accountId !== 'public'\) void clearPrivateDataForAccount\(oldAccount\)/);
  assert.match(offlineContext, /if \(accountId !== 'public'\) void purgeOtherAccountData\(accountId\)/);
  assert.match(offlineContext, /setDataStates\(\{\}\);\s*setLastSync\(null\);/);
  assert.doesNotMatch(offlineDb, /localStorage/);
});

test('queued edits sync with duplicate prevention, conflict preservation and explicit resolution', () => {
  assert.match(offlineDb, /const existing = database \? await getQueueRecord\(key\) : null/);
  assert.match(offlineDb, /createdAt: existing\?\.createdAt \?\? Date\.now\(\)/);
  assert.match(offlineDb, /status: 'pending'/);
  assert.match(offline, /const pending = queue\.filter\(\(item\) => item\.status === 'pending'\)/);
  assert.match(offline, /if \(status === 409\)/);
  assert.match(offline, /status: 'conflict'/);
  assert.match(offline, /dispatchWindowEvent\('offline:conflict'/);
  assert.match(offline, /status === 401/);
  assert.match(offline, /break;/);
  assert.match(offline, /dispatchWindowEvent\('offline:queue-failed'/);
  assert.match(offline, /removeOfflineQueueRecord\(item\.key\)/);
  assert.match(offline, /dispatchWindowEvent\('offline:sync-result'/);
  assert.match(offlineContext, /discardQueuedChange\(accountId, entityKey\)/);
  assert.match(cvEditor, /Use server version/);
  assert.match(cvEditor, /discardChange\(`cv:\$\{document\.id\}`\)/);
  assert.match(cvEditor, /await discardChange\(`cv:\$\{document\.id\}`\)[\s\S]*dirtyRef\.current = false/);
  assert.match(cvEditor, /else void drainRef\.current\(\)/);
  assert.match(pwaStatus, /Nothing has been overwritten silently/);
});

test('the offline indicator distinguishes cached, queued, failed and connected states', () => {
  for (const label of ['Offline', 'Syncing…', 'to sync', 'needs', 'Online']) assert.match(pwaStatus, new RegExp(label.replace('…', '…')));
  assert.match(pwaStatus, /needsAttention \? conflictLabel : pending > 0/);
  assert.match(pwaStatus, /attention/);
  assert.match(pwaStatus, /Last sync/);
  assert.match(pwaStatus, /Sync now/);
  assert.match(pwaStatus, /Saved placements/);
  assert.match(pwaStatus, /Offline data is isolated to this account and removed when you sign out/);
  assert.match(installButton, /Install InternshipNode app/);
  assert.match(installButton, /Add to Home Screen/);
  assert.match(pwa, /INSTALL_DISMISS_DAYS = 14/);
  assert.match(pwa, /localStorage\.setItem\(INSTALL_DISMISSED_KEY/);
});

test('production hosting serves the manifest and service worker with safe headers', () => {
  assert.match(firebase, /"source": "\/sw\.js"/);
  assert.match(firebase, /"key": "Service-Worker-Allowed",\s*"value": "\/"/);
  assert.match(firebase, /"source": "\/manifest\.webmanifest"/);
  assert.match(firebase, /application\/manifest\+json/);
  assert.match(firebase, /worker-src 'self' blob:/);
  assert.match(firebase, /manifest-src 'self'/);
  assert.match(firebase, /connect-src 'self' https:\/\/stgxmbocnxpchndpdutr\.supabase\.co/);
});
