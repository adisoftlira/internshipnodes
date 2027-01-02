import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const page = await readFile(new URL('src/components/NotificationBell.tsx', root), 'utf8');
const api = await readFile(new URL('supabase/functions/app-api/index.ts', root), 'utf8');
const migration = await readFile(new URL('supabase/migrations/20261218130000_email_system_foundation.sql', root), 'utf8');

function actionBody(action) {
  const start = api.indexOf(`case '${action}'`);
  assert.notEqual(start, -1, `missing action ${action}`);
  const end = api.indexOf("\n    case '", start + 1);
  return api.slice(start, end < 0 ? undefined : end);
}

test('email preferences use the existing authenticated API actions and render optional categories only', () => {
  assert.match(page, /getMyEmailPreferences/);
  assert.match(page, /updateMyEmailPreference/);
  assert.match(page, /category\.categoryType === 'optional'/);
  assert.match(page, /categoryKey/);
  assert.match(page, /new Map\(/);
  assert.match(page, /key=\{category\.categoryKey\}/);
  assert.doesNotMatch(page, /profileId|userId|role:/);
});

test('email preference updates never trust client identity or role payloads', () => {
  const update = actionBody('updateMyEmailPreference');
  assert.match(update, /payload\.categoryKey/);
  assert.match(update, /payload\.subscribed/);
  assert.doesNotMatch(update, /payload\.(profileId|userId|role)/);
  assert.match(update, /db!\.rpc\('set_my_email_preference'/);
  assert.match(migration, /v_profile_id uuid := auth\.uid\(\)/);
  assert.match(migration, /category_type <> 'optional'/);
  assert.match(migration, /v_role = any\(v_category\.eligible_roles\)/);
});

test('mandatory transactional and security emails are explicitly non-configurable', () => {
  assert.match(page, /Transactional and security emails cannot be disabled/);
  assert.match(page, /Required transactional and security messages/);
  assert.match(migration, /category_type in \('optional', 'transactional', 'security'\)/);
  assert.match(migration, /email_categories_eligible_select[\s\S]*role = any\(email_categories\.eligible_roles\)/);
  assert.match(migration, /email_preferences_owner_select[\s\S]*profile_id = auth\.uid\(\)/);
});

test('preference persistence exposes loading, success, error, and rollback feedback', () => {
  assert.match(page, /Loading email preferences/);
  assert.match(page, /role="status"/);
  assert.match(page, /preference saved/);
  assert.match(page, /This email preference could not be saved/);
  assert.match(page, /const previous = category\.preference\?\.subscribed === true/);
  assert.match(page, /subscribed: previous/);
  assert.match(page, /categoryKey: category\.categoryKey, subscribed/);
});

test('newsletter subscriber separation remains intact', () => {
  assert.match(page, /Optional email updates/);
  assert.doesNotMatch(page, /subscribeWeeklyPlacementEmail/);
  assert.match(migration, /weekly_email_subscriptions/);
  assert.match(migration, /include_newsletter_subscribers boolean not null default false/);
});
