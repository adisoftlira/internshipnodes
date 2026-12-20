import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
const migration = await readFile(new URL('../supabase/migrations/20261220150000_legal_policies_phase1.sql', import.meta.url), 'utf8');
const api = await readFile(new URL('../supabase/functions/app-api/index.ts', import.meta.url), 'utf8');
const ui = await readFile(new URL('../src/pages/LegalPoliciesPage.tsx', import.meta.url), 'utf8');
const blocks = await readFile(new URL('../src/lib/legalPolicies.tsx', import.meta.url), 'utf8');
const lifecycle = await readFile(new URL('../supabase/migrations/20261220160000_legal_policy_lifecycle_acceptance.sql', import.meta.url), 'utf8');
const acceptanceAdmin = await readFile(new URL('../src/components/PolicyAcceptanceAdmin.tsx', import.meta.url), 'utf8');
const productionVerifier = await readFile(new URL('../scripts/verify-production-schema.sh', import.meta.url), 'utf8');
test('legal schema has mutable documents and immutable version history', () => { assert.match(migration, /create table if not exists public\.legal_documents/); assert.match(migration, /create table if not exists public\.legal_document_versions/); assert.match(migration, /unique\(document_id, version\)/); assert.match(migration, /legal_documents_blocks_check/); });
test('legal schema protects writes and exposes published projections only', () => { assert.match(migration, /revoke all on public\.legal_documents from anon, authenticated/); assert.match(migration, /using \(public\.is_platform_admin\(\)\)/); assert.match(migration, /published_at is not null/); assert.match(migration, /public_legal_documents/); });
test('structured editor supports exactly all required block types and operations', () => { for (const type of ['DOCUMENT_TITLE','SECTION_HEADING','SUBHEADING','BODY_TEXT','BULLET_LIST','NUMBERED_LIST','IMPORTANT_NOTICE','FOOTER_TEXT','HYPERLINK']) assert.match(blocks, new RegExp(type)); for (const action of ['Duplicate','Delete','↑','↓','Publish new version','Save draft']) assert.match(ui, new RegExp(action.replace(/[↑↓]/g, '\\S+'))); });
test('API implementation derives admin identity and preserves publication versions', () => { assert.match(api, /mustAdmin\(\)/); assert.match(api, /legal_document_versions/); assert.match(api, /getPublishedLegalDocument/); assert.doesNotMatch(api, /payload\.userId/); });


test('lifecycle preserves immutable versions and isolates public reads to the active publication pointer', () => {
  assert.match(lifecycle, /reject_legal_version_mutation/);
  assert.match(lifecycle, /before update or delete on public\.legal_document_versions/);
  assert.match(lifecycle, /create table if not exists public\.legal_document_publications/);
  assert.match(lifecycle, /join public\.legal_document_publications p on p\.version_id = v\.id/);
  assert.match(lifecycle, /delete from public\.legal_document_publications where document_id=p_document_id/);
  assert.match(lifecycle, /for update/);
  assert.match(lifecycle, /p_requires_reacceptance boolean/);
});

test('acceptance records are owner-bound, server-timestamped and bound to active published versions', () => {
  assert.match(lifecycle, /create table if not exists public\.legal_policy_acceptances/);
  assert.match(lifecycle, /auth\.uid\(\) <> new\.user_id/);
  assert.match(lifecycle, /new\.accepted_at := now\(\)/);
  assert.match(lifecycle, /Only the current published policy version can be accepted/);
  assert.match(lifecycle, /Acceptance evidence is immutable/);
  assert.match(lifecycle, /legal_acceptances_owner_read/);
  assert.match(lifecycle, /legal_acceptances_owner_insert/);
  assert.doesNotMatch(api.slice(api.indexOf("case 'acceptLegalPolicyVersion'"), api.indexOf("case 'adminLegalAcceptanceOverview'")), /payload\.userId|payload\.acceptedAt|payload\.role/);
});

test('API supports historical restore, unpublish, material-change configuration, and uses existing notification delivery', () => {
  for (const action of ['getAdminLegalPolicyVersions', 'restoreLegalDocumentVersion', 'unpublishLegalDocument', 'updateLegalPolicyRequirement', 'getRequiredPolicyAcceptances', 'adminLegalAcceptanceOverview']) assert.match(api, new RegExp(`case '${action}'`));
  assert.match(api, /legal_policy_reacceptance_required/);
  assert.match(api, /account_transactional/);
  assert.match(api, /legal_policy_reacceptance_configured/);
  assert.match(ui, /Publish this content as a new version/);
  assert.match(ui, /Material change/);
  assert.match(acceptanceAdmin, /Outstanding acknowledgements/);
  assert.match(acceptanceAdmin, /Acceptance history/);
  assert.match(acceptanceAdmin, /requireReacceptanceOnMaterialChange/);
});

test('production verifier requires public policy reads through active publications, not history-table access', () => {
  const policyChecks = productionVerifier.slice(productionVerifier.indexOf("if to_regclass('public.public_legal_documents')"));
  assert.match(policyChecks, /legal_versions_admin_select/);
  assert.match(policyChecks, /legal_publication_admin_read/);
  assert.match(policyChecks, /has_table_privilege\('anon', 'public\.public_legal_documents', 'SELECT'\)/);
  assert.match(policyChecks, /has_table_privilege\('anon', 'public\.legal_document_versions', 'SELECT'\)/);
  assert.match(policyChecks, /pg_get_viewdef\('public\.public_legal_documents'::regclass, true\)/);
  assert.doesNotMatch(policyChecks, /policyname = 'legal_versions_public_published_select' and cmd = 'SELECT'/);
});
