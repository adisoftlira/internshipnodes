import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const repositoryRoot = fileURLToPath(new URL('../', import.meta.url));
const protectedAdminSource = readFileSync(join(repositoryRoot, 'supabase/functions/_shared/authLogic.ts'), 'utf8');
const protectedIdentities = [...protectedAdminSource.matchAll(/["']([^"']+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})["']/g)].map((match) => match[1]);
const assetsDirectory = join(repositoryRoot, 'dist/assets');
const javascriptFiles = readdirSync(assetsDirectory).filter((file) => file.endsWith('.js'));
const browserBundle = javascriptFiles.map((file) => readFileSync(join(assetsDirectory, file), 'utf8')).join('\n');

test('protected administrator identities are not embedded in browser JavaScript', () => {
  assert.ok(protectedIdentities.length > 0, 'expected server-side protected administrator identities to be present');
  assert.ok(javascriptFiles.length > 0, 'expected a built browser JavaScript bundle');
  for (const identity of protectedIdentities) {
    assert.equal(browserBundle.includes(identity), false, 'a protected administrator identity was found in the browser bundle');
  }
});

test('server-only credential markers are not embedded in browser JavaScript', () => {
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
