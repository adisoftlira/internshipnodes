import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const api = await readFile(new URL('../src/lib/api.ts', import.meta.url), 'utf8');
const auth = await readFile(new URL('../src/lib/AuthContext.tsx', import.meta.url), 'utf8');
const edge = await readFile(new URL('../supabase/functions/app-api/index.ts', import.meta.url), 'utf8');
const records = await readFile(new URL('../src/lib/usePublishedRecords.ts', import.meta.url), 'utf8');
const settings = await readFile(new URL('../src/lib/usePublishedSiteSettings.ts', import.meta.url), 'utf8');
const siteContent = await readFile(new URL('../src/lib/siteContent.ts', import.meta.url), 'utf8');

function modelRetryStatus(status) {
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

test('read retry policy is limited to transient statuses', () => {
  assert.equal(modelRetryStatus(408), true);
  assert.equal(modelRetryStatus(429), true);
  assert.equal(modelRetryStatus(500), true);
  assert.equal(modelRetryStatus(404), false);
  assert.equal(modelRetryStatus(409), false);
  assert.match(api, /'status' in cause && !isRetryableReadStatus/);
});

test('client has one in-flight key for identical safe reads and excludes mutations from it', () => {
  assert.match(api, /const inFlight = new Map/);
  assert.match(api, /const canDeduplicate = READ_ACTIONS\.has\(action\) && !options\.signal/);
  assert.match(api, /\.finally\(\(\) => \{ if \(canDeduplicate\) inFlight\.delete\(key\); \}\)/);
  assert.doesNotMatch(api, /const canDeduplicate = true/);
  assert.match(api, /const retries = READ_ACTIONS\.has\(action\)/);
});

test('mutations cannot be automatically retried', () => {
  assert.match(api, /const retries = READ_ACTIONS\.has\(action\) \? .* : 0/);
  assert.match(api, /if \(attempt < retries && READ_ACTIONS\.has\(action\)\)/);
});

test('admin dashboard refresh has an explicit bounded timeout and batched enrichment', () => {
  assert.match(api, /timeoutMs\?: number/);
  assert.match(api, /options\.timeoutMs \?\? API_REQUEST_TIMEOUT_MS/);
  assert.match(edge, /const organizationById = new Map/);
  assert.match(edge, /const institutionById = new Map/);
  assert.match(edge, /applicationStudentIds = \[\.\.\.new Set/);
  assert.doesNotMatch(edge, /Promise\.all\(userRows\.map/);
  assert.doesNotMatch(edge, /Promise\.all\(appRows\.map/);
});

test('public cache is limited to anonymous public reads and has an explicit invalidation hook', () => {
  assert.match(api, /const PUBLIC_CACHE_ACTIONS = new Set/);
  assert.match(api, /if \(cacheTtlMs > 0 && !token\)/);
  assert.match(api, /export function clearApiCaches\(\)/);
});

test('auth profile refreshes share one request and focus refresh is throttled', () => {
  assert.match(auth, /const profileRequest = useRef<Promise<WhoAmI> \| null>/);
  assert.match(auth, /if \(!profileRequest\.current\) profileRequest\.current = callApi<WhoAmI>\('whoAmI'/);
  assert.match(auth, /Date\.now\(\) - lastProfileRefresh\.current < 30_000/);
});

test('public effects clean up obsolete requests', () => {
  for (const source of [records, settings, siteContent]) {
    assert.match(source, /new AbortController\(\)/);
    assert.match(source, /controller\.abort\(\)/);
    assert.match(source, /signal: controller\.signal/);
  }
});

test('profile picture cleanup logs are bounded and omit object identifiers', () => {
  const cleanupLogs = edge.split('\n').filter((line) => line.includes("event: 'profile_picture_cleanup_failed'"));
  assert.equal(cleanupLogs.length, 2);
  for (const line of cleanupLogs) {
    assert.match(line, /errorType: safeErrorType\(cause\)/);
    const serializedPayload = line.slice(line.indexOf('JSON.stringify('));
    assert.doesNotMatch(serializedPayload, /String\(cause\)|profileId|objectKey/);
  }
  assert.match(edge, /function safeErrorType\(cause: unknown\): 'error' \| 'non-error'/);
});

test('public insights uses isolate-local cache and in-flight sharing', () => {
  assert.match(edge, /let publicInsightsCache/);
  assert.match(edge, /let publicInsightsInFlight/);
  assert.match(edge, /expiresAt: Date\.now\(\) \+ 5 \* 60_000/);
  assert.match(edge, /if \(publicInsightsCache && publicInsightsCache\.expiresAt > now\)/);
  assert.match(edge, /if \(!publicInsightsInFlight\)/);
});
