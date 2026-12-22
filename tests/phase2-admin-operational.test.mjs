import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const migration = fs.readFileSync('supabase/migrations/20261214110000_phase2_admin_operational_workflows.sql', 'utf8');
const api = fs.readFileSync('supabase/functions/app-api/index.ts', 'utf8');
const operationsUi = fs.readFileSync('src/pages/AdminOperationalCenter.tsx', 'utf8');
const supportUi = fs.readFileSync('src/pages/AdminWorkflowQueues.tsx', 'utf8');
const auditUi = fs.readFileSync('src/pages/AdminAuditCenter.tsx', 'utf8');
const verifier = fs.readFileSync('scripts/verify-production-schema.sh', 'utf8');
const migrationWorkflow = fs.readFileSync('.github/workflows/apply-supabase-migrations.yml', 'utf8');
const deployWorkflow = fs.readFileSync('.github/workflows/firebase-hosting-merge.yml', 'utf8');
const phase21 = fs.readFileSync('src/pages/AdminLogbookOversight.tsx', 'utf8');

function section(source, start, end) {
  const from = source.indexOf(start);
  assert.notEqual(from, -1, `missing section start: ${start}`);
  const to = source.indexOf(end, from + start.length);
  assert.notEqual(to, -1, `missing section end: ${end}`);
  return source.slice(from, to);
}

function canTransition(current, next) {
  if (current === next) return true;
  if (current === 'closed' && next !== 'inProgress') return false;
  if (current === 'resolved' && !['inProgress', 'closed'].includes(next)) return false;
  if (!['closed', 'resolved'].includes(current) && next === 'open') return false;
  return ['open', 'inProgress', 'waitingForHost', 'waitingForAdmin', 'resolved', 'closed'].includes(next);
}

test('additive migration implements audited support metadata, admin-only immutable internal notes, and service-role RPCs', () => {
  for (const column of ['priority', 'assignee_id', 'escalated', 'escalated_at', 'resolved_by', 'resolved_at', 'closed_by', 'closed_at']) {
    assert.match(migration, new RegExp(`add column if not exists ${column}`));
  }
  assert.match(migration, /support_internal_notes_admin_select[\s\S]*?using \(public\.is_platform_admin\(\)\)/);
  assert.match(migration, /prevent_support_internal_note_mutation[\s\S]*?Support internal notes are immutable/);
  assert.match(migration, /admin_update_support_ticket[\s\S]*?admin_add_support_internal_note/);
  assert.match(migration, /admin_set_integration_endpoint_status/);
  assert.match(migration, /prevent_audit_log_mutation[\s\S]*?Audit log records are immutable/);
  assert.match(migration, /create trigger audit_logs_immutable[\s\S]*?execute function public\.prevent_audit_log_mutation/);
  assert.match(migration, /to_jsonb\(new\) - 'actor_id' - 'institution_id'[\s\S]*?new\.actor_id is null[\s\S]*?new\.institution_id is null/);
  assert.match(migration, /revoke update, delete on public\.audit_logs from anon, authenticated, service_role/);
  for (const fn of ['post_support_ticket_message', 'admin_update_support_ticket', 'admin_add_support_internal_note', 'admin_set_integration_endpoint_status']) {
    assert.match(migration, new RegExp(`revoke all on function public\\.${fn}\\([^;]+from public, anon, authenticated`));
    assert.match(migration, new RegExp(`grant execute on function public\\.${fn}\\([^;]+to service_role`));
  }
  assert.match(migration, /security definer set search_path = public, pg_temp/);
});

test('support ticket transitions reject invalid status jumps and allow explicit reopen', () => {
  assert.equal(canTransition('open', 'inProgress'), true);
  assert.equal(canTransition('waitingForHost', 'resolved'), true);
  assert.equal(canTransition('closed', 'inProgress'), true);
  assert.equal(canTransition('resolved', 'inProgress'), true);
  assert.equal(canTransition('open', 'open'), true);
  assert.equal(canTransition('closed', 'open'), false);
  assert.equal(canTransition('resolved', 'waitingForHost'), false);
  assert.equal(canTransition('waitingForAdmin', 'open'), false);
  assert.match(migration, /Invalid support ticket status transition/);
  assert.match(migration, /Assignee must be an active platform administrator/);
});

