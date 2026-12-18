import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const migration = await readFile(new URL('supabase/migrations/20261218170000_event_triggered_emails.sql', root), 'utf8');
const api = await readFile(new URL('supabase/functions/app-api/index.ts', root), 'utf8');
const renderer = await readFile(new URL('supabase/functions/app-api/email-renderer.ts', root), 'utf8');
const brevo = await readFile(new URL('supabase/functions/app-api/brevo.ts', root), 'utf8');

function trigger(name) {
  const start = migration.indexOf(`function public.phase6_${name}`);
  assert.notEqual(start, -1, `missing phase6_${name}`);
  const end = migration.indexOf('\ncreate or replace function public.phase6_', start + 1);
  return migration.slice(start, end < 0 ? migration.length : end);
}

test('Phase 6 reuses the notification delivery ledger and records the originating event key', () => {
  assert.match(migration, /alter table public\.notification_deliveries[\s\S]*email_template_key/);
  assert.doesNotMatch(migration, /create table public\.(email_outbox|email_queue|event_email_queue)/i);
  assert.match(migration, /on conflict \(notification_id, channel\) do nothing/);
  assert.match(migration, /on conflict \(recipient_id, dedupe_key\) where dedupe_key is not null do nothing/);
});

test('application and placement events use trusted student, host, institution, and administrator relationships', () => {
  const application = trigger('application_email_events');
  assert.match(application, /new\.student_id/);
  assert.match(application, /p\.role = 'hostSupervisor' and p\.organization_id = v_listing\.organization_id/);
  assert.match(application, /p\.role = 'universityCoordinator'/);
  assert.match(application, /application:' \|\| new\.id::text/);
  const request = trigger('placement_request_email_events');
  assert.match(request, /new\.submitted_by/);
  assert.match(request, /role = 'platformAdmin' and status = 'active'/);
  const placement = trigger('placement_email_events');
  assert.match(placement, /new\.supervisor_id/);
  assert.match(placement, /new\.institution_id/);
});

test('logbook, assessment, and supervision triggers cover review/action events without delivery loops', () => {
  assert.match(trigger('logbook_email_events'), /logbook_submitted/);
  assert.match(trigger('logbook_email_events'), /logbook_' \|\| new\.status/);
  assert.match(trigger('assessment_email_events'), /assessment_' \|\| new\.status/);
  assert.match(trigger('supervision_email_events'), /supervision_update/);
  assert.match(migration, /delivery-status loops/);
  assert.doesNotMatch(migration, /trigger.*notification_deliveries/i);
});

test('mandatory categories bypass optional preferences while optional categories require enabled consent', () => {
  assert.match(migration, /category_type = 'optional'/);
  assert.match(migration, /not v_email_enabled/);
  assert.match(migration, /email_preferences ep/);
  assert.match(migration, /category_type = 'optional' and \(/);
  assert.match(migration, /'account_transactional'/);
});

test('missing templates are permanent safe failures and active templates render escaped dynamic content', () => {
  assert.match(api, /failure_code: 'missing_template'/);
  assert.match(api, /No active email template is configured/);
  assert.match(api, /renderNotificationEmail/);
  assert.match(renderer, /escapeHtml/);
  assert.match(renderer, /safeHref/);
  assert.match(renderer, /replaceAll\('\{\{title\}\}'/);
});

test('existing Brevo retry and permanent-failure handling remains the delivery path', () => {
  assert.match(api, /claim_notification_email_delivery/);
  assert.match(api, /safeRetryAt\(attemptCount, result\.retryAfterSeconds\)/);
  assert.match(api, /attemptCount < 5/);
  assert.match(brevo, /status === 408 \|\| status === 425 \|\| status === 429 \|\| status >= 500/);
});

test('legacy application/logbook paths use stable dedupe keys', () => {
  assert.match(api, /logbook:\$\{entryId\}:\$\{decision\}/);
  assert.match(migration, /phase6_skip_legacy_notification_duplicate/);
});
