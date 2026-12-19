import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const client = await readFile(new URL('supabase/functions/app-api/brevo.ts', root), 'utf8');
const api = await readFile(new URL('supabase/functions/app-api/index.ts', root), 'utf8');
const migration = await readFile(new URL('supabase/migrations/20261218150000_brevo_email_delivery.sql', root), 'utf8');
const workflow = await readFile(new URL('.github/workflows/apply-supabase-migrations.yml', root), 'utf8');
const verifier = await readFile(new URL('scripts/verify-production-schema.sh', root), 'utf8');
const readme = await readFile(new URL('supabase/functions/README.md', root), 'utf8');

function block(name) {
  const start = api.indexOf(`case '${name}'`);
  assert.notEqual(start, -1, `missing ${name}`);
  const end = api.indexOf("\n    case '", start + 1);
  return api.slice(start, end < 0 ? undefined : end);
}

test('Brevo client reads server-only secrets and sends the validated transactional payload', () => {
  assert.match(client, /Deno\.env\.get\('BREVO_API_KEY'\)/);
  assert.match(client, /Deno\.env\.get\('BREVO_SENDER_NAME'\)/);
  assert.match(client, /Deno\.env\.get\('BREVO_SENDER_EMAIL'\)/);
  assert.match(client, /https:\/\/api\.brevo\.com\/v3\/smtp\/email/);
  assert.match(client, /'api-key': apiKey/);
  assert.match(client, /sender: \{ name: senderName, email: senderEmail \}/);
  assert.match(client, /export async function sendBrevoEmail\(input: BrevoEmail, fetcher: typeof fetch = fetch\)/);
  assert.doesNotMatch(client, /console\.(log|error)\([^)]*apiKey/);
  assert.doesNotMatch(client, /VITE_BREVO|SUPABASE_SERVICE_ROLE_KEY/);
});

test('mocked Brevo response contract distinguishes retryable provider failures from permanent failures', () => {
  assert.match(client, /status === 408 \|\| status === 425 \|\| status === 429 \|\| status >= 500/);
  assert.match(client, /retryAfterSeconds/);
  assert.match(client, /provider_http_\$\{status\}/);
  assert.match(client, /messageId\?: unknown/);
  assert.match(client, /providerMessageId = typeof data\.messageId === 'string'/);
});

test('shared notification helper queues mandatory email before optional in-app suppression', () => {
  const helper = api.slice(api.indexOf('async function notify'), api.indexOf('function escapeEmailHtml'));
  assert.match(helper, /channel: 'email'/);
  assert.match(helper, /email_category_key: 'account_transactional'/);
  assert.match(helper, /ignoreDuplicates: true/);
  assert.ok(helper.indexOf("channel: 'email'") < helper.indexOf('preference?.in_app_enabled === false'));
  assert.match(helper, /notification_id: notification\.id/);
});

test('transactional notification enqueue kicks the existing leased worker without creating another queue', () => {
  const helper = api.slice(api.indexOf('async function notify'), api.indexOf('function escapeEmailHtml'));
  assert.match(helper, /processEmailDeliveryBatch\(ctx, 1\)/);
  assert.match(helper, /email_delivery_worker_error/);
  assert.match(helper, /does not roll back|do not roll back/);
  assert.doesNotMatch(helper, /create table|email_outbox|new queue/i);
});

test('email diagnostics are admin-only and expose only safe provider and aggregate state', () => {
  const diagnostics = block('getEmailDeliveryDiagnostics');
  assert.match(diagnostics, /mustAdmin\(\)/);
  assert.match(diagnostics, /getBrevoDiagnostics\(\)/);
  assert.match(diagnostics, /deliveryCounts/);
  assert.doesNotMatch(diagnostics, /BREVO_API_KEY|recipient_email|newsletter_subscription_email/);
});

test('delivery migration uses the existing ledger with atomic service-only claiming and bounded retries', () => {
  assert.doesNotMatch(migration, /create table(?: if not exists)? public\.email_outbox/i);
  assert.match(migration, /status in \('queued', 'processing', 'sent', 'delivered', 'failed', 'suppressed'\)/);
  assert.match(migration, /next_attempt_at timestamptz/);
  assert.match(migration, /attempt_count < 5/);
  assert.match(migration, /create or replace function public\.claim_notification_email_delivery\(p_delivery_id uuid\)/);
  assert.match(migration, /status = 'processing'/);
  assert.match(migration, /revoke all on function public\.claim_notification_email_delivery\(uuid\) from public, anon, authenticated/);
  assert.match(migration, /grant execute on function public\.claim_notification_email_delivery\(uuid\) to service_role/);
});

test('delivery worker validates recipients, suppressions, safe errors, provider IDs, bounded retries, and uncertain outcomes', () => {
  assert.match(api, /processEmailDeliveryBatch/);
  assert.match(api, /claim_notification_email_delivery/);
  assert.match(api, /email_suppressions/);
  assert.match(api, /status: 'suppressed'/);
  assert.match(api, /failure_code: 'invalid_recipient'/);
  assert.match(api, /failure_code: 'provider_outcome_unknown'/);
  assert.match(api, /provider_message_id: result\.providerMessageId/);
  assert.match(api, /safeRetryAt\(attemptCount, result\.retryAfterSeconds\)/);
  assert.match(api, /Provider acceptance could not be confirmed; verify provider logs before requesting a retry/);
  assert.match(api, /return 'uncertain'/);
  assert.doesNotMatch(api.slice(api.indexOf('async function processEmailDeliveryBatch'), api.indexOf('async function getProfile')), /weekly_email_subscriptions/);
});

test('controlled delivery actions are administrator-only and do not accept arbitrary recipients', () => {
  const queueTest = block('queueEmailTest');
  assert.match(queueTest, /mustAdmin\(\)/);
  assert.match(queueTest, /runAdminSelfEmailVerification\(ctx\)/);
  assert.match(block('processEmailDeliveries'), /mustAdmin\(\)/);
  const selfTestStart = api.indexOf('async function runAdminSelfEmailVerification');
  const selfTestEnd = api.indexOf('\nasync function getEmailAutomationMatrix', selfTestStart);
  const selfTest = api.slice(selfTestStart, selfTestEnd);
  assert.match(selfTest, /email_confirmed_at/);
  assert.match(selfTest, /verifiedAddress !== actor\.email\.toLowerCase\(\)/);
  assert.match(selfTest, /verifiedAddress !== String\(actor\.profile\.email/);
  assert.match(selfTest, /deliverEmailRow\(ctx, String\(delivery\.data\.id\)\)/);
  assert.doesNotMatch(selfTest, /processEmailDeliveryBatch/);
  assert.doesNotMatch(queueTest, /payload\.email/);
  assert.match(readme, /queueEmailTest/);
  assert.match(readme, /processEmailDeliveries/);
});

test('migration workflow and live verifier include the Phase 2 schema contract', () => {
  assert.match(workflow, /20261218150000_brevo_email_delivery\.sql/);
  assert.match(verifier, /\('20261218150000'\)/);
  assert.match(verifier, /claim_notification_email_delivery/);
  assert.match(verifier, /notification_deliveries_email_retry_idx/);
});