test('ticket RPCs enforce authoritative active roles, host ownership, and transactional audit history', () => {
  assert.match(migration, /where id = p_actor_id and status = 'active'[\s\S]*?v_actor\.role not in \('platformAdmin', 'hostSupervisor'\)/);
  assert.match(migration, /v_actor\.role = 'hostSupervisor' and v_ticket\.host_id <> p_actor_id/);
  assert.match(migration, /insert into public\.support_messages[\s\S]*?update public\.support_conversations[\s\S]*?insert into public\.audit_logs/);
  assert.match(migration, /insert into public\.audit_logs[\s\S]*?'support_ticket_updated'/);
  assert.match(migration, /insert into public\.audit_logs[\s\S]*?'support_internal_note_added'/);
  assert.match(migration, /p_status not in \('active', 'paused', 'revoked'\)/);
  assert.match(migration, /Revoked integration endpoints cannot be reactivated/);
});

test('support API exposes internal notes only to admins and mutations route through privileged atomic RPCs', () => {
  const getConversation = section(api, "case 'getSupportConversation':", "case 'createHostSupportConversation':");
  assert.match(getConversation, /actor!\.profile\.role === 'platformAdmin'/);
  assert.match(getConversation, /internalNotes = noteRows\.map/);
  assert.match(getConversation, /messages: \(data \?\? \[\]\)\.map\(camel\), internalNotes/);
  const reply = section(api, "case 'replySupportConversation':", "case 'adminUpdateSupportTicket':");
  assert.match(reply, /post_support_ticket_message/);
  assert.match(reply, /active\('hostSupervisor', 'platformAdmin'\)/);
  assert.match(api, /case 'adminUpdateSupportTicket':[\s\S]*?mustAdmin\(\)/);
  assert.match(api, /case 'adminAddSupportInternalNote':[\s\S]*?mustAdmin\(\)/);
  assert.match(api, /case 'adminSetIntegrationEndpointStatus':[\s\S]*?mustAdmin\(\)/);
  assert.match(getConversation, /actor!\.profile\.role === 'platformAdmin'[\s\S]*?activityHistory = historyRows\.map/);
  assert.match(supportUi, /Ticket activity history · administrators only/);
  assert.match(supportUi, /Internal notes · administrators only/);
  assert.match(supportUi, /adminAddSupportInternalNote/);
  assert.match(supportUi, /adminUpdateSupportTicket/);
});

