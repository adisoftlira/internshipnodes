import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const phase2 = await readFile(new URL('supabase/migrations/20261208230000_initial_application_schema.sql', root), 'utf8');
const phase3 = await readFile(new URL('supabase/migrations/20261208234000_phase3_api_security.sql', root), 'utf8');
const plan = await readFile(new URL('supabase/PHASE2_6_MIGRATION_RECONCILIATION.md', root), 'utf8');
const normalizedPhase2 = phase2.toLowerCase();
const normalizedPlan = plan.toLowerCase();

const forbiddenProductionSql = /(^|\n)\s*(drop\s+(schema|table|view|function|trigger|index|policy)|truncate\b|delete\s+from\b|update\s+[^;]+\bset\b|insert\s+into\s+(supabase_migrations|_supabase_migrations)|alter\s+table\s+[^\n]+\s+drop\b)/im;

test('Phase 2 remains a single transactional, non-destructive schema migration', () => {
  assert.equal((normalizedPhase2.match(/\bbegin;/g) ?? []).length, 1);
  assert.equal((normalizedPhase2.match(/\bcommit;/g) ?? []).length, 1);
  assert.doesNotMatch(normalizedPhase2, forbiddenProductionSql);
  assert.doesNotMatch(normalizedPhase2, /create\s+index\s+concurrently/);
  assert.doesNotMatch(normalizedPhase2, /refresh\s+materialized\s+view\s+concurrently/);
});

test('Phase 2 does not target legacy or migration-history schemas', () => {
  assert.doesNotMatch(normalizedPhase2, /phase1_legacy/);
  assert.doesNotMatch(normalizedPhase2, /migration_control/);
  assert.doesNotMatch(normalizedPhase2, /supabase_migrations/);
  assert.match(normalizedPhase2, /create\s+extension\s+if\s+not\s+exists\s+pgcrypto/);
});

test('Phase 2 security-definer functions pin their search path and Auth integration is explicit', () => {
  const securityDefinerCount = (normalizedPhase2.match(/security\s+definer/g) ?? []).length;
  const protectedFunctionBlocks = normalizedPhase2.match(/security\s+definer[\s\S]{0,80}?set\s+search_path\s*=/g) ?? [];
  assert.equal(securityDefinerCount, protectedFunctionBlocks.length);
  assert.match(normalizedPhase2, /create\s+trigger\s+on_auth_user_created\s+after\s+insert\s+on\s+auth\.users/);
  assert.match(normalizedPhase2, /create\s+view\s+public\.public_internship_listings\s+with\s*\(security_invoker\s*=\s*true\)/);
});

test('Phase 2.6 plan preserves remote history and blocks unsafe reconciliation shortcuts', () => {
  assert.match(normalizedPlan, /20261208095341/);
  assert.match(normalizedPlan, /20261208100556/);
  assert.match(normalizedPlan, /20261209033010/);
  assert.match(normalizedPlan, /new forward migration identity/);
  assert.match(normalizedPlan, /do not insert rows into `supabase_migrations`/);
  assert.match(normalizedPlan, /supabase db reset/);
  assert.match(normalizedPlan, /supabase db push --include-all/);
  assert.match(normalizedPlan, /backup.*pitr.*restore point/);
  assert.match(normalizedPlan, /supabase_phase3_migration_applied.*false/);
});

test('Phase 2.6 plan requires preservation of legacy relations, Auth, storage, and data', () => {
  assert.match(normalizedPlan, /27 `phase1_legacy` relations/);
  assert.match(normalizedPlan, /auth\.users/);
  assert.match(normalizedPlan, /storage\.buckets/);
  assert.match(normalizedPlan, /must not export, transform, or import firestore or legacy application data/);
});

test('assessment host scope remains linked through placement, never assessments.organization_id', () => {
  assert.doesNotMatch(phase3, /assessments\.organization_id/);
  assert.match(phase3, /join public\.placements pl on pl\.id = assessments\.placement_id/);
  assert.match(phase3, /a\.organization_id = pl\.organization_id/);
  assert.match(normalizedPlan, /assessment host visibility follows the linked placement organization/);
});

test('Phase 2.6 separates Phase 2 application, live RLS verification, and Phase 3 deployment', () => {
  assert.match(normalizedPlan, /phase 3 is not part of this execution/);
  assert.match(normalizedPlan, /live postgresql\/rls checks/);
  assert.match(normalizedPlan, /edge function must not be deployed during phase 2 execution/);
  assert.match(normalizedPlan, /cloudflare r2/);
});
