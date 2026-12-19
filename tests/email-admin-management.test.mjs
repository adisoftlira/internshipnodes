import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { renderCampaignTemplate } from '../supabase/functions/app-api/campaign-renderer.mjs';

const root = new URL('../', import.meta.url);
const api = await readFile(new URL('supabase/functions/app-api/index.ts', root), 'utf8');
const ui = await readFile(new URL('src/pages/AdminEmailManagement.tsx', root), 'utf8');
const migration = await readFile(new URL('supabase/migrations/20261219090000_email_one_off_messages.sql', root), 'utf8');
const templateMigration = await readFile(new URL('supabase/migrations/20261219100000_email_missing_event_templates.sql', root), 'utf8');
const atomicCampaignMigration = await readFile(new URL('supabase/migrations/20261219110000_atomic_email_campaign_launch.sql', root), 'utf8');
const workflow = await readFile(new URL('.github/workflows/apply-supabase-migrations.yml', root), 'utf8');

function actionBody(action) {
  const start = api.indexOf(`case '${action}'`);
  assert.notEqual(start, -1, `missing ${action}`);
  const end = api.indexOf("\n    case '", start + 1);
  return api.slice(start, end < 0 ? undefined : end);
}

test('one-off sending is administrator-only, single-recipient, validated, idempotent, audited, and server-side Brevo-backed', () => {
  const body = actionBody('sendOneOffEmail');
  assert.match(body, /mustAdmin\(\)/);
  assert.match(body, /exactly one recipient/);
  assert.match(body, /payload\.cc|payload\.bcc/);
  assert.match(body, /oneOffIdempotencyKey/);
  assert.match(body, /email_suppressions/);
  assert.match(body, /SUPPRESSED/);
  assert.match(body, /email_one_off_messages/);
  assert.match(body, /sendBrevoEmail/);
  assert.match(body, /email_one_off_sent/);
  assert.match(body, /email_one_off_failed/);
  assert.match(body, /safe_failure_message/);
  assert.match(body, /replayResult/);
  assert.match(body, /accepted: \['sent', 'delivered'\]\.includes\(persistedStatus\)/);
  assert.match(body, /pendingReconciliation/);
  assert.match(body, /provider_outcome_unknown/);
  assert.match(body, /eq\('recipient_email', recipientEmail\).*eq\('status', 'sending'\)/);
  assert.doesNotMatch(body, /console\.(log|error).*recipientEmail/);
});

