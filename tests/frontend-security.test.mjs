import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const repositoryRoot = fileURLToPath(new URL('../', import.meta.url));
const assetsDirectory = join(repositoryRoot, 'dist/assets');
const javascriptFiles = readdirSync(assetsDirectory).filter((file) => file.endsWith('.js'));
const browserBundle = javascriptFiles.map((file) => readFileSync(join(assetsDirectory, file), 'utf8')).join('\n');


test('the Phase 1 Edge Function remains a deployable placeholder', () => {
  const edgeFunction = join(repositoryRoot, 'supabase/functions/app-api/index.ts');
  assert.equal(existsSync(edgeFunction), true);
  assert.match(readFileSync(edgeFunction, 'utf8'), /BACKEND_RESET_IN_PROGRESS/);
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
