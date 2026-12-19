import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const api = await readFile(new URL('supabase/functions/app-api/index.ts', root), 'utf8');
const ui = await readFile(new URL('src/pages/AdminEmailManagement.tsx', root), 'utf8');
const migration = await readFile(new URL('supabase/migrations/20261219090000_email_one_off_messages.sql', root), 'utf8');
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
  assert.match(body, /email_one_off_messages/);
  assert.match(body, /sendBrevoEmail/);
  assert.match(body, /email_one_off_sent/);
  assert.match(body, /email_one_off_failed/);
  assert.match(body, /safe_failure_message/);
  assert.doesNotMatch(body, /console\.(log|error).*recipientEmail/);
});

test('activity and provider reads are restricted and redact private values', () => {
  for (const action of ['listEmailActivity', 'getEmailProviderStatus', 'listAutomatedEmailTemplates']) assert.match(actionBody(action), /mustAdmin\(\)/);
  const activity = actionBody('listEmailActivity');
  assert.match(activity, /recipient_mask/);
  assert.doesNotMatch(activity, /recipient_email|message_body/);
  assert.match(actionBody('getEmailProviderStatus'), /needs_attention|connected/);
});

test('frontend makes Send an email the primary task and keeps operations advanced', () => {
  assert.match(ui, /Send an email/);
  assert.match(ui, /Recipient email/);
  assert.match(ui, /Saved template/);
  assert.match(ui, /idempotencyKey/);
  assert.match(ui, /Email activity/);
  assert.match(ui, /Provider status/);
  assert.match(ui, /Advanced operations/);
  assert.match(ui, /queueEmailTest/);
  assert.match(ui, /processEmailDeliveries/);
  assert.match(ui, /getEmailDeliveryDiagnostics/);
  assert.match(ui, /masked activity/);
  assert.doesNotMatch(ui, /dangerouslySetInnerHTML|innerHTML\s*=/);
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
});
