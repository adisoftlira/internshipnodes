import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const repositoryRoot = fileURLToPath(new URL('../', import.meta.url));
const assetsDirectory = join(repositoryRoot, 'dist/assets');
const javascriptFiles = readdirSync(assetsDirectory).filter((file) => file.endsWith('.js'));
const browserBundle = javascriptFiles.map((file) => readFileSync(join(assetsDirectory, file), 'utf8')).join('\n');
const edgeFunction = readFileSync(join(repositoryRoot, 'supabase/functions/app-api/index.ts'), 'utf8');

test('the app-api function implements authenticated routing instead of the Phase 1 placeholder', () => {
  assert.match(edgeFunction, /Deno\.serve\(handle\)/);
  assert.match(edgeFunction, /auth\.getUser\(token\)/);
  assert.match(edgeFunction, /case 'submitApplication'/);
  assert.doesNotMatch(edgeFunction, /BACKEND_RESET_IN_PROGRESS/);
});

test('server-only credential markers are not embedded in browser JavaScript', () => {
  assert.ok(javascriptFiles.length > 0, 'expected a built browser JavaScript bundle');
  for (const marker of [
    'SUPABASE_SERVICE_ROLE_KEY',
    'SUPABASE_SECRET_KEYS',
    'FIREBASE_SERVICE_ACCOUNT_JSON',
    'FIREBASE_PRIVATE_KEY',
    'service_role',
  ]) {
    assert.equal(browserBundle.includes(marker), false, `server-only marker ${marker} was found in the browser bundle`);
  }
});
