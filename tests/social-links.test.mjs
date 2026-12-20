import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = fileURLToPath(new URL('../', import.meta.url));
const settings = readFileSync(join(root, 'src/lib/siteSettings.ts'), 'utf8');
const admin = readFileSync(join(root, 'src/pages/AdminPage.tsx'), 'utf8');
const shell = readFileSync(join(root, 'src/components/AppShell.tsx'), 'utf8');
const styles = readFileSync(join(root, 'src/styles.css'), 'utf8');
const api = readFileSync(join(root, 'supabase/functions/app-api/index.ts'), 'utf8');

test('social settings share supported-platform and HTTPS URL validation', () => {
  assert.match(settings, /export function isSupportedSocialPlatform/);
  assert.match(settings, /github/);
  assert.match(settings, /SocialPlacement/);
  assert.match(settings, /export function isValidSocialUrl/);
  assert.match(settings, /url\.protocol === 'https:'/);
  assert.match(settings, /export function validateSocialLinks/);
  assert.match(api, /Social links must use HTTPS/);
  assert.doesNotMatch(settings, /typeof link\.label !== 'string'/);
  assert.match(settings, /may only be configured once|duplicated/);
  assert.match(api, /seenPlatforms/);
  assert.match(api, /Protected feature/);
  assert.match(api, /linkPlacements/);
});

test('admin workflow supports add, edit, save, and remove with actionable validation', () => {
  assert.match(admin, /const addSocialLink = \(\) => updateSocialLinks/);
  assert.match(admin, /onChange=\{\(event\) => updateSocialLinks/);
  assert.match(admin, /Save site settings/);
  assert.match(admin, /Feature management/);
  assert.match(admin, /Placements/);
  assert.match(admin, /variant="danger" onClick=\{\(\) => updateSocialLinks\(socialLinks\.filter/);
  assert.match(admin, /validateSocialLinks/);
  assert.match(admin, /url: ''/);
  assert.match(admin, /Destination URL/);
  assert.match(admin, /Site settings publication status/);
  assert.match(admin, /Published \(public\)/);
  assert.doesNotMatch(admin, /<label>Label<input/);
});

test('administrator publication choice reaches the save RPC and public retrieval reads published data', () => {
  assert.match(admin, /updateWhatsAppSetting\('status', event\.target\.value\)/);
  assert.match(api, /case 'saveSiteSettings'/);
  assert.match(api, /p_status: status/);
  assert.match(api, /case 'getPublicSiteSettings'/);
  assert.match(api, /\.eq\('status', 'published'\)/);
  assert.match(api, /settings: data\?\.data \?\? null/);
});

test('public social display is icon-only, filtered, accessible, and opens safely', () => {
  assert.match(shell, /footerSocialLinks = .*settings\.socialLinks\.filter/);
  assert.match(shell, /target="_blank" rel="noopener noreferrer"/);
  assert.match(shell, /aria-label=\{socialPlatformLabels\[item\.platform\]\}/);
  assert.doesNotMatch(shell, /title=\{item\.label/);
  assert.doesNotMatch(shell, /<SocialMark platform=\{item\.platform\} \/><span>\{item\.label\}<\/span>/);
  assert.match(styles, /\.site-footer__social a:focus-visible/);
  assert.match(styles, /width: 40px; height: 40px/);
});
