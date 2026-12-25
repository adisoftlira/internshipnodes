import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const root = fileURLToPath(new URL('../', import.meta.url));
function fileURLToPath(url) { return decodeURIComponent(new URL(url).pathname); }
const settings = readFileSync(join(root, 'src/lib/siteSettings.ts'), 'utf8');
const admin = readFileSync(join(root, 'src/pages/AdminPage.tsx'), 'utf8');
const shell = readFileSync(join(root, 'src/components/AppShell.tsx'), 'utf8');
const home = readFileSync(join(root, 'src/pages/HomePage.tsx'), 'utf8');
const api = readFileSync(join(root, 'supabase/functions/app-api/index.ts'), 'utf8');
const migration = readFileSync(join(root, 'supabase/migrations/20261220110000_phase10_management_centre_settings.sql'), 'utf8');

test('management centre has a reusable versioned feature registry with protected defaults', () => {
  assert.match(settings, /export type SiteFeature/);
  assert.match(settings, /publicSocialLinks/);
  assert.match(settings, /authentication.*protected: true/);
  assert.match(admin, /function renderFeatureManagement/);
  assert.match(admin, /Feature management/);
  assert.match(api, /Protected feature/);
});

test('social management supports GitHub, placement, ordering and visibility', () => {
  assert.match(settings, /github/);
  assert.match(settings, /SocialPlacement/);
  assert.match(admin, /multiple value=\{item\.placements/);
  assert.match(admin, /type="number" min="0" max="999"/);
  assert.match(admin, /checked=\{item\.enabled !== false\}/);
  assert.match(api, /linkPlacements/);
  assert.match(api, /order, placements/);
});

test('public site consumes published feature flags and keeps social labels accessible but visually icon-only', () => {
  assert.match(shell, /isSiteFeatureEnabled\(settings, 'publicSocialLinks'\)/);
  assert.match(shell, /aria-label=\{socialPlatformLabels\[item\.platform(?: as keyof typeof socialPlatformLabels)?\]\}/);
  assert.doesNotMatch(shell, /<SocialMark platform=\{item\.platform\} \/><span>/);
  assert.match(home, /isSiteFeatureEnabled\(settings, ["']homeAnnouncements["']\)/);
  assert.match(home, /isSiteFeatureEnabled\(settings, ["']newsletterSignup["']\)/);
});

test('forward-only migration preserves the existing audited settings write path and closes direct API writes', () => {
  assert.match(migration, /comment on table public\.site_settings/);
  assert.match(migration, /revoke insert, update, delete on public\.site_settings from anon, authenticated/);
  assert.match(api, /admin_save_site_settings/);
  assert.match(api, /await audit\(ctx, 'site_page_saved'/);
});
