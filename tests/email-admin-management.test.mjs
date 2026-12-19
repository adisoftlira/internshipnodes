import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const api = await readFile(new URL('supabase/functions/app-api/index.ts', root), 'utf8');
const ui = await readFile(new URL('src/pages/AdminEmailManagement.tsx', root), 'utf8');
const adminPage = await readFile(new URL('src/pages/AdminPage.tsx', root), 'utf8');
const readActions = await readFile(new URL('src/lib/api.ts', root), 'utf8');
const stateMigration = await readFile(new URL('supabase/migrations/20261218260000_email_campaign_state_consistency.sql', root), 'utf8');

function actionBody(action) {
  const start = api.indexOf(`case '${action}'`);
  assert.notEqual(start, -1, `missing ${action}`);
  const end = api.indexOf("\n    case '", start + 1);
  return api.slice(start, end < 0 ? undefined : end);
}

test('email management is integrated into existing protected admin page and every private read is server-authorized', () => {
  assert.match(adminPage, /email: \(\) => <AdminEmailManagement \/>/);
  assert.match(adminPage, /\{ id: 'email', label: 'Email management' \}/);
  for (const action of ['getEmailAdminDashboard', 'listEmailAdminRecords', 'getEmailSystemConfiguration']) assert.match(actionBody(action), /mustAdmin\(\)/, `${action} is admin-only`);
  assert.match(readActions, /getEmailAdminDashboard.*listEmailAdminRecords.*getEmailSystemConfiguration/);
});

test('email provider diagnostics are admin-only and visibly render safe refresh states', () => {
  const diagnostics = actionBody('getEmailDeliveryDiagnostics');
  assert.match(diagnostics, /mustAdmin\(\)/);
  assert.match(diagnostics, /getBrevoDiagnostics\(\)/);
  assert.match(diagnostics, /deliveryCounts/);
  assert.doesNotMatch(diagnostics, /BREVO_API_KEY|apiKey|recipient_email|newsletter_subscription_email|message_body|htmlContent/);
  assert.match(ui, /Email Provider Diagnostics/);
  assert.match(ui, /getEmailDeliveryDiagnostics/);
  assert.match(ui, /Refresh diagnostics/);
  assert.match(ui, /diagnosticsLoading/);
  assert.match(ui, /diagnosticsError/);
  assert.match(ui, /senderDomain/);
  assert.match(ui, /apiReachability/);
});

test('the admin page exposes a safe self-addressed test send and queue processing controls', () => {
  assert.match(ui, /queueEmailTest/);
  assert.match(ui, /processEmailDeliveries/);
  assert.match(ui, /own verified administrator email/i);
  assert.doesNotMatch(ui, /payload\.email/);
});

test('dashboard statistics and paginated views use real email ledger and consent records', () => {
  const dashboard = actionBody('getEmailAdminDashboard');
  assert.match(dashboard, /from\('notification_deliveries'\)/);
  assert.match(dashboard, /count\('queued'\), count\('processing'\), count\('sent'\), count\('delivered'\), count\('failed'\), count\('suppressed'\)/);
  const records = actionBody('listEmailAdminRecords');
  assert.match(records, /from\('weekly_email_subscriptions'\)/);
  assert.match(records, /from\('email_preferences'\)/);
  assert.match(records, /from\('notification_deliveries'\)/);
  assert.match(records, /\.range\(from, from \+ pageSize - 1\)/);
  assert.match(records, /from\('email_suppressions'\)/);
  assert.match(records, /eq\('active', true\)\.limit\(pageSize\)/);
  assert.match(records, /allowedFilters\[kind\]/);
});

test('optional subscriber actions preserve audit and consent history and cannot force confirmation', () => {
  const body = actionBody('manageEmailSubscriber');
  assert.match(body, /mustAdmin\(\)/);
  assert.match(body, /\['unsubscribe', 'suppress', 'clear_manual_suppression'\]/);
  assert.match(body, /newsletter_subscription_events/);
  assert.match(body, /email_suppressions/);
  assert.match(body, /source', 'admin'\)\.eq\('reason', 'manual'/);
  assert.match(ui, /decision: 'clear_manual_suppression'/);
  assert.doesNotMatch(body, /double_opt_in_status:\s*'confirmed'|confirmed_at:\s*now/);
  assert.match(body, /await audit\(ctx/);
});

test('delivery retry preserves original recipient, suppression checks, compare-and-set state, and bounded engine attempts', () => {
  const body = actionBody('requestEmailDeliveryRetry');
  assert.match(body, /mustAdmin\(\)/);
  assert.match(body, /attempt_count\) >= 5/);
  assert.match(body, /email_suppressions/);
  assert.match(body, /\.eq\('status', 'failed'\)\.lt\('attempt_count', 5\)/);
  assert.match(api, /claim_notification_email_delivery/);
  assert.doesNotMatch(body, /payload\.(email|recipient|recipientId)/);
  assert.match(body, /await audit\(ctx/);
});

test('campaign approval uses existing campaign records, allows one administrator to complete the workflow, and never sends or schedules bulk delivery', () => {
  const body = actionBody('reviewEmailCampaign');
  assert.match(body, /mustAdmin\(\)/);
  assert.doesNotMatch(body, /SEPARATION_OF_DUTIES|campaign\.created_by === actor!\.id/);
  assert.match(body, /approved_by: actor!\.id/);
  assert.match(body, /deliveryStarted: false/);
  assert.match(body, /\.eq\('updated_at', campaign\.updated_at\)/);
  assert.match(actionBody('upsertEmailCampaign'), /reviewKeys/);
  assert.match(actionBody('upsertEmailCampaign'), /Announcements cannot be edited after submission for review/);
  assert.doesNotMatch(body, /sendBrevoEmail|processEmailDeliveryBatch|notification_deliveries/);
  assert.match(ui, /bulk campaign delivery is not part of Phase 4/i);
  assert.match(ui, /does not send or schedule email/i);
});

test('campaign launch uses canonical persisted approval state and repairs legacy mismatches without bypassing approval', () => {
  const launch = actionBody('launchEmailCampaign');
  const reconcile = actionBody('reconcileEmailCampaignState');
  const configuration = actionBody('getEmailSystemConfiguration');
  assert.match(launch, /\['approved', 'scheduled'\]/);
  assert.match(launch, /approved_by/);
  assert.match(configuration, /approved_by,approved_at,launched_by,launched_at,completed_at/);
  assert.match(reconcile, /Only an approval-state mismatch can be reconciled/);
  assert.match(reconcile, /requiresApproval/);
  assert.match(ui, /state_mismatch/);
  assert.match(ui, /reconcileEmailCampaignState/);
  assert.doesNotMatch(ui, /state === 'approved'.*metadata\.reviewState/);
  assert.match(stateMigration, /validate_email_campaign_state/);
  assert.match(stateMigration, /approval evidence must match its delivery state/i);
});

test('template editor saves versioned drafts and renders an escaped-by-React text preview only', () => {
  assert.match(ui, /const version = \(sameKey\.reduce/);
  assert.match(ui, /status: 'draft', metadata/);
  assert.match(ui, /<pre className="email-preview">\{preview\}<\/pre>/);
  assert.doesNotMatch(ui, /dangerouslySetInnerHTML|innerHTML\s*=/);
  const statusBody = actionBody('setEmailTemplateStatus');
  assert.match(statusBody, /mustAdmin\(\)/);
  assert.match(statusBody, /\['draft', 'active', 'archived'\]/);
});
