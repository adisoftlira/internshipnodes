import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const api = await readFile(new URL('supabase/functions/app-api/index.ts', root), 'utf8');
const migration = await readFile(new URL('supabase/migrations/20261218200000_phase7_newsletter_campaigns.sql', root), 'utf8');
const workflow = await readFile(new URL('.github/workflows/apply-supabase-migrations.yml', root), 'utf8');
const verifier = await readFile(new URL('scripts/verify-production-schema.sh', root), 'utf8');
const ui = await readFile(new URL('src/pages/NewsletterPage.tsx', root), 'utf8');

const action = (name) => {
  const start = api.indexOf(`case '${name}'`);
  assert.notEqual(start, -1, `missing ${name}`);
  const end = api.indexOf("\n    case '", start + 1);
  return api.slice(start, end < 0 ? undefined : end);
};

test('Phase 7 uses hashed expiring tokens and does not store or log raw confirmation tokens', () => {
  assert.match(action('subscribeWeeklyPlacementEmail'), /randomToken\(32\)/);
  assert.match(action('subscribeWeeklyPlacementEmail'), /sha256Hex\(token\)/);
  assert.match(action('subscribeWeeklyPlacementEmail'), /confirmation_expires_at/);
  assert.doesNotMatch(migration, /confirmation_token\s+text\b/i);
  assert.doesNotMatch(action('subscribeWeeklyPlacementEmail'), /console\.(log|info|error).*token/);
});

test('Phase 7 preserves double opt-in, suppression, unsubscribe, and resubscription paths', () => {
  assert.match(action('subscribeWeeklyPlacementEmail'), /status: 'pending_confirmation'/);
  assert.match(action('confirmWeeklyPlacementEmail'), /confirmation_token_hash/);
  assert.match(action('confirmWeeklyPlacementEmail'), /gt\('confirmation_expires_at'/);
  assert.match(action('unsubscribeWeeklyPlacementEmail'), /deterministicUnsubscribeToken/);
  assert.match(action('unsubscribeWeeklyPlacementEmail'), /status: 'unsubscribed'/);
  assert.match(api, /status !== 'active' \|\| subscription\.double_opt_in_status !== 'confirmed'/);
  assert.match(ui, /expired|invalid|confirmed|unsubscribe/i);
});

test('campaign review, launch, targeting, deduplication, batching, and analytics are server-side', () => {
  assert.match(action('reviewEmailCampaign'), /mustAdmin\(\)/);
  assert.doesNotMatch(action('reviewEmailCampaign'), /SEPARATION_OF_DUTIES|different administrator/);
  assert.match(action('reviewEmailCampaign'), /approved_by/);
  assert.match(action('launchEmailCampaign'), /target_roles/);
  assert.match(action('launchEmailCampaign'), /double_opt_in_status.*confirmed/);
  assert.match(action('launchEmailCampaign'), /onConflict: 'email_campaign_id,newsletter_subscription_email'/);
  assert.match(action('launchEmailCampaign'), /onConflict: 'email_campaign_id,recipient_id'/);
  assert.match(action('launchEmailCampaign'), /status.*sending/);
  assert.match(action('getEmailCampaignAnalytics'), /mustAdmin\(\)/);
  assert.doesNotMatch(action('launchEmailCampaign'), /approved_by === existing\.data\.created_by/);
  assert.match(api, /claim_notification_email_delivery/);
});

test('provider webhook authentication and replay protection are present', () => {
  const webhook = action('brevoWebhook');
  assert.match(webhook, /BREVO_WEBHOOK_SECRET/);
  assert.match(webhook, /email_provider_events/);
  assert.match(webhook, /23505/);
  assert.match(webhook, /email_suppressions/);
});

test('Phase 7 migration and release verification are forward-only and explicit', () => {
  assert.match(migration, /create table if not exists public\.email_provider_events/);
  assert.match(migration, /unique \(provider, provider_event_id\)/);
  assert.match(migration, /alter table public\.email_campaigns/);
  assert.match(workflow, /20261218200000_phase7_newsletter_campaigns\.sql/);
  assert.match(verifier, /email_provider_events/);
  assert.doesNotMatch(migration, /drop table|truncate|delete from/i);
});
