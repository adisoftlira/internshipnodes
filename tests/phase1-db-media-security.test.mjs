import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const migration = await readFile(new URL('supabase/migrations/20261216190000_phase1_db_media_security_hardening.sql', root), 'utf8');
const api = await readFile(new URL('supabase/functions/app-api/index.ts', root), 'utf8');
const lifecycle = await readFile(new URL('supabase/functions/app-api/media-lifecycle.ts', root), 'utf8');

test('tenant media updates repeat the tenant predicate in WITH CHECK', () => {
  assert.match(migration, /organization_media_owner_update[\s\S]*?using \([\s\S]*?p\.organization_id = organization_media\.organization_id[\s\S]*?with check \([\s\S]*?p\.organization_id = organization_media\.organization_id/i);
  assert.match(migration, /institution_media_manager_update[\s\S]*?using \([\s\S]*?p\.institution_id = institution_media\.institution_id[\s\S]*?with check \([\s\S]*?p\.institution_id = institution_media\.institution_id/i);
  assert.doesNotMatch(migration, /with check \(true\)/i);
});

test('audited metadata tables lose direct client writes but retain RLS-scoped reads', () => {
  assert.match(migration, /revoke insert, update, delete, truncate on table[\s\S]*?organization_media[\s\S]*?media_assets[\s\S]*?from anon, authenticated/i);
  assert.match(migration, /keep[\s\S]*?SELECT grants/i);
  assert.doesNotMatch(migration, /revoke select[\s\S]*?organization_media/i);
});

test('private file policies bind rows to private key prefixes and CV-only host reads', () => {
  assert.match(migration, /kind = 'cv'[\s\S]*?p\.supervisor_id = auth\.uid\(\)/i);
  assert.match(migration, /profile_id = auth\.uid\(\)[\s\S]*?object_key ~ \('\^profiles\/'/i);
  assert.match(migration, /e\.student_id = auth\.uid\(\)[\s\S]*?object_key ~ \('\^logbook\/'/i);
});

test('institution manager checks enforce active platform-admin status', () => {
  assert.match(api, /const mustInstitutionManager = \(\) =>[\s\S]*?if \(actor\.profile\.role === 'platformAdmin'\) \{ admin\(actor\); return; \}/);
});

test('managed media lifecycle accepts supported video containers but rejects private and unsupported keys', () => {
  assert.match(lifecycle, /avif\|mp4\|webm/);
  assert.match(lifecycle, /media\/\$\{UUID\}\/\$\{UUID\}\/\$\{UUID\}/);
  assert.doesNotMatch(lifecycle, /profiles\/|logbook\//);
});