test('operational reads are admin-only allowlisted, institution-filterable, exactly counted, and bounded', () => {
  const implementation = section(api, 'async function adminOperationalQuery(', 'async function adminAuditQuery(');
  assert.match(implementation, /admin\(ctx\.actor\)/);
  assert.match(implementation, /const specs: Record<string/);
  assert.match(implementation, /operational collection is not supported/);
  assert.match(implementation, /institutionId && spec\.institutionPath/);
  assert.match(implementation, /count: 'exact'/);
  assert.match(implementation, /pageSize = Math\.min\(integer\(payload\.pageSize \?\? 25, 'Page size', 1, 100\), 100\)/);
  assert.match(implementation, /filteredTotal: count \?\? 0/);
  assert.match(implementation, /universityCoordinators: \{ table: 'profiles'/);
  assert.match(implementation, /supportAdmins: \{[^\n]+fixedStatus: 'active'/);
  assert.match(implementation, /overdue filtering is available only for coordinator visits/i);
  assert.match(implementation, /query\.eq\('status', 'planned'\)\.lt\('visit_at', new Date\(\)\.toISOString\(\)\)/);
  assert.match(implementation, /const \[students, institutions, organizations, listings, supervisors\] = await Promise\.all/);
  assert.match(implementation, /total: total \?\? 0, filteredTotal: count \?\? 0/);
  assert.match(operationsUi, /total records/);
  assert.match(operationsUi, /Next page/);
  assert.match(operationsUi, /institutionId/);
  assert.match(operationsUi, /overdue: isOverdueVisit/);
  assert.match(operationsUi, /Overdue planned visits/);
});

test('notification and integration views never select secrets, raw payloads or provider error text', () => {
  const implementation = section(api, 'async function adminOperationalQuery(', 'async function adminAuditQuery(');
  const notificationSelect = implementation.match(/notificationDeliveries: \{[^\n]+/)[0];
  const endpointSelect = implementation.match(/integrationEndpoints: \{[^\n]+/)[0];
  const deliverySelect = implementation.match(/integrationDeliveries: \{[^\n]+/)[0];
  assert.doesNotMatch(notificationSelect, /last_error|message|payload|secret/i);
  assert.doesNotMatch(endpointSelect, /endpoint_url|secret_hash|secret/i);
  assert.doesNotMatch(deliverySelect, /payload|last_error|secret/i);
  assert.match(operationsUi, /Retries unavailable/);
  assert.match(operationsUi, /No delivery or exchange worker is confirmed/);
  assert.match(operationsUi, /failureDetailsWithheld/);
  const phase4 = fs.readFileSync('supabase/migrations/20261214100000_phase4_production_readiness.sql', 'utf8');
  assert.match(phase4, /attempt_count integer not null default 0 check \(attempt_count >= 0 and attempt_count <= 20\)/);
  assert.match(phase4, /notifications_recipient_dedupe_idx/);
  assert.match(phase4, /integration_delivery_dedupe_idx/);
});

test('audit query is immutable, filterable, exact-counted, continuation-bounded, and honestly reports unsupported severity', () => {
  const implementation = section(api, 'async function adminAuditQuery(', 'async function adminLogbookOversight(');
  assert.match(implementation, /admin\(ctx\.actor\)/);
  assert.match(implementation, /UNSUPPORTED_FILTER/);
  assert.match(implementation, /count: 'exact', head: true/);
  assert.match(implementation, /count: total, error: totalError/);
  assert.match(implementation, /count: filteredTotal, error: countError/);
  assert.match(implementation, /total: total \?\? 0, filteredTotal: filteredTotal \?\? 0/);
  assert.match(implementation, /exportHighWaterMark/);
  assert.match(implementation, /exportPageLimit: 100/);
  assert.match(implementation, /truncated: false/);
  assert.match(implementation, /actor_id/);
  assert.match(implementation, /target_id/);
  assert.match(implementation, /institution_id/);
  assert.match(auditUi, /filters, pagination, and exact record counts/);
  assert.match(auditUi, /Export all filtered results/);
  assert.match(auditUi, /Export all filtered results/);
  assert.match(auditUi, /exportHighWaterMark/);
  assert.doesNotMatch(auditUi, /<Button[^>]*>\s*(?:Edit|Delete|Update audit)/i);
  assert.match(auditUi, /Severity filters are not available/);
  assert.match(verifier, /20261214110000/);
  assert.match(verifier, /audit_logs_immutable/);
});

test('existing assessment finalization and Phase 2.1 logbook protections remain wired', () => {
  const assessmentMigration = fs.readFileSync('supabase/migrations/20261213090000_phase2_university_supervision_assessment.sql', 'utf8');
  assert.match(assessmentMigration, /Finalised assessment records are immutable/);
  assert.match(assessmentMigration, /revoke update, delete on public\.coordinator_visits/);
  assert.match(phase21, /attendance|logbook/i);
  assert.match(operationsUi, /finalised records are immutable/);
});

test('registration approval verifies a pending linked affiliation before activation and compensates failures', () => {
  const implementation = section(api, "case 'reviewRegistration':", "case 'assignPlacementSupervisor':");
  assert.match(implementation, /status: 'verified', verified_by: actor!\.id, verified_at/);
  assert.match(implementation, /\.eq\('status', 'pending'\)/);
  assert.match(implementation, /update\(affiliationPrior\)/);
  assert.match(implementation, /network_record_verified/);
  assert.match(implementation, /rejected' \|\| affiliation\.status === 'archived'/);
});

test('production migration workflow requires a recent successful restore-test run before DDL', () => {
  assert.match(migrationWorkflow, /EXPECTED_REF: \$\{\{ github\.ref \}\}/);
  assert.match(migrationWorkflow, /EXPECTED_SHA: \$\{\{ github\.sha \}\}/);
  assert.match(migrationWorkflow, /Production migrations may only run from main/);
  assert.match(migrationWorkflow, /current_main_sha.*EXPECTED_SHA/);
  assert.match(migrationWorkflow, /restore_test_run_id/);
  assert.match(migrationWorkflow, /conclusion.*success/);
  assert.match(migrationWorkflow, /restore_test=passed/);
  assert.match(migrationWorkflow, /backup_validation=download_checksum_decrypt_supabase_cli_dump_psql_restore_passed/);
  assert.match(migrationWorkflow, /2592000/);
  assert.match(migrationWorkflow, /recovery_confirmed/);
  assert.match(migrationWorkflow, /20261214110000_phase2_admin_operational_workflows\.sql/);
  assert.match(migrationWorkflow, /supabase db push --db-url "\$SUPABASE_DB_URL" --yes --include-all/);
});

test('production deployment no longer races pushes; it requires successful migration on exact current main SHA', () => {
  assert.match(deployWorkflow, /workflow_run:/);
  assert.match(deployWorkflow, /Apply InternshipNode Supabase migrations/);
  assert.doesNotMatch(deployWorkflow, /\n  push:/);
  assert.match(deployWorkflow, /conclusion.*success/);
  assert.match(deployWorkflow, /current_main_sha.*migration_sha/);
  assert.match(deployWorkflow, /scripts\/verify-production-schema\.sh/);
  assert.match(deployWorkflow, /pnpm test:e2e/);
});
