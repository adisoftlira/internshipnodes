import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const api = await readFile(new URL('supabase/functions/app-api/index.ts', root), 'utf8');
const brevo = await readFile(new URL('supabase/functions/app-api/brevo.ts', root), 'utf8');
const migration = await readFile(new URL('supabase/migrations/20261219090000_email_one_off_messages.sql', root), 'utf8');
const start = api.indexOf("case 'sendOneOffEmail'");
const end = api.indexOf("\n    case 'listEmailActivity'", start);
const action = api.slice(start, end);

assert.notEqual(start, -1, 'sendOneOffEmail action is present');

test('one-off action requires an administrator and exactly one recipient', () => {
  assert.match(action, /mustAdmin\(\)/);
  assert.match(action, /Array\.isArray\(payload\.recipients\)/);
  assert.match(action, /payload\.cc !== undefined/);
  assert.match(action, /payload\.bcc !== undefined/);
  assert.match(action, /exactly one recipient/);
});

test('one-off action validates headers/body, idempotency, and durable five-per-minute rate limit', () => {
  assert.match(action, /email\(payload\.recipientEmail/);
  assert.match(action, /text\(payload\.subject/);
  assert.ok(action.includes('if (/[\\r\\n]/.test(subject))'));
  assert.match(action, /oneOffMessage\(payload\.message\)/);
  assert.match(action, /oneOffIdempotencyKey\(payload\.idempotencyKey\)/);
  assert.match(action, /eq\('idempotency_key', idempotencyKey\)/);
  assert.match(action, /gte\('requested_at'/);
  assert.match(action, /count \?\? 0\) >= 5/);
  assert.match(action, /RATE_LIMITED/);
});

test('template selection is active-only and preserves template reference', () => {
  assert.match(action, /payload\.templateId/);
  assert.match(action, /email_templates/);
  assert.match(action, /status !== 'active'/);
  assert.match(action, /template_id: templateId/);
  assert.match(action, /renderNotificationEmail/);
});

test('sending uses the existing HTTPS Brevo client and has safe provider/application failures', () => {
  assert.match(action, /sendBrevoEmail/);
  assert.ok(brevo.includes('https://api.brevo.com/v3/smtp/email'));
  assert.doesNotMatch(brevo, /nodemailer|smtp:\/\/|SMTP_HOST|SMTP_USER|SMTP_PASS/);
  assert.match(action, /safe_failure_message/);
  assert.match(action, /application_error/);
  assert.match(action, /recipientMask: maskEmailAddress\(recipientEmail\)/);
  assert.match(action, /No provider response or message content is exposed/);
});

test('one-off migration enforces idempotency, safe states, RLS, and no direct grants', () => {
  assert.match(migration, /idempotency_key text not null unique/);
  assert.match(migration, /status text not null default 'sending'/);
  assert.match(migration, /'sending', 'sent', 'delivered', 'failed', 'suppressed'/);
  assert.match(migration, /alter table public\.email_one_off_messages enable row level security/);
  assert.match(migration, /revoke all privileges on public\.email_one_off_messages from public, anon, authenticated/);
  assert.match(migration, /template_id uuid references public\.email_templates/);
  assert.doesNotMatch(migration, /drop table|delete from|truncate/);
});
