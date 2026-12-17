import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const migration = await readFile(new URL('supabase/migrations/20261218130000_email_system_foundation.sql', root), 'utf8');
const api = await readFile(new URL('supabase/functions/app-api/index.ts', root), 'utf8');
const page = await readFile(new URL('src/pages/HomePage.tsx', root), 'utf8');
const migrationWorkflow = await readFile(new URL('.github/workflows/apply-supabase-migrations.yml', root), 'utf8');
const verifier = await readFile(new URL('scripts/verify-production-schema.sh', root), 'utf8');
const docs = await readFile(new URL('supabase/functions/README.md', root), 'utf8');

function actionBody(action) {
  const start = api.indexOf(`case '${action}'`);
  assert.notEqual(start, -1, `missing action ${action}`);
  const next = api.indexOf("\n    case '", start + 1);
  return api.slice(start, next < 0 ? undefined : next);
}

test('email foundation adds role-eligible optional categories and non-optional mandatory classes', () => {
  assert.match(migration, /create table public\.email_categories/);
  assert.match(migration, /category_type text not null check \(category_type in \('optional', 'transactional', 'security'\)\)/);
  assert.match(migration, /eligible_roles text\[\] not null/);
  assert.match(migration, /'account_transactional'.*'transactional'/s);
  assert.match(migration, /'account_security'.*'security'/s);
  assert.match(migration, /create table public\.email_preferences/);
  assert.match(migration, /email_preferences_opt_in_requires_consent_check/);
  assert.match(migration, /category_type <> 'optional'/);
  assert.match(migration, /email_categories_eligible_select/);
  assert.match(migration, /email_preferences_owner_select[\s\S]*profile_id = auth\.uid\(\)/);
});

