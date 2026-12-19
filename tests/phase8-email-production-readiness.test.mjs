import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const packageJson = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
const api = await readFile(new URL('supabase/functions/app-api/index.ts', root), 'utf8');
const brevo = await readFile(new URL('supabase/functions/app-api/brevo.ts', root), 'utf8');
const renderer = await readFile(new URL('supabase/functions/app-api/email-renderer.ts', root), 'utf8');
const foundation = await readFile(new URL('supabase/migrations/20261218130000_email_system_foundation.sql', root), 'utf8');
const hardening = await readFile(new URL('supabase/migrations/20261218210000_phase8_email_hardening.sql', root), 'utf8');
const campaignUpsertConflicts = await readFile(new URL('supabase/migrations/20261218240000_campaign_delivery_upsert_conflicts.sql', root), 'utf8');
const campaignStateConsistency = await readFile(new URL('supabase/migrations/20261218260000_email_campaign_state_consistency.sql', root), 'utf8');
const workflow = await readFile(new URL('.github/workflows/firebase-hosting-merge.yml', root), 'utf8');
const migrations = await readFile(new URL('.github/workflows/apply-supabase-migrations.yml', root), 'utf8');
const verifier = await readFile(new URL('scripts/verify-production-schema.sh', root), 'utf8');
const adminPage = await readFile(new URL('src/pages/AdminEmailManagement.tsx', root), 'utf8');
const newsletterPage = await readFile(new URL('src/pages/NewsletterPage.tsx', root), 'utf8');

const emailTestScript = packageJson.scripts['test:all'];

test('all Phase 5-7 email suites are included in the release validation command', () => {
  assert.match(emailTestScript, /test:email-preferences/);
  assert.match(emailTestScript, /test:phase6-email-events/);
  assert.match(emailTestScript, /test:phase7-newsletter/);
});

test('production deployment keeps Brevo credentials and configuration server-side', () => {
  assert.match(brevo, /BREVO_API_KEY/);
  assert.doesNotMatch(brevo, /VITE_BREVO|import\.meta\.env/);
  assert.doesNotMatch(api, /BREVO_API_KEY.*return|return.*BREVO_API_KEY/);
  assert.match(workflow.toString(), /SUPABASE_ACCESS_TOKEN/);
  assert.match(workflow.toString(), /supabase functions deploy app-api/);
});

test('production release verifies the complete email schema and migration sequence', () => {
  for (const migration of [
    '20261218130000_email_system_foundation.sql',
    '20261218150000_brevo_email_delivery.sql',
    '20261218170000_event_triggered_emails.sql',
    '20261218200000_phase7_newsletter_campaigns.sql',
    '20261218210000_phase8_email_hardening.sql',
    '20261218240000_campaign_delivery_upsert_conflicts.sql',
    '20261218260000_email_campaign_state_consistency.sql',
    '20261219110000_atomic_email_campaign_launch.sql',
  ]) assert.match(migrations, new RegExp(migration.replaceAll('.', '\\.'), 'u'));
  assert.match(workflow.toString(), /Verify live migration history and required schema objects/);
  assert.match(verifier, /email_categories/);
  assert.match(verifier, /email_provider_events/);
  assert.match(verifier, /notification_deliveries/);
  assert.match(verifier, /processing_lease_id/);
  assert.match(verifier, /20261218200000/);
  assert.match(verifier, /20261218210000/);
  assert.match(verifier, /20261218240000/);
  assert.match(verifier, /20261218260000/);
  assert.match(verifier, /finalize_email_campaign_if_settled/);
  assert.match(campaignStateConsistency, /validate_email_campaign_state/);
  assert.match(migrations, /20261218210000_phase8_email_hardening\.sql/);
  assert.match(campaignUpsertConflicts, /create unique index if not exists notification_deliveries_campaign_newsletter_upsert_idx/);
  assert.match(campaignUpsertConflicts, /create unique index if not exists notification_deliveries_campaign_account_upsert_idx/);
});

test('mandatory delivery and optional subscription boundaries remain enforced server-side', () => {
  assert.match(api, /category_type === 'optional'/);
  assert.match(foundation, /account_transactional/);
  assert.match(foundation, /account_security/);
  assert.match(api, /email_suppressions/);
  assert.match(api, /double_opt_in_status.*confirmed/);
  assert.match(api, /processing_started_at/);
  assert.match(api, /processing_lease_id/);
  assert.match(api, /eq\('processing_lease_id', leaseId\)/);
  assert.match(hardening, /processing_lease_id uuid/);
  assert.match(api, /processed_at.*null/);
  assert.match(api, /approved_by/);
  assert.match(api, /NOT_DUE/);
  assert.match(renderer, /escapeHtml/);
});

test('campaign administration, public newsletter flows, and webhook controls remain integrated', () => {
  assert.match(adminPage, /reviewEmailCampaign/);
  assert.match(adminPage, /previewEmailCampaign/);
  assert.match(adminPage, /expectedRecipientCount/);
  assert.match(adminPage, /Confirm queue for/);
  assert.match(adminPage, /Advanced delivery operations/);
  assert.match(api, /reviewEmailCampaign/);
  assert.match(api, /launchEmailCampaign/);
  assert.match(api, /getEmailCampaignAnalytics/);
  assert.match(newsletterPage, /confirmWeeklyPlacementEmail/);
  assert.match(newsletterPage, /unsubscribeWeeklyPlacementEmail/);
  assert.match(api, /BREVO_WEBHOOK_SECRET/);
  assert.match(api, /provider_event_id/);
  assert.match(api, /23505/);
});