test('campaign template renderer wins over a deliberately different campaign body and substitutes recipient variables', () => {
  const content = renderCampaignTemplate({
    templateSubject: '{{title}} — {{message}}',
    templateBody: 'Pinned template copy: Hello {{first_name}}.',
    title: 'Placement update',
    campaignMessage: 'This deliberately different campaign body is not the template copy.',
    firstName: 'Amina Namusoke',
  });
  assert.equal(content.subject, 'Placement update — This deliberately different campaign body is not the template copy.');
  assert.equal(content.bodyText, 'Pinned template copy: Hello Amina.');
  assert.notEqual(content.bodyText, 'This deliberately different campaign body is not the template copy.');
  assert.match(actionBody('previewEmailCampaign'), /renderCampaignEmail\(template\.data as Dict/);
  const worker = api.slice(api.indexOf('async function deliverEmailRow'), api.indexOf('async function processEmailDeliveryBatch'));
  assert.match(worker, /renderCampaignEmail\(template, title, message, recipientName, href, newsletterEmail\)/);
});

test('activity and provider reads are restricted and redact private values', () => {
  for (const action of ['listEmailActivity', 'getEmailProviderStatus', 'listAutomatedEmailTemplates']) assert.match(actionBody(action), /mustAdmin\(\)/);
  const activity = actionBody('listEmailActivity');
  assert.match(activity, /recipient_mask/);
  assert.doesNotMatch(activity, /recipient_email|message_body/);
  assert.match(activity, /totalAvailable: exactTotal/);
  assert.match(activity, /hasMore:/);
  assert.match(activity, /Math\.min\(oneOffResult\.count \?\? 0, 5000\)/);
  assert.match(actionBody('getEmailProviderStatus'), /needs_attention|connected/);
});

test('frontend separates the four task areas and requires one-off review before sending', () => {
  assert.match(ui, /Send an email/);
  assert.match(ui, /Automated emails/);
  assert.match(ui, /Newsletters and campaigns/);
  assert.match(ui, /Email activity and health/);
  assert.match(ui, /Recipient email/);
  assert.match(ui, /Saved template/);
  assert.match(ui, /idempotencyKey/);
  assert.match(ui, /Review message/);
  assert.match(ui, /Confirm and send one email/);
  assert.match(ui, /validateEmailAutomationSetup/);
  assert.match(ui, /previewEmailCampaign/);
  assert.match(ui, /expectedRecipientCount/);
  assert.match(ui, /reviewEmailCampaign/);
  assert.match(ui, /Advanced delivery operations/);
  assert.match(ui, /verifyOwnEmailDelivery/);
  assert.match(ui, /processEmailDeliveries/);
  assert.match(ui, /getEmailDeliveryDiagnostics/);
  assert.match(ui, /Masked one-off, automated and campaign delivery records/);
  assert.match(ui, /item\.recipientMask/);
  assert.match(ui, /Stale for 15\+ minutes/);
  assert.match(ui, /I checked provider records and confirmed this delivery was not accepted/);
  assert.match(ui, /resolveStaleEmailDelivery/);
  assert.match(ui, /resolveStaleOneOffEmail/);
  assert.match(ui, /Check existing request status/);
  assert.match(ui, /!\('status' in cause\)/);
  assert.match(ui, /disabled=\{oneOffPending\}/);
  assert.match(ui, /disabled=\{sending \|\| oneOffPending\}/);
  assert.match(ui, /I checked provider records and confirmed this request was not accepted/);
  assert.doesNotMatch(ui, /dangerouslySetInnerHTML|innerHTML\s*=/);
});

test('stale email deliveries are visible and only reconcilable after explicit provider verification', () => {
  const recovery = actionBody('resolveStaleEmailDelivery');
  assert.match(recovery, /mustAdmin\(\)/);
  assert.match(recovery, /confirmProviderDidNotAccept !== true/);
  assert.match(recovery, /15 \* 60 \* 1000/);
  assert.match(recovery, /email_stale_delivery_reconciled/);
  assert.match(recovery, /requiresProviderVerificationBeforeRetry: true/);
  assert.doesNotMatch(recovery, /sendBrevoEmail|processEmailDeliveryBatch/);
  assert.match(actionBody('listEmailActivity'), /processing_started_at/);
  assert.match(actionBody('listEmailActivity'), /staleProcessing/);
  const oneOffRecovery = actionBody('resolveStaleOneOffEmail');
  assert.match(oneOffRecovery, /mustAdmin\(\)/);
  assert.match(oneOffRecovery, /confirmProviderDidNotAccept !== true/);
  assert.match(oneOffRecovery, /15 \* 60 \* 1000/);
  assert.match(oneOffRecovery, /email_one_off_stale_reconciled/);
  assert.doesNotMatch(oneOffRecovery, /sendBrevoEmail|request_email_delivery_retry_atomic/);
});

test('automation validation is read-only, template versions cannot be silently rewritten, and test delivery is self-addressed', () => {
  const validation = actionBody('validateEmailAutomationSetup');
  assert.match(validation, /mustAdmin\(\)/);
  assert.match(validation, /getBrevoDiagnostics/);
  assert.match(validation, /emailsSent: 0/);
  assert.doesNotMatch(validation, /sendBrevoEmail|processEmailDeliveryBatch/);
  assert.match(actionBody('upsertEmailTemplate'), /TEMPLATE_VERSION_IMMUTABLE/);
  assert.match(api, /email_confirmed_at/);
  assert.match(api, /actor\.profile\.email/);
  assert.match(api, /email_self_test_accepted/);
  assert.match(api, /deliverEmailRow\(ctx, String\(delivery\.data\.id\)\)/);
  assert.doesNotMatch(actionBody('queueEmailTest'), /notify\(/);
});

test('campaign previews recheck consent, suppression, category-specific newsletter consent, and audience changes', () => {
  const preview = actionBody('previewEmailCampaign');
  const launch = actionBody('launchEmailCampaign');
  assert.match(preview, /emailCampaignAudienceRows/);
  assert.match(preview, /previewOnly: true/);
  assert.match(launch, /expectedRecipientCount/);
  assert.match(launch, /AUDIENCE_CHANGED/);
  assert.match(api, /notification_preferences/);
  assert.match(api, /email_suppressions/);
  assert.match(api, /Weekly newsletter consent can only be used for weekly placement updates/);
  assert.match(api, /seenAddresses\.has\(address\)/);
  assert.match(api, /combined campaign audience exceeds the safe 5,000-recipient limit/);
  assert.match(actionBody('reviewEmailCampaign'), /CAMPAIGN_ALREADY_SENDING/);
  assert.match(launch, /launch_email_campaign_with_deliveries/);
  assert.doesNotMatch(launch, /upsert\(newsletterRows|upsert\(accountRows/);
  const worker = api.slice(api.indexOf('async function deliverEmailRow'), api.indexOf('async function processEmailDeliveryBatch'));
  assert.match(worker, /email_preferences/);
  assert.match(worker, /consent\.data\?\.subscribed !== true/);
  assert.match(worker, /failure_code: 'consent_withdrawn'/);
  assert.match(worker, /campaign\.status !== 'sending'/);
  assert.match(worker, /campaign_not_sending/);
  assert.match(actionBody('brevoWebhook'), /pendingReconciliation: true/);
  assert.match(api, /reconcilePendingBrevoEventsForMessage/);
  assert.match(actionBody('requestEmailDeliveryRetry'), /request_email_delivery_retry_atomic/);
  assert.match(api, /TEMPLATE_VERSION_IMMUTABLE/);
});

test('atomic campaign migration serializes launch, inserts recipients in-transaction, and restricts launch/retry RPCs to service_role', () => {
  assert.match(atomicCampaignMigration, /create or replace function public\.launch_email_campaign_with_deliveries/);
  assert.match(atomicCampaignMigration, /for update/);
  assert.match(atomicCampaignMigration, /insert into public\.notification_deliveries/);
  assert.match(atomicCampaignMigration, /status not in \('approved', 'scheduled'\)/);
  assert.match(atomicCampaignMigration, /create or replace function public\.request_email_delivery_retry_atomic/);
  assert.match(atomicCampaignMigration, /campaign_row\.status = 'partially_failed'/);
  assert.match(atomicCampaignMigration, /revoke all on function public\.launch_email_campaign_with_deliveries\(uuid, uuid, jsonb\) from public, anon, authenticated/);
  assert.match(atomicCampaignMigration, /grant execute on function public\.request_email_delivery_retry_atomic\(uuid, uuid\) to service_role/);
  assert.doesNotMatch(atomicCampaignMigration, /delete from|truncate/i);
});

test('one-off migration preserves historical data, uses safe statuses, RLS, and durable idempotency', () => {
  assert.match(migration, /create table if not exists public\.email_one_off_messages/);
  assert.match(migration, /idempotency_key text not null unique/);
  assert.match(migration, /status text not null default 'sending'/);
  assert.match(migration, /'sending', 'sent', 'delivered', 'failed', 'suppressed'/);
  assert.match(migration, /recipient_mask/);
  assert.match(migration, /alter table public\.email_one_off_messages enable row level security/);
  assert.match(migration, /revoke all privileges on public\.email_one_off_messages/);
  assert.doesNotMatch(migration, /drop table|delete from|update public\.notification_deliveries/);
});

test('protected migration workflow and schema verifier include one-off email storage', async () => {
  const verifier = await readFile(new URL('../scripts/verify-production-schema.sh', import.meta.url), 'utf8');
  assert.match(workflow, /20261219090000_email_one_off_messages\.sql/);
  assert.match(verifier, /20261219090000/);
  assert.match(verifier, /email_one_off_messages/);
  assert.match(workflow, /20261219100000_email_missing_event_templates\.sql/);
  assert.match(workflow, /20261219110000_atomic_email_campaign_launch\.sql/);
  assert.match(verifier, /20261219100000/);
  assert.match(verifier, /20261219110000/);
  assert.match(verifier, /launch_email_campaign_with_deliveries/);
  assert.match(templateMigration, /verification_approved/);
  assert.match(templateMigration, /logbook_weekly_reports_returned/);
  assert.match(templateMigration, /where not exists/);
  assert.doesNotMatch(templateMigration, /update public\.email_templates|delete from|truncate/i);
});