test('preference updates derive identity from auth.uid and cannot toggle mandatory categories', () => {
  const rpc = migration.slice(migration.indexOf('create or replace function public.set_my_email_preference'), migration.indexOf('revoke all on function public.set_my_email_preference'));
  assert.match(rpc, /v_profile_id uuid := auth\.uid\(\)/);
  assert.doesNotMatch(rpc, /p_profile_id|p_user_id|p_role/);
  assert.match(rpc, /v_category\.category_type <> 'optional'/);
  assert.match(rpc, /v_role = any\(v_category\.eligible_roles\)/);
  assert.match(migration, /revoke all on function public\.set_my_email_preference\(text, boolean, text, text\) from public, anon/);
  assert.match(migration, /grant execute on function public\.set_my_email_preference\(text, boolean, text, text\) to authenticated/);
  assert.match(api, /case 'getMyEmailPreferences'/);
  assert.match(api, /case 'updateMyEmailPreference'/);
  assert.match(actionBody('updateMyEmailPreference'), /db!\.rpc\('set_my_email_preference'/);
  assert.doesNotMatch(actionBody('updateMyEmailPreference'), /payload\.(profileId|userId|role)/);
});

test('newsletter consent and double opt-in preserve legacy history without auto-confirming it', () => {
  assert.match(migration, /double_opt_in_status text not null default 'legacy_unverified'/);
  assert.match(migration, /'pending_confirmation', 'active', 'unsubscribed', 'suppressed'/);
  assert.match(migration, /consent_at timestamptz/);
  assert.match(migration, /confirmation_token_hash text/);
  assert.match(migration, /unsubscribe_token_hash text/);
  assert.match(migration, /create table public\.newsletter_subscription_events/);
  assert.match(migration, /create table public\.email_suppressions/);
  assert.match(migration, /drop policy if exists subscriptions_public_insert/);
  assert.match(migration, /revoke all privileges on public\.weekly_email_subscriptions from public, anon, authenticated/);
  assert.match(migration, /newsletter_subscription_events_admin_select[\s\S]*public\.is_platform_admin\(\)/);
  assert.match(migration, /email_suppressions_admin_select[\s\S]*public\.is_platform_admin\(\)/);
  assert.doesNotMatch(migration, /create policy .*weekly_email_subscriptions for insert to anon/i);
  assert.match(actionBody('subscribeWeeklyPlacementEmail'), /status: 'pending_confirmation'/);
  assert.match(actionBody('subscribeWeeklyPlacementEmail'), /double_opt_in_status: 'pending_confirmation'/);
  assert.match(actionBody('subscribeWeeklyPlacementEmail'), /consent_at: nowIso/);
  assert.doesNotMatch(actionBody('subscribeWeeklyPlacementEmail'), /confirmed_at:\s*nowIso/);
  assert.match(actionBody('confirmWeeklyPlacementEmail'), /sha256Hex\(token\)/);
  assert.match(actionBody('confirmWeeklyPlacementEmail'), /status: 'active'.*double_opt_in_status: 'confirmed'/s);
  assert.match(actionBody('unsubscribeWeeklyPlacementEmail'), /unsubscribe_token_hash/);
  assert.match(actionBody('unsubscribeWeeklyPlacementEmail'), /status: 'unsubscribed'/);
  assert.match(page, /Unconfirmed addresses must confirm first; newsletter delivery is not active yet/);
});

test('email metadata and newsletter deliveries reuse existing delivery infrastructure, not a new queue', () => {
  assert.match(migration, /create table public\.email_templates/);
  assert.match(migration, /unique \(template_key, version\)/);
  assert.match(migration, /create table public\.email_campaigns/);
  assert.match(migration, /status text not null default 'draft' check \(status in \('draft', 'scheduled', 'cancelled'\)\)/);
  assert.match(migration, /alter table public\.notification_deliveries[\s\S]*newsletter_subscription_email text references public\.weekly_email_subscriptions/);
  assert.match(migration, /add column email_category_key text references public\.email_categories/);
  assert.match(migration, /add column email_template_id uuid references public\.email_templates/);
  assert.match(migration, /add column email_campaign_id uuid references public\.email_campaigns/);
  assert.match(migration, /notification_deliveries_recipient_identity_check/);
  assert.doesNotMatch(migration, /create table(?: if not exists)? public\.email_outbox/i);
  assert.match(migration, /notification_preferences\.email_enabled[\s\S]*mandatory transactional and security messages must not be suppressed/i);
});

test('global email configuration and subscriber management use trusted active-admin/server paths', () => {
  for (const action of ['getEmailSystemConfiguration', 'upsertEmailCategory', 'upsertEmailTemplate', 'upsertEmailCampaign']) {
    assert.match(actionBody(action), /mustAdmin\(\)/, `${action} must require an active platform administrator`);
  }
  assert.match(actionBody('upsertEmailCategory'), /categoryType !== 'optional'/);
  assert.match(actionBody('upsertEmailCampaign'), /targetRoles\.some\(\(role\) => !eligibleRoles\.includes\(role\)\)/);
  assert.match(actionBody('upsertEmailCampaign'), /emailMetadata\(payload\.metadata/);
  assert.match(api, /mainAdmin\(actor\)/, 'the protected Main Administrator helper must remain present');
  assert.match(api, /function emailRoleList\(value:/);
  assert.match(api, /must not contain credentials or secrets/);
  assert.doesNotMatch(migration, /brevo_api_key|brevo_sender_email|service_role_key/i);
  assert.doesNotMatch(actionBody('getEmailSystemConfiguration'), /weekly_email_subscriptions|newsletter_subscription_events|email_suppressions/);
});

test('production releases include the migration and live verifier checks the email security contract', () => {
  assert.match(migrationWorkflow, /test -f supabase\/migrations\/20261218130000_email_system_foundation\.sql/);
  assert.match(migrationWorkflow, /cp supabase\/migrations\/20261218130000_email_system_foundation\.sql \/tmp\/release-migrations\//);
  assert.match(verifier, /\('20261218130000'\)/);
  for (const table of ['email_categories', 'email_preferences', 'email_preference_events', 'email_suppressions', 'newsletter_subscription_events', 'email_templates', 'email_campaigns']) {
    assert.match(verifier, new RegExp(`\\('${table}'\\)`));
  }
  assert.match(verifier, /newsletter subscriptions must be writable only through server-side routes/i);
  assert.match(verifier, /email_outbox/);
  assert.match(docs, /Phase 1 email foundation/);
});
